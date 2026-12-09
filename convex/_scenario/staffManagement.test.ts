import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import { resetResendEmailQueueForTest } from "../_lib/resend";
import {
  deliverPendingNotifications,
  runDueScheduledFunctions,
  stubNotificationProviders,
} from "../_test/notificationScenario.test-helper";
import { MANAGER_SUBJECT, SCENARIO_NOW, scenarioDate, seedSession, seedStaff } from "../_test/scenarioBuilders";
import { createScenario } from "../_test/scenarioFixtures";
import { seedCanonicalStaffLineRecipient, seedManagerShop } from "../_test/seed";
import { modules, schema } from "../_test/setup.test-helper";

describe("スタッフ管理シナリオ", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(SCENARIO_NOW);
    resetResendEmailQueueForTest();
  });
  afterEach(() => {
    resetResendEmailQueueForTest();
    vi.clearAllTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("募集中の店舗でスタッフ追加すると一覧・提出依頼・法務/LINE案内に反映され、削除で関連トークンを無効化する", async () => {
    // LINE連携の案内メールは、LINEログインの設定値がないと作られない。CIには値がないため、ここで仮の値を入れる。
    vi.stubEnv("LINE_LOGIN_CHANNEL_ID", "test-line-channel");
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);

    // Arrange: 募集中のシフトがある店舗を用意する。
    const { shopId } = await t.run(async (ctx) => {
      const seeded = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "staff-manager@example.com",
        shopName: "スタッフ管理店舗",
      });
      return { shopId: seeded.shopId };
    });
    const recruitmentId = await asManager.createRecruitment({
      periodStart: scenarioDate(7),
      periodEnd: scenarioDate(13),
      deadline: scenarioDate(3),
    });

    // Act: シフト担当者がスタッフを追加する。
    const [staffId] = await asManager.addStaffs([{ name: "追加スタッフ", email: "new-staff@example.com" }]);

    // Assert: 一覧表示と追加直後の通知予約が更新される。
    const staffPage = await asManager.getDashboardStaffs();
    expect(staffPage.page.find((staff) => staff._id === staffId)).toMatchObject({
      name: "追加スタッフ",
      email: "new-staff@example.com",
      isLineLinked: false,
      isLineFollowing: false,
    });

    // Act: 追加で予約された案内を、Outboxへ入るところまで進める。
    await runDueScheduledFunctions(t);

    // Assert: 追加したスタッフに、同意のお願い、LINE連携の案内、募集中シフトの案内が1件ずつ作られる。
    const outboxAfterAdd = await t.run(async (ctx) => await ctx.db.query("notificationOutbox").collect());
    expect(
      outboxAfterAdd
        .map((job) => ({
          staffId: job.staffId,
          context: job.notificationContext,
          to: job.payload.kind === "email" ? job.payload.to : null,
        }))
        .sort((left, right) => String(left.context).localeCompare(String(right.context))),
    ).toEqual([
      { staffId, context: "legal.sendStaffConsentEmail", to: "new-staff@example.com" },
      { staffId, context: "line.sendInviteEmail", to: "new-staff@example.com" },
      {
        staffId,
        context: "notification.sendOpenRecruitmentNotificationEmailsForStaff",
        to: "new-staff@example.com",
      },
    ]);
    const issued = await t.run(async (ctx) => ({
      magicLinks: await ctx.db
        .query("magicLinks")
        .withIndex("by_staffId", (q) => q.eq("staffId", staffId))
        .collect(),
      lineLinkTokens: await ctx.db
        .query("lineLinkTokens")
        .withIndex("by_staffId", (q) => q.eq("staffId", staffId))
        .collect(),
    }));
    expect(
      issued.magicLinks.map(({ recruitmentId: linkRecruitmentId, accessKind }) => ({ linkRecruitmentId, accessKind })),
    ).toEqual([{ linkRecruitmentId: recruitmentId, accessKind: "submit" }]);
    expect(issued.lineLinkTokens).toHaveLength(1);
    const magicToken = issued.magicLinks[0].token;
    const lineToken = issued.lineLinkTokens[0].token;
    await t.run(async (ctx) => {
      await seedSession(ctx, {
        sessionToken: "scenario-staff-delete-session",
        staffId,
        shopId,
        recruitmentId,
      });
      await ctx.db.insert("staffLineAccounts", {
        staffId,
        shopId,
        lineUserId: "U_staff_delete",
        linkedAt: Date.now(),
        following: true,
        isDeleted: false,
      });
    });

    // Act: シフト担当者がスタッフを削除する。
    await asManager.removePersonFromShop(staffId);

    // Assert: スタッフと関連トークン/セッション/LINE連携が無効化される。
    const stateAfterDelete = await t.run(async (ctx) => {
      const staff = await ctx.db.get(staffId);
      const session = await ctx.db
        .query("sessions")
        .withIndex("by_staffId", (q) => q.eq("staffId", staffId))
        .first();
      const magicLink = await ctx.db
        .query("magicLinks")
        .withIndex("by_token", (q) => q.eq("token", magicToken))
        .first();
      const lineLink = await ctx.db
        .query("lineLinkTokens")
        .withIndex("by_token", (q) => q.eq("token", lineToken))
        .first();
      const lineAccount = await ctx.db
        .query("staffLineAccounts")
        .withIndex("by_staffId", (q) => q.eq("staffId", staffId))
        .first();
      return { staff, session, magicLink, lineLink, lineAccount };
    });
    expect(stateAfterDelete.staff?.isDeleted).toBe(true);
    expect(stateAfterDelete.session?.revokedAt).toBeTypeOf("number");
    expect(stateAfterDelete.magicLink?.revokedAt).toBeTypeOf("number");
    expect(stateAfterDelete.lineLink?.revokedAt).toBeTypeOf("number");
    expect(stateAfterDelete.lineAccount).toMatchObject({ isDeleted: true, following: false });

    const staffPageAfterDelete = await asManager.getDashboardStaffs();
    expect(staffPageAfterDelete.page.find((staff) => staff._id === staffId)).toBeUndefined();
  });

  it("募集中の店舗でスタッフを追加すると、LINE登録メールと募集メールのLINE連携リンクが同じtokenになる", async () => {
    vi.stubEnv("LINE_LOGIN_CHANNEL_ID", "test-line-channel");
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);

    // Arrange: 募集中のシフトがある店舗を用意する。
    await t.run(async (ctx) => {
      await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "staff-manager@example.com",
        shopName: "LINE連携リンク店舗",
      });
    });
    const recruitmentId = await asManager.createRecruitment({
      periodStart: scenarioDate(7),
      periodEnd: scenarioDate(13),
      deadline: scenarioDate(3),
    });

    // Act: スタッフを追加し、並列に予約されたLINE登録メールと募集メールの準備を実行する。
    const [staffId] = await asManager.addStaffs([{ name: "追加スタッフ", email: "new-staff@example.com" }]);
    vi.advanceTimersByTime(0);
    await t.finishInProgressScheduledFunctions();

    // Assert: 2通のLINE連携リンクが同じ有効tokenを指し、そのtokenで連携を始められる。
    const state = await t.run(async (ctx) => {
      const outbox = await ctx.db.query("notificationOutbox").collect();
      const tokens = await ctx.db
        .query("lineLinkTokens")
        .withIndex("by_staffId", (q) => q.eq("staffId", staffId))
        .collect();
      return { outbox, tokens };
    });
    const lineLinkStateOf = (dedupeKey: string) => {
      const payload = state.outbox.find((job) => job.dedupeKey === dedupeKey)?.payload;
      return JSON.stringify(payload ?? null).match(/state=([0-9a-f-]{36})/)?.[1];
    };
    const inviteState = lineLinkStateOf(`email:lineInvite:${staffId}`);
    const recruitmentState = lineLinkStateOf(`email:recruitment:${recruitmentId}:${staffId}`);
    if (!inviteState) throw new Error("LINE登録メールに連携リンクがありません");
    expect(recruitmentState).toBe(inviteState);
    expect(state.tokens.map((token) => ({ token: token.token, revokedAt: token.revokedAt }))).toEqual([
      { token: inviteState, revokedAt: undefined },
    ]);
    await expect(t.mutation(internal.line.mutations.validateLinkToken, { state: inviteState })).resolves.toMatchObject({
      status: "ok",
    });
  });

  it("スタッフのメールアドレス変更後、提出可能なopen募集リンクを変更後メールへ追送する", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);

    const { shopId, staffId } = await t.run(async (ctx) => {
      const seeded = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "staff-manager@example.com",
        shopName: "メール変更店舗",
      });
      const seededStaffId = await seedStaff(ctx, {
        shopId: seeded.shopId,
        name: "メール変更スタッフ",
        email: "old-staff@example.com",
      });
      return { shopId: seeded.shopId, staffId: seededStaffId };
    });
    const recruitmentId = await asManager.createRecruitment({
      periodStart: scenarioDate(7),
      periodEnd: scenarioDate(13),
      deadline: scenarioDate(3),
    });

    await t.action(internal.notification.actions.sendRecruitmentNotificationEmails, { recruitmentId });
    await asManager.editStaff({ staffId, name: "メール変更スタッフ", email: "new-staff@example.com" });
    await t.action(internal.notification.actions.sendOpenRecruitmentNotificationEmailsForStaffEmailChange, {
      staffId,
      expectedEmailNormalized: "new-staff@example.com",
      emailChangedAt: SCENARIO_NOW + 1,
    });

    const state = await t.run(async (ctx) => {
      const outbox = await ctx.db.query("notificationOutbox").collect();
      const magicLinks = await ctx.db
        .query("magicLinks")
        .withIndex("by_staffId", (q) => q.eq("staffId", staffId))
        .collect();
      return { outbox, magicLinks };
    });
    expect(state.outbox.map((job) => job.dedupeKey).sort()).toEqual(
      [
        `email:recruitment:${recruitmentId}:${staffId}`,
        `email:openRecruitmentEmailChange:${recruitmentId}:${staffId}:${SCENARIO_NOW + 1}`,
      ].sort(),
    );
    expect(
      state.outbox.find(
        (job) => job.dedupeKey === `email:openRecruitmentEmailChange:${recruitmentId}:${staffId}:${SCENARIO_NOW + 1}`,
      )?.payload,
    ).toMatchObject({
      kind: "email",
      to: "new-staff@example.com",
    });
    expect(
      state.outbox.find((job) => job.dedupeKey === `email:recruitment:${recruitmentId}:${staffId}`)?.payload,
    ).toMatchObject({
      kind: "email",
      to: "old-staff@example.com",
    });
    expect(
      state.magicLinks.filter(
        (link) => link.shopId === shopId && link.recruitmentId === recruitmentId && link.accessKind === "submit",
      ),
    ).toHaveLength(1);
  });

  it("メールアドレスを変更すると変更前の宛先へ送ったLINE連携リンクを失効させ、変更後のメールには新しいtokenを載せる", async () => {
    vi.stubEnv("LINE_LOGIN_CHANNEL_ID", "test-line-channel");
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);

    const { staffId } = await t.run(async (ctx) => {
      const seeded = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "staff-manager@example.com",
        shopName: "LINE連携リンク宛先変更店舗",
      });
      const seededStaffId = await seedStaff(ctx, {
        shopId: seeded.shopId,
        name: "宛先変更スタッフ",
        email: "wrong-staff@example.com",
      });
      return { staffId: seededStaffId };
    });
    const recruitmentId = await asManager.createRecruitment({
      periodStart: scenarioDate(7),
      periodEnd: scenarioDate(13),
      deadline: scenarioDate(3),
    });

    // Arrange: 誤った宛先へ、LINE連携リンク付きの募集メールを送る。
    await t.action(internal.notification.actions.sendRecruitmentNotificationEmails, { recruitmentId });

    // Act: 宛先を直し、変更後の宛先へ募集メールを追送する。
    await asManager.editStaff({ staffId, name: "宛先変更スタッフ", email: "staff@example.com" });
    await t.action(internal.notification.actions.sendOpenRecruitmentNotificationEmailsForStaffEmailChange, {
      staffId,
      expectedEmailNormalized: "staff@example.com",
      emailChangedAt: SCENARIO_NOW,
    });

    // Assert: 変更前の宛先のリンクは使えず、変更後の宛先のリンクだけが使える。
    const outbox = await t.run(async (ctx) => await ctx.db.query("notificationOutbox").collect());
    const lineLinkStateTo = (to: string) => {
      const payload = outbox.find((job) => job.payload.kind === "email" && job.payload.to === to)?.payload;
      return JSON.stringify(payload ?? null).match(/state=([0-9a-f-]{36})/)?.[1];
    };
    const previousState = lineLinkStateTo("wrong-staff@example.com");
    const currentState = lineLinkStateTo("staff@example.com");
    if (!previousState || !currentState) throw new Error("募集メールに連携リンクがありません");
    expect(currentState).not.toBe(previousState);
    await expect(t.mutation(internal.line.mutations.validateLinkToken, { state: previousState })).resolves.toEqual({
      status: "expired",
    });
    await expect(t.mutation(internal.line.mutations.validateLinkToken, { state: currentState })).resolves.toMatchObject(
      { status: "ok" },
    );
  });

  it("メール変更後の追送はLINE受信可能なら送らず、未連携・unfollowならメールで送る", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);

    const ids = await t.run(async (ctx) => {
      const { shopId } = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "staff-manager@example.com",
        shopName: "LINE分岐店舗",
      });
      const emailStaffId = await seedStaff(ctx, {
        shopId,
        name: "メールスタッフ",
        email: "email-old@example.com",
      });
      const lineStaffId = await seedStaff(ctx, {
        shopId,
        name: "LINEスタッフ",
        email: "line-old@example.com",
      });
      const unfollowStaffId = await seedStaff(ctx, {
        shopId,
        name: "unfollowスタッフ",
        email: "unfollow-old@example.com",
      });
      await seedCanonicalStaffLineRecipient(ctx, {
        staffId: lineStaffId,
        lineUserId: "U_email_change_line",
        following: true,
      });
      await seedCanonicalStaffLineRecipient(ctx, {
        staffId: unfollowStaffId,
        lineUserId: "U_email_change_unfollow",
        following: false,
      });
      return { emailStaffId, lineStaffId, unfollowStaffId };
    });
    const recruitmentId = await asManager.createRecruitment({
      periodStart: scenarioDate(7),
      periodEnd: scenarioDate(13),
      deadline: scenarioDate(3),
    });

    await asManager.editStaff({ staffId: ids.emailStaffId, name: "メールスタッフ", email: "email-new@example.com" });
    await asManager.editStaff({ staffId: ids.lineStaffId, name: "LINEスタッフ", email: "line-new@example.com" });
    await asManager.editStaff({
      staffId: ids.unfollowStaffId,
      name: "unfollowスタッフ",
      email: "unfollow-new@example.com",
    });
    await t.action(internal.notification.actions.sendOpenRecruitmentNotificationEmailsForStaffEmailChange, {
      staffId: ids.emailStaffId,
      expectedEmailNormalized: "email-new@example.com",
      emailChangedAt: SCENARIO_NOW + 10,
    });
    await t.action(internal.notification.actions.sendOpenRecruitmentNotificationEmailsForStaffEmailChange, {
      staffId: ids.lineStaffId,
      expectedEmailNormalized: "line-new@example.com",
      emailChangedAt: SCENARIO_NOW + 11,
    });
    await t.action(internal.notification.actions.sendOpenRecruitmentNotificationEmailsForStaffEmailChange, {
      staffId: ids.unfollowStaffId,
      expectedEmailNormalized: "unfollow-new@example.com",
      emailChangedAt: SCENARIO_NOW + 12,
    });
    await t.run(async (ctx) => {
      await ctx.db.insert("lineQuotaStatus", {
        checkedAt: Date.now(),
        totalQuota: 200,
        consumed: 200,
        remaining: 0,
        status: "exceeded",
        plan: "communication",
      });
    });
    await t.action(internal.notification.actions.sendOpenRecruitmentNotificationEmailsForStaffEmailChange, {
      staffId: ids.lineStaffId,
      expectedEmailNormalized: "line-new@example.com",
      emailChangedAt: SCENARIO_NOW + 13,
    });

    const outbox = await t.run(async (ctx) => await ctx.db.query("notificationOutbox").collect());
    expect(
      outbox
        .map((job) => job.dedupeKey)
        .filter((dedupeKey) => dedupeKey.startsWith(`email:openRecruitmentEmailChange:${recruitmentId}:`))
        .sort(),
    ).toEqual(
      [
        `email:openRecruitmentEmailChange:${recruitmentId}:${ids.emailStaffId}:${SCENARIO_NOW + 10}`,
        `email:openRecruitmentEmailChange:${recruitmentId}:${ids.unfollowStaffId}:${SCENARIO_NOW + 12}`,
        `email:openRecruitmentEmailChange:${recruitmentId}:${ids.lineStaffId}:${SCENARIO_NOW + 13}`,
      ].sort(),
    );
  });

  it("メール変更後の古い予約と対象外募集は追送outboxを作らない", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);

    const { staffId, eligibleRecruitmentId } = await t.run(async (ctx) => {
      const { shopId } = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "staff-manager@example.com",
        shopName: "対象外募集店舗",
      });
      const seededStaffId = await seedStaff(ctx, {
        shopId,
        name: "対象外確認スタッフ",
        email: "first@example.com",
      });
      const eligibleId = await ctx.db.insert("recruitments", {
        shopId,
        periodStart: scenarioDate(7),
        periodEnd: scenarioDate(13),
        deadline: scenarioDate(3),
        shopClosedDates: [],
        status: "open",
        isDeleted: false,
        submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
      });
      await ctx.db.insert("recruitments", {
        shopId,
        periodStart: scenarioDate(14),
        periodEnd: scenarioDate(20),
        deadline: scenarioDate(10),
        shopClosedDates: [],
        status: "confirmed",
        confirmedAt: Date.now(),
        isDeleted: false,
        submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
      });
      await ctx.db.insert("recruitments", {
        shopId,
        periodStart: scenarioDate(21),
        periodEnd: scenarioDate(27),
        deadline: scenarioDate(17),
        shopClosedDates: [],
        status: "open",
        isDeleted: true,
        submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
      });
      await ctx.db.insert("recruitments", {
        shopId,
        periodStart: scenarioDate(-1),
        periodEnd: scenarioDate(3),
        deadline: scenarioDate(-3),
        shopClosedDates: [],
        status: "open",
        isDeleted: false,
        submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
      });
      return { staffId: seededStaffId, eligibleRecruitmentId: eligibleId };
    });

    await asManager.editStaff({ staffId, name: "対象外確認スタッフ", email: "second@example.com" });
    await asManager.editStaff({ staffId, name: "対象外確認スタッフ", email: "third@example.com" });
    await t.action(internal.notification.actions.sendOpenRecruitmentNotificationEmailsForStaffEmailChange, {
      staffId,
      expectedEmailNormalized: "second@example.com",
      emailChangedAt: SCENARIO_NOW + 20,
    });
    await t.action(internal.notification.actions.sendOpenRecruitmentNotificationEmailsForStaffEmailChange, {
      staffId,
      expectedEmailNormalized: "third@example.com",
      emailChangedAt: SCENARIO_NOW + 21,
    });

    const outbox = await t.run(async (ctx) => await ctx.db.query("notificationOutbox").collect());
    expect(outbox.map((job) => job.dedupeKey)).toEqual([
      `email:openRecruitmentEmailChange:${eligibleRecruitmentId}:${staffId}:${SCENARIO_NOW + 21}`,
    ]);
    expect(outbox[0]?.payload).toMatchObject({
      kind: "email",
      to: "third@example.com",
    });
  });

  it("別の店舗のスタッフ3名を募集中の店舗へまとめて追加すると、案内が本人ごとに送り分けられ、店舗から外してもLINE連携は残る", async () => {
    // LINE連携の案内メールは、LINEログインの設定値がないと作られない。CIには値がないため、ここで仮の値を入れる。
    vi.stubEnv("LINE_LOGIN_CHANNEL_ID", "test-line-channel");
    const providers = stubNotificationProviders();
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);

    // Arrange: 1号店にLINE未連携のA、LINEで受け取れるB、友だち解除中のCがいて、2号店はシフトを募集している。
    const ids = await t.run(async (ctx) => {
      const seeded = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "bulk-add-manager@example.com",
        shopName: "まとめて追加1号店",
      });
      const shopId = seeded.shopId;
      const secondShopId = await ctx.db.insert("shops", {
        organizationId: seeded.organizationId,
        name: "まとめて追加2号店",
        submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
        regularClosedDays: [],
        isDeleted: false,
      });
      const staffA = await seedStaff(ctx, { shopId, name: "スタッフA", email: "bulk-add-a@example.com" });
      const staffB = await seedStaff(ctx, { shopId, name: "スタッフB", email: "bulk-add-b@example.com" });
      const staffC = await seedStaff(ctx, { shopId, name: "スタッフC", email: "bulk-add-c@example.com" });
      await seedCanonicalStaffLineRecipient(ctx, { staffId: staffB, lineUserId: "U_bulk_add_b", following: true });
      await seedCanonicalStaffLineRecipient(ctx, { staffId: staffC, lineUserId: "U_bulk_add_c", following: false });
      const personOf = async (staffId: typeof staffA) => {
        const personId = (await ctx.db.get(staffId))?.organizationPersonId;
        if (!personId) throw new Error("staff person is missing");
        return personId;
      };
      return {
        shopId,
        secondShopId,
        staffB,
        personA: await personOf(staffA),
        personB: await personOf(staffB),
        personC: await personOf(staffC),
      };
    });
    asManager.selectShop(ids.secondShopId);
    const recruitmentId = await asManager.createRecruitment({
      periodStart: scenarioDate(7),
      periodEnd: scenarioDate(13),
      deadline: scenarioDate(3),
    });
    await runDueScheduledFunctions(t);
    expect((await asManager.getDashboardRecruitments()).page.map((entry) => entry.totalStaffCount)).toEqual([0]);

    // Act: 「組織から探して追加する」で3名をまとめて2号店へ追加し、予約された案内を配送する。
    const { staffIds } = await asManager.addOrganizationPeopleToShop([ids.personA, ids.personB, ids.personC]);
    const [secondShopA, secondShopB, secondShopC] = staffIds;
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);

    // Assert: 同意のお願いは誰にも作られない。LINE連携の案内は未連携のAだけ、募集中シフトの案内は3名に1件ずつ作られる。
    const outbox = await t.run(async (ctx) => await ctx.db.query("notificationOutbox").collect());
    const describeJob = (job: (typeof outbox)[number]) => ({
      staffId: job.staffId,
      shopId: job.shopId,
      context: job.notificationContext,
      channel: job.payload.kind,
      to: job.payload.kind === "email" ? job.payload.to : job.payload.kind === "line" ? job.payload.toUserId : null,
      fallbackTo: job.payload.kind === "line" ? (job.payload.fallbackEmail?.payload.to ?? null) : null,
      dedupeKey: job.dedupeKey,
      status: job.status,
    });
    const byStaffAndContext = (
      left: { staffId?: string; context?: string },
      right: { staffId?: string; context?: string },
    ) => `${left.staffId}:${left.context}`.localeCompare(`${right.staffId}:${right.context}`);
    // LINEで届く案内には、届かなかったときのために本人のメールアドレスを予備として持たせる。
    const recruitmentOf = (
      staffId: (typeof staffIds)[number],
      channel: "email" | "line",
      to: string,
      fallbackTo: string | null,
    ) => ({
      staffId,
      shopId: ids.secondShopId,
      context: "notification.sendOpenRecruitmentNotificationEmailsForStaff",
      channel,
      to,
      fallbackTo,
      dedupeKey:
        channel === "line"
          ? `line:openRecruitment:${recruitmentId}:${staffId}`
          : `email:recruitment:${recruitmentId}:${staffId}`,
      status: "sent",
    });
    expect(outbox.map(describeJob).sort(byStaffAndContext)).toEqual(
      [
        {
          staffId: secondShopA,
          shopId: ids.secondShopId,
          context: "line.sendInviteEmail",
          channel: "email",
          to: "bulk-add-a@example.com",
          fallbackTo: null,
          dedupeKey: expect.any(String),
          status: "sent",
        },
        recruitmentOf(secondShopA, "email", "bulk-add-a@example.com", null),
        recruitmentOf(secondShopB, "line", "U_bulk_add_b", "bulk-add-b@example.com"),
        recruitmentOf(secondShopC, "email", "bulk-add-c@example.com", null),
      ].sort(byStaffAndContext),
    );

    // Assert: 募集中シフトの案内は、LINEで受け取れるBにはLINEだけ、AとCにはメールだけで届く。
    expect(providers.lineMessages.map((message) => message.to)).toEqual(["U_bulk_add_b"]);
    expect(
      providers.emails
        .filter((email) => email.html.includes("/shifts/submit?token="))
        .map((email) => email.to)
        .sort(),
    ).toEqual(["bulk-add-a@example.com", "bulk-add-c@example.com"]);
    const submitLinks = await t.run(async (ctx) =>
      (await ctx.db.query("magicLinks").collect()).filter((link) => link.recruitmentId === recruitmentId),
    );
    expect(
      submitLinks
        .map(({ staffId, shopId, accessKind }) => ({ staffId, shopId, accessKind }))
        .sort((left, right) => left.staffId.localeCompare(right.staffId)),
    ).toEqual(
      staffIds
        .map((staffId) => ({ staffId, shopId: ids.secondShopId, accessKind: "submit" }))
        .sort((left, right) => left.staffId.localeCompare(right.staffId)),
    );

    // Assert: 追加した3名は、すぐに2号店の募集の提出対象の人数に入る。
    expect((await asManager.getDashboardRecruitments()).page.map((entry) => entry.totalStaffCount)).toEqual([3]);

    // Act: Bを2号店から外す。
    await expect(asManager.removePersonFromShop(secondShopB)).resolves.toEqual({ changed: true });

    // Assert: 2号店の提出対象は2名に減り、1号店のBはLINEで受け取れるままである。
    expect((await asManager.getDashboardRecruitments()).page.map((entry) => entry.totalStaffCount)).toEqual([2]);
    asManager.selectShop(ids.shopId);
    const firstShopStaffs = (await asManager.getDashboardStaffs()).page;
    expect(
      firstShopStaffs
        .filter((entry) => entry._id === ids.staffB)
        .map(({ isLineLinked, isLineFollowing }) => ({ isLineLinked, isLineFollowing })),
    ).toEqual([{ isLineLinked: true, isLineFollowing: true }]);
    await expect(
      t.query(internal.notification.queries.getOpenRecruitmentNotificationDataForStaff, { staffId: ids.staffB }),
    ).resolves.toMatchObject({ staff: { staffId: ids.staffB, lineUserId: "U_bulk_add_b", lineFollowing: true } });
  });
});
