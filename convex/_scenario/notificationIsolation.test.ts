import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Doc, Id } from "../_generated/dataModel";
import { resetResendEmailQueueForTest } from "../_lib/resend";
import {
  deliverPendingNotifications,
  runDueScheduledFunctions,
  stubNotificationProviders,
} from "../_test/notificationScenario.test-helper";
import { MANAGER_SUBJECT, SCENARIO_NOW, type ScenarioTest, scenarioDate, seedStaff } from "../_test/scenarioBuilders";
import { createScenario } from "../_test/scenarioFixtures";
import { seedCanonicalStaffLineRecipient, seedManagerShop } from "../_test/seed";
import { modules, schema } from "../_test/setup.test-helper";

type OutboxJob = Doc<"notificationOutbox">;

async function listRecruitmentOutbox(t: ScenarioTest, recruitmentId: Id<"recruitments">) {
  return await t.run(async (ctx) =>
    (await ctx.db.query("notificationOutbox").collect()).filter((job) => job.recruitmentId === recruitmentId),
  );
}

/** 通知1件を、誰に、どの手段で、どの宛先へ、どの状態で出したかへ写す。 */
function toDelivery(job: OutboxJob) {
  return {
    staffId: job.staffId,
    channel: job.channel,
    to: job.payload.kind === "email" ? job.payload.to : job.payload.kind === "line" ? job.payload.toUserId : null,
    status: job.status,
  };
}

function byStaffId<T extends { staffId?: Id<"staffs"> }>(left: T, right: T) {
  return String(left.staffId).localeCompare(String(right.staffId));
}

/** 文面に含まれる、スタッフ専用リンクのtokenをすべて取り出す。 */
function tokensIn(text: string) {
  return [...new Set([...text.matchAll(/[?&]token=([A-Za-z0-9_-]+)/g)].map((match) => match[1]))];
}

describe("通知の宛先と文面の取り違え防止シナリオ", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(SCENARIO_NOW);
    vi.stubEnv("DEBUG_MODE", "false");
    vi.stubEnv("DEBUG_NOTIFICATION_DELIVERY_MODE", "");
    resetResendEmailQueueForTest();
  });
  afterEach(() => {
    resetResendEmailQueueForTest();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("退勤を16時→17時→16時→17時と変えると、最後の17時もメールとLINEで本人に1件ずつ届く", async () => {
    const { emails, lineMessages } = stubNotificationProviders();
    const t = convexTest(schema, modules);
    const manager = createScenario(t).manager(MANAGER_SUBJECT);
    const { emailStaff, lineStaff } = await t.run(async (ctx) => {
      const { shopId } = await seedManagerShop(ctx, { subject: MANAGER_SUBJECT });
      const emailStaff = await seedStaff(ctx, { shopId, name: "メール担当", email: "a@example.com" });
      const lineStaff = await seedStaff(ctx, { shopId, name: "LINE担当", email: "b@example.com" });
      await seedCanonicalStaffLineRecipient(ctx, { staffId: lineStaff, lineUserId: "U_b", following: true });
      await seedStaff(ctx, { shopId, name: "対象外", email: "c@example.com", excludedFromShift: true });
      return { emailStaff, lineStaff };
    });
    const date = scenarioDate(7);
    const recruitmentId = await manager.createRecruitment({
      periodStart: date,
      periodEnd: scenarioDate(9),
      deadline: scenarioDate(3),
    });
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);

    // LINEは代替テキストにも同じ勤務を載せる。送信件数と、文面に登場する勤務の種類を分けて比べる。
    const timesIn = (text: string) => [...new Set(text.match(/\d\d:\d\d-\d\d:\d\d/g))];
    // 毎回配信を終えてから変更する。2回目と4回目は宛先も勤務も同じだが、どちらも直前の通知から変わっている。
    for (const [index, endTime] of ["16:00", "17:00", "16:00", "17:00"].entries()) {
      emails.length = 0;
      lineMessages.length = 0;
      const previousIds = new Set((await listRecruitmentOutbox(t, recruitmentId)).map((job) => job._id));
      await manager.saveShiftAssignments({
        recruitmentId,
        assignments: [
          { staffId: emailStaff, date, startTime: "10:00", endTime },
          { staffId: lineStaff, date, startTime: "12:00", endTime },
        ],
      });
      const result =
        index === 0 ? await manager.confirmRecruitment(recruitmentId) : await manager.notifyShiftChanges(recruitmentId);
      expect(result).toEqual({ status: "scheduled", notifiedStaffCount: 2 });
      await runDueScheduledFunctions(t);
      await deliverPendingNotifications(t);

      const added = (await listRecruitmentOutbox(t, recruitmentId)).filter((job) => !previousIds.has(job._id));
      expect(added.map(toDelivery).sort(byStaffId)).toEqual(
        [
          { staffId: emailStaff, channel: "email", to: "a@example.com", status: "sent" },
          { staffId: lineStaff, channel: "line", to: "U_b", status: "sent" },
        ].sort(byStaffId),
      );
      expect(emails.map(({ to, html }) => ({ to, times: timesIn(html) }))).toEqual([
        { to: "a@example.com", times: [`10:00-${endTime}`] },
      ]);
      expect(lineMessages.map(({ to, body }) => ({ to, times: timesIn(body) }))).toEqual([
        { to: "U_b", times: [`12:00-${endTime}`] },
      ]);
    }

    await expect(manager.notifyShiftChanges(recruitmentId)).resolves.toEqual({
      status: "no_changes",
      notifiedStaffCount: 0,
    });
  });

  it("メールとLINEのスタッフが混在する店舗で、募集、確定、変更の通知が本人だけに本人の内容で届く", async () => {
    const providers = stubNotificationProviders();
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);
    const staff = scenario.staff();

    // Arrange: 1号店にメール2名、LINE2名、シフト対象外1名を置く。Aは同じグループの2号店にも所属する。
    const ids = await t.run(async (ctx) => {
      const seeded = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "isolation-manager@example.com",
        shopName: "取り違え確認1号店",
      });
      const shopId = seeded.shopId;
      const secondShopId = await ctx.db.insert("shops", {
        organizationId: seeded.organizationId,
        name: "取り違え確認2号店",
        submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
        regularClosedDays: [],
        isDeleted: false,
      });
      const staffA = await seedStaff(ctx, { shopId, name: "スタッフA", email: "isolation-a@example.com" });
      const staffB = await seedStaff(ctx, { shopId, name: "スタッフB", email: "isolation-b@example.com" });
      const staffC = await seedStaff(ctx, { shopId, name: "スタッフC", email: "isolation-c@example.com" });
      const staffD = await seedStaff(ctx, { shopId, name: "スタッフD", email: "isolation-d@example.com" });
      const staffE = await seedStaff(ctx, {
        shopId,
        name: "スタッフE",
        email: "isolation-e@example.com",
        excludedFromShift: true,
      });
      await seedCanonicalStaffLineRecipient(ctx, { staffId: staffB, lineUserId: "U_isolation_b", following: true });
      await seedCanonicalStaffLineRecipient(ctx, { staffId: staffD, lineUserId: "U_isolation_d", following: true });
      // 同じグループでメールアドレスが同じ人は同一人物なので、2号店の所属はAと同じ人物に持たせる。
      const personA = (await ctx.db.get(staffA))?.organizationPersonId;
      if (!personA) throw new Error("staff A person is missing");
      const secondShopStaffOfA = await ctx.db.insert("staffs", {
        shopId: secondShopId,
        organizationId: seeded.organizationId,
        organizationPersonId: personA,
        name: "スタッフA",
        email: "isolation-a@example.com",
        emailNormalized: "isolation-a@example.com",
        excludedFromShift: false,
        isDeleted: false,
      });
      return { shopId, secondShopId, staffA, staffB, staffC, staffD, staffE, secondShopStaffOfA };
    });
    const [hallId, kitchenId] = await asManager.savePositions([
      { name: "ホール", color: "#60a5fa" },
      { name: "キッチン", color: "#fb923c" },
    ]);
    const day1 = scenarioDate(7);
    const day2 = scenarioDate(8);
    const day3 = scenarioDate(9);

    // Act: 1号店で募集を作り、予約された通知を送信直前の確認まで通して配送する。
    const recruitmentId = await asManager.createRecruitment({
      periodStart: day1,
      periodEnd: day3,
      deadline: scenarioDate(3),
    });
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);

    // Assert: 募集の通知はA、B、C、Dの4件だけで、対象外のEと2号店の所属には作られない。
    const recruitmentOutbox = await listRecruitmentOutbox(t, recruitmentId);
    expect(recruitmentOutbox.map(toDelivery).sort(byStaffId)).toEqual(
      [
        { staffId: ids.staffA, channel: "email", to: "isolation-a@example.com", status: "sent" },
        { staffId: ids.staffB, channel: "line", to: "U_isolation_b", status: "sent" },
        { staffId: ids.staffC, channel: "email", to: "isolation-c@example.com", status: "sent" },
        { staffId: ids.staffD, channel: "line", to: "U_isolation_d", status: "sent" },
      ].sort(byStaffId),
    );
    const submitLinks = await t.run(async (ctx) =>
      (await ctx.db.query("magicLinks").collect()).filter(
        (link) => link.recruitmentId === recruitmentId && link.accessKind === "submit",
      ),
    );
    expect(submitLinks.map((link) => ({ staffId: link.staffId, shopId: link.shopId })).sort(byStaffId)).toEqual(
      [ids.staffA, ids.staffB, ids.staffC, ids.staffD]
        .map((staffId) => ({ staffId, shopId: ids.shopId }))
        .sort(byStaffId),
    );
    const submitTokenOf = new Map(submitLinks.map((link) => [link.staffId, link.token]));
    expect(
      providers.emails
        .map((email) => ({ to: email.to, tokens: tokensIn(email.html) }))
        .sort((a, b) => a.to.localeCompare(b.to)),
    ).toEqual([
      { to: "isolation-a@example.com", tokens: [submitTokenOf.get(ids.staffA)] },
      { to: "isolation-c@example.com", tokens: [submitTokenOf.get(ids.staffC)] },
    ]);
    expect(
      providers.lineMessages
        .map((message) => ({ to: message.to, tokens: tokensIn(message.body) }))
        .sort((a, b) => a.to.localeCompare(b.to)),
    ).toEqual([
      { to: "U_isolation_b", tokens: [submitTokenOf.get(ids.staffB)] },
      { to: "U_isolation_d", tokens: [submitTokenOf.get(ids.staffD)] },
    ]);

    // Act: 4名に別々の日、時間、ポジションの勤務を入れて確定し、確定の通知を配送する。
    providers.emails.length = 0;
    providers.lineMessages.length = 0;
    await asManager.saveShiftAssignments({
      recruitmentId,
      isDetailMode: true,
      assignments: [
        { staffId: ids.staffA, date: day1, startTime: "10:00", endTime: "18:00", positionId: hallId },
        { staffId: ids.staffB, date: day2, startTime: "12:00", endTime: "20:00", positionId: kitchenId },
        { staffId: ids.staffC, date: day3, startTime: "09:00", endTime: "15:00", positionId: hallId },
        { staffId: ids.staffD, date: day1, startTime: "17:00", endTime: "22:00", positionId: kitchenId },
      ],
    });
    vi.setSystemTime(Date.now() + 60_000);
    await asManager.confirmRecruitment(recruitmentId);
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);

    // Assert: 確定の通知も4件だけで、文面には本人の勤務と本人のリンクだけが入る。
    const outboxAfterConfirm = await listRecruitmentOutbox(t, recruitmentId);
    const recruitmentOutboxIds = new Set(recruitmentOutbox.map((job) => job._id));
    const confirmationOutbox = outboxAfterConfirm.filter((job) => !recruitmentOutboxIds.has(job._id));
    expect(confirmationOutbox.map(toDelivery).sort(byStaffId)).toEqual(
      [
        { staffId: ids.staffA, channel: "email", to: "isolation-a@example.com", status: "sent" },
        { staffId: ids.staffB, channel: "line", to: "U_isolation_b", status: "sent" },
        { staffId: ids.staffC, channel: "email", to: "isolation-c@example.com", status: "sent" },
        { staffId: ids.staffD, channel: "line", to: "U_isolation_d", status: "sent" },
      ].sort(byStaffId),
    );
    const viewLinks = await t.run(async (ctx) =>
      (await ctx.db.query("magicLinks").collect()).filter(
        (link) => link.recruitmentId === recruitmentId && link.accessKind === "view",
      ),
    );
    expect(viewLinks.map((link) => ({ staffId: link.staffId, shopId: link.shopId })).sort(byStaffId)).toEqual(
      [ids.staffA, ids.staffB, ids.staffC, ids.staffD]
        .map((staffId) => ({ staffId, shopId: ids.shopId }))
        .sort(byStaffId),
    );
    const viewTokenOf = new Map(viewLinks.map((link) => [link.staffId, link.token]));
    const shiftTimes = ["10:00-18:00", "12:00-20:00", "09:00-15:00", "17:00-22:00"];
    const describeMessage = (text: string) => ({
      tokens: tokensIn(text),
      shiftTimes: shiftTimes.filter((time) => text.includes(time)),
      mentionsSecondShop: text.includes("取り違え確認2号店"),
    });
    expect(
      providers.emails
        .map((email) => ({ to: email.to, ...describeMessage(email.html) }))
        .sort((a, b) => a.to.localeCompare(b.to)),
    ).toEqual([
      {
        to: "isolation-a@example.com",
        tokens: [viewTokenOf.get(ids.staffA)],
        shiftTimes: ["10:00-18:00"],
        mentionsSecondShop: false,
      },
      {
        to: "isolation-c@example.com",
        tokens: [viewTokenOf.get(ids.staffC)],
        shiftTimes: ["09:00-15:00"],
        mentionsSecondShop: false,
      },
    ]);
    expect(
      providers.lineMessages
        .map((message) => ({ to: message.to, ...describeMessage(message.body) }))
        .sort((a, b) => a.to.localeCompare(b.to)),
    ).toEqual([
      {
        to: "U_isolation_b",
        tokens: [viewTokenOf.get(ids.staffB)],
        shiftTimes: ["12:00-20:00"],
        mentionsSecondShop: false,
      },
      {
        to: "U_isolation_d",
        tokens: [viewTokenOf.get(ids.staffD)],
        shiftTimes: ["17:00-22:00"],
        mentionsSecondShop: false,
      },
    ]);

    // Act: 4名がそれぞれの確定シフトのリンクを開く。
    const viewSessions = new Map<Id<"staffs">, string>();
    for (const staffId of [ids.staffA, ids.staffB, ids.staffC, ids.staffD]) {
      const token = viewTokenOf.get(staffId);
      if (!token) throw new Error("view link is missing");
      const verified = await staff.verifyMagicLink(token, "view");
      expect(verified).toMatchObject({ status: "ok", recruitmentId });
      if (verified.status !== "ok") throw new Error("view link was not accepted");
      viewSessions.set(staffId, verified.sessionToken);
    }

    // Assert: 開いた画面は本人と1号店だけに結び付き、2号店の所属としては開かない。
    const sessions = await t.run(async (ctx) =>
      (await ctx.db.query("sessions").collect()).filter((session) => session.recruitmentId === recruitmentId),
    );
    expect(
      sessions
        .map(({ sessionToken, staffId, shopId, accessKind }) => ({ sessionToken, staffId, shopId, accessKind }))
        .sort(byStaffId),
    ).toEqual(
      [ids.staffA, ids.staffB, ids.staffC, ids.staffD]
        .map((staffId) => ({
          sessionToken: viewSessions.get(staffId),
          staffId,
          shopId: ids.shopId,
          accessKind: "view",
        }))
        .sort(byStaffId),
    );
    const viewOfA = await staff.getShiftViewData({
      sessionToken: viewSessions.get(ids.staffA) ?? "",
      recruitmentId,
    });
    expect(viewOfA?.shopName).toBe("取り違え確認1号店");
    expect(viewOfA?.staffs.map((entry) => entry._id).sort()).toEqual(
      [ids.staffA, ids.staffB, ids.staffC, ids.staffD].sort(),
    );

    // Act: Aは終了を延ばし、Bは出勤日を足し、Cは時間を変えずに休憩とポジションだけを変え、Dは変えずに「変更を通知」する。
    providers.emails.length = 0;
    providers.lineMessages.length = 0;
    vi.setSystemTime(Date.now() + 60_000);
    await asManager.saveShiftAssignments({
      recruitmentId,
      isDetailMode: true,
      assignments: [
        { staffId: ids.staffA, date: day1, startTime: "10:00", endTime: "19:00", positionId: hallId },
        { staffId: ids.staffB, date: day2, startTime: "12:00", endTime: "20:00", positionId: kitchenId },
        { staffId: ids.staffB, date: day3, startTime: "16:00", endTime: "21:00", positionId: kitchenId },
        {
          staffId: ids.staffC,
          date: day3,
          startTime: "09:00",
          endTime: "15:00",
          positionId: kitchenId,
          breaks: [{ startTime: "12:00", endTime: "12:30" }],
        },
        { staffId: ids.staffD, date: day1, startTime: "17:00", endTime: "22:00", positionId: kitchenId },
      ],
    });
    vi.setSystemTime(Date.now() + 60_000);
    await expect(asManager.notifyShiftChanges(recruitmentId)).resolves.toEqual({
      status: "scheduled",
      notifiedStaffCount: 2,
    });
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);

    // Assert: 変更の通知は時間が変わったAとBの2件だけで、休憩とポジションだけのC、変更なしのD、対象外のE、2号店の所属には作られない。
    const outboxAfterChange = await listRecruitmentOutbox(t, recruitmentId);
    const earlierOutboxIds = new Set(outboxAfterConfirm.map((job) => job._id));
    expect(
      outboxAfterChange
        .filter((job) => !earlierOutboxIds.has(job._id))
        .map(toDelivery)
        .sort(byStaffId),
    ).toEqual(
      [
        { staffId: ids.staffA, channel: "email", to: "isolation-a@example.com", status: "sent" },
        { staffId: ids.staffB, channel: "line", to: "U_isolation_b", status: "sent" },
      ].sort(byStaffId),
    );
    expect(providers.emails.map((email) => email.to)).toEqual(["isolation-a@example.com"]);
    expect(providers.lineMessages.map((message) => message.to)).toEqual(["U_isolation_b"]);
    const allOutbox = await t.run(async (ctx) => await ctx.db.query("notificationOutbox").collect());
    expect(
      allOutbox.filter(
        (job) =>
          job.staffId === ids.staffE || job.staffId === ids.secondShopStaffOfA || job.shopId === ids.secondShopId,
      ),
    ).toEqual([]);

    // Assert: Cには通知していないが、Cが開いたままの確定シフトには休憩とポジションの変更が出る。
    const viewOfC = await staff.getShiftViewData({
      sessionToken: viewSessions.get(ids.staffC) ?? "",
      recruitmentId,
    });
    expect(viewOfC?.assignments.filter((assignment) => assignment.staffId === ids.staffC)).toEqual([
      {
        staffId: ids.staffC,
        date: day3,
        startTime: "09:00",
        endTime: "15:00",
        positionId: kitchenId,
        breaks: [{ startTime: "12:00", endTime: "12:30" }],
      },
    ]);
  });
});
