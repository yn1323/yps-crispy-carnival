import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import { selectChannel } from "../_lib/notification";
import {
  countScheduledJobs,
  hasScheduledJob,
  MANAGER_SUBJECT,
  readScheduledFunctions,
  SCENARIO_NOW,
  scenarioDate,
  seedSession,
  seedStaff,
} from "../_test/scenarioBuilders";
import { createScenario } from "../_test/scenarioFixtures";
import { seedCanonicalStaffLineRecipient, seedManagerShop, seedShop, seedStaffLineAccount } from "../_test/seed";
import { modules, schema } from "../_test/setup.test-helper";
import { LINE_LINKED_TO_OTHER_PERSON_ERROR_CODE } from "../line/service";

describe("セキュリティ境界シナリオ", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(SCENARIO_NOW);
  });
  afterEach(() => vi.useRealTimers());

  it("シフト確定通知は対象店舗の有効スタッフだけをメール/LINE/magic link対象にする", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);

    const ids = await t.run(async (ctx) => {
      const { shopId } = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "security-manager@example.com",
        shopName: "通知対象店舗",
      });
      const { shopId: otherShopId } = await seedManagerShop(ctx, {
        subject: "security_other_manager",
        email: "security-other-manager@example.com",
        shopName: "別店舗",
      });
      const emailStaffId = await seedStaff(ctx, {
        shopId,
        name: "メールスタッフ",
        email: "email-staff@example.com",
      });
      const lineStaffId = await seedStaff(ctx, {
        shopId,
        name: "LINEスタッフ",
        email: "line-staff@example.com",
      });
      const unfollowStaffId = await seedStaff(ctx, {
        shopId,
        name: "未followスタッフ",
        email: "unfollow-staff@example.com",
      });
      const deletedStaffId = await seedStaff(ctx, {
        shopId,
        name: "削除済みスタッフ",
        email: "deleted-staff@example.com",
        isDeleted: true,
      });
      const excludedStaffId = await seedStaff(ctx, {
        shopId,
        name: "シフト対象外スタッフ",
        email: "excluded-staff@example.com",
        excludedFromShift: true,
      });
      const otherShopStaffId = await seedStaff(ctx, {
        shopId: otherShopId,
        name: "別店舗スタッフ",
        email: "other-shop-staff@example.com",
      });
      await seedCanonicalStaffLineRecipient(ctx, {
        staffId: lineStaffId,
        lineUserId: "U_confirm_line",
        following: true,
      });
      await seedCanonicalStaffLineRecipient(ctx, {
        staffId: unfollowStaffId,
        lineUserId: "U_confirm_unfollow",
        following: false,
      });
      await seedCanonicalStaffLineRecipient(ctx, {
        staffId: otherShopStaffId,
        lineUserId: "U_confirm_other_shop",
        following: true,
      });

      const positionId = await ctx.db.insert("positions", {
        shopId,
        name: "シフト",
        color: "#3b82f6",
        sortOrder: 0,
        isDefault: true,
        isDeleted: false,
      });
      const recruitmentId = await ctx.db.insert("recruitments", {
        shopId,
        periodStart: scenarioDate(7),
        periodEnd: scenarioDate(9),
        deadline: scenarioDate(3),
        shopClosedDates: [],
        status: "open",
        isDeleted: false,
        reminderScheduledAt: Date.now() + 24 * 60 * 60 * 1000,
        submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
      });
      await ctx.db.insert("shiftAssignments", {
        recruitmentId,
        staffId: emailStaffId,
        date: scenarioDate(7),
        startTime: "10:00",
        endTime: "18:00",
        positionId,
      });
      await ctx.db.insert("shiftAssignments", {
        recruitmentId,
        staffId: lineStaffId,
        date: scenarioDate(7),
        startTime: "11:00",
        endTime: "19:00",
        positionId,
      });
      await ctx.db.insert("shiftAssignments", {
        recruitmentId,
        staffId: otherShopStaffId,
        date: scenarioDate(7),
        startTime: "12:00",
        endTime: "20:00",
        positionId,
      });

      return {
        shopId,
        recruitmentId,
        emailStaffId,
        lineStaffId,
        unfollowStaffId,
        deletedStaffId,
        excludedStaffId,
        otherShopStaffId,
      };
    });

    await asManager.confirmRecruitment(ids.recruitmentId);
    const scheduledAfterConfirm = await readScheduledFunctions(t);
    expect(
      hasScheduledJob(scheduledAfterConfirm, "notification/actions:sendShiftConfirmationEmails", {
        recruitmentId: ids.recruitmentId,
      }),
    ).toBe(true);

    const confirmationData = await t.query(internal.notification.queries.getConfirmationEmailData, {
      recruitmentId: ids.recruitmentId,
    });
    expect(confirmationData?.shopId).toBe(ids.shopId);
    expect(confirmationData?.staffEntries.map((staff) => staff.staffId).sort()).toEqual(
      [ids.emailStaffId, ids.lineStaffId, ids.unfollowStaffId].sort(),
    );

    const lineEntry = confirmationData?.staffEntries.find((staff) => staff.staffId === ids.lineStaffId);
    const unfollowEntry = confirmationData?.staffEntries.find((staff) => staff.staffId === ids.unfollowStaffId);
    const emailEntry = confirmationData?.staffEntries.find((staff) => staff.staffId === ids.emailStaffId);
    expect(selectChannel({ lineUserId: lineEntry?.lineUserId, lineFollowing: lineEntry?.lineFollowing }, null)).toBe(
      "line",
    );
    expect(
      selectChannel({ lineUserId: unfollowEntry?.lineUserId, lineFollowing: unfollowEntry?.lineFollowing }, null),
    ).toBe("email");
    expect(selectChannel({ lineUserId: emailEntry?.lineUserId, lineFollowing: emailEntry?.lineFollowing }, null)).toBe(
      "email",
    );

    if (!confirmationData) throw new Error("confirmation data was not found");
    for (const staff of confirmationData.staffEntries) {
      await t.mutation(internal.notification.mutations.createMagicLink, {
        staffId: staff.staffId,
        shopId: confirmationData.shopId,
        recruitmentId: ids.recruitmentId,
        accessKind: "view",
      });
    }

    const magicLinks = await t.run(async (ctx) => ctx.db.query("magicLinks").collect());
    expect(magicLinks.map((link) => link.staffId).sort()).toEqual(
      [ids.emailStaffId, ids.lineStaffId, ids.unfollowStaffId].sort(),
    );
    expect(magicLinks.map((link) => link.staffId)).not.toContain(ids.deletedStaffId);
    expect(magicLinks.map((link) => link.staffId)).not.toContain(ids.excludedStaffId);
    expect(magicLinks.map((link) => link.staffId)).not.toContain(ids.otherShopStaffId);
    expect(magicLinks.every((link) => link.shopId === ids.shopId && link.recruitmentId === ids.recruitmentId)).toBe(
      true,
    );
  });

  it("募集開始通知と未提出催促も対象店舗の有効スタッフだけを対象にする", async () => {
    const t = convexTest(schema, modules);

    const ids = await t.run(async (ctx) => {
      const shopId = await seedShop(ctx, "募集通知店舗");
      const otherShopId = await seedShop(ctx, "別店舗");
      const unsubmittedStaffId = await seedStaff(ctx, {
        shopId,
        name: "未提出スタッフ",
        email: "unsubmitted@example.com",
      });
      const submittedStaffId = await seedStaff(ctx, {
        shopId,
        name: "提出済みスタッフ",
        email: "submitted@example.com",
      });
      const lineStaffId = await seedStaff(ctx, {
        shopId,
        name: "LINE未提出スタッフ",
        email: "line-unsubmitted@example.com",
      });
      const deletedStaffId = await seedStaff(ctx, {
        shopId,
        name: "削除済みスタッフ",
        email: "deleted@example.com",
        isDeleted: true,
      });
      const excludedStaffId = await seedStaff(ctx, {
        shopId,
        name: "シフト対象外スタッフ",
        email: "excluded@example.com",
        excludedFromShift: true,
      });
      const otherShopStaffId = await seedStaff(ctx, {
        shopId: otherShopId,
        name: "別店舗スタッフ",
        email: "other@example.com",
      });
      await seedCanonicalStaffLineRecipient(ctx, {
        staffId: lineStaffId,
        lineUserId: "U_open_line",
        following: true,
      });

      const recruitmentId = await ctx.db.insert("recruitments", {
        shopId,
        periodStart: scenarioDate(7),
        periodEnd: scenarioDate(13),
        deadline: scenarioDate(3),
        shopClosedDates: [],
        status: "open",
        reminderScheduledAt: Date.now() + 24 * 60 * 60 * 1000,
        isDeleted: false,
        submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
      });
      await ctx.db.insert("shiftSubmissions", {
        recruitmentId,
        staffId: submittedStaffId,
        firstSubmittedAt: Date.now(),
        submittedAt: Date.now(),
      });
      return {
        recruitmentId,
        unsubmittedStaffId,
        submittedStaffId,
        lineStaffId,
        deletedStaffId,
        excludedStaffId,
        otherShopStaffId,
      };
    });

    const recruitmentData = await t.query(internal.notification.queries.getRecruitmentEmailData, {
      recruitmentId: ids.recruitmentId,
    });
    expect(recruitmentData?.staffEntries.map((staff) => staff.staffId).sort()).toEqual(
      [ids.unsubmittedStaffId, ids.submittedStaffId, ids.lineStaffId].sort(),
    );

    const reminderData = await t.query(internal.notification.reminderQueries.getReminderEmailData, {
      recruitmentId: ids.recruitmentId,
    });
    expect(reminderData?.staffEntries.map((staff) => staff.staffId).sort()).toEqual(
      [ids.unsubmittedStaffId, ids.lineStaffId].sort(),
    );
  });

  it("スタッフ削除後は既存リンク・session・LINE連携から提出/閲覧/通知に進めない", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);
    const staff = scenario.staff();

    const ids = await t.run(async (ctx) => {
      const { shopId } = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "delete-security-manager@example.com",
        shopName: "削除境界店舗",
      });
      const staffId = await seedStaff(ctx, { shopId, name: "削除対象スタッフ", email: "delete-target@example.com" });
      const recruitmentId = await ctx.db.insert("recruitments", {
        shopId,
        periodStart: scenarioDate(7),
        periodEnd: scenarioDate(9),
        deadline: scenarioDate(3),
        shopClosedDates: [],
        status: "open",
        isDeleted: false,
        submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
      });
      await seedSession(ctx, { sessionToken: "deleted-target-session", staffId, shopId, recruitmentId });
      await seedCanonicalStaffLineRecipient(ctx, { staffId, lineUserId: "U_deleted_target", following: true });
      return { shopId, staffId, recruitmentId };
    });
    const { token: magicToken } = await t.mutation(internal.notification.mutations.createMagicLink, {
      staffId: ids.staffId,
      shopId: ids.shopId,
      recruitmentId: ids.recruitmentId,
      accessKind: "submit",
    });
    await t.mutation(internal.line.mutations.createLinkTokenInternal, { staffId: ids.staffId, shopId: ids.shopId });

    await asManager.removePersonFromShop(ids.staffId);

    await expect(staff.verifyMagicLink(magicToken)).resolves.toMatchObject({
      status: "expired",
      reason: "invalid_link",
    });
    await expect(
      staff.getSubmissionPageData({ sessionToken: "deleted-target-session", recruitmentId: ids.recruitmentId }),
    ).resolves.toEqual({ status: "unavailable", reason: "invalid_link" });
    await expect(
      staff.submitShiftRequests({
        sessionToken: "deleted-target-session",
        recruitmentId: ids.recruitmentId,
        acceptedLegal: true,
        submission: {
          kind: "time",
          requests: [{ date: scenarioDate(7), startTime: "10:00", endTime: "18:00" }],
        },
      }),
    ).rejects.toThrow("Session expired");
    await expect(
      t.query(internal.notification.queries.getOpenRecruitmentNotificationDataForStaff, { staffId: ids.staffId }),
    ).resolves.toBeNull();
    await expect(
      t.query(internal.legal.queries.getStaffConsentNotificationDataInternal, { staffId: ids.staffId }),
    ).resolves.toBeNull();
  });

  it("同じorganizationの別人物へ同じLINE userIdを再連携できず、既存連携を奪わない", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);
    const line = scenario.line();

    const ids = await t.run(async (ctx) => {
      const { shopId } = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "line-relink-manager@example.com",
        shopName: "LINE再連携店舗",
      });
      const oldStaffId = await seedStaff(ctx, { shopId, name: "旧スタッフ", email: "old-line@example.com" });
      const newStaffId = await seedStaff(ctx, { shopId, name: "新スタッフ", email: "new-line@example.com" });
      const oldRecipient = await seedCanonicalStaffLineRecipient(ctx, {
        staffId: oldStaffId,
        lineUserId: "U_relink_shared",
        following: true,
      });
      await seedStaffLineAccount(ctx, { staffId: oldStaffId, shopId, lineUserId: "U_relink_shared", following: true });
      return { oldStaffId, newStaffId, oldRecipient };
    });
    await asManager.createRecruitment({
      periodStart: scenarioDate(7),
      periodEnd: scenarioDate(13),
      deadline: scenarioDate(3),
    });

    const link = await asManager.generateLineLinkToken(ids.newStaffId);
    const validation = await line.validateLinkToken(link.token);
    expect(validation.status).toBe("ok");
    if (validation.status !== "ok") throw new Error("LINE token validation failed");

    await expect(
      line.finalizeLinking({
        staffId: ids.newStaffId,
        tokenDocId: validation.tokenDocId,
        lineUserId: "U_relink_shared",
        lineFollowing: true,
      }),
    ).rejects.toMatchObject({ data: { code: LINE_LINKED_TO_OTHER_PERSON_ERROR_CODE } });

    const accounts = await t.run(async (ctx) => {
      const oldAccount = await ctx.db
        .query("staffLineAccounts")
        .withIndex("by_staffId", (q) => q.eq("staffId", ids.oldStaffId))
        .first();
      const newAccount = await ctx.db
        .query("staffLineAccounts")
        .withIndex("by_staffId", (q) => q.eq("staffId", ids.newStaffId))
        .first();
      const oldLink = await ctx.db.get(ids.oldRecipient.organizationPersonLineLinkId);
      const provider = await ctx.db.get(ids.oldRecipient.lineProviderUserId);
      const token = await ctx.db.get(validation.tokenDocId);
      return { oldAccount, newAccount, oldLink, provider, token };
    });
    expect(accounts.oldAccount).toMatchObject({
      isDeleted: false,
      following: true,
      lineUserId: "U_relink_shared",
    });
    expect(accounts.newAccount).toBeNull();
    expect(accounts.oldLink).toMatchObject({
      organizationPersonId: ids.oldRecipient.organizationPersonId,
      lineProviderUserId: ids.oldRecipient.lineProviderUserId,
      isDeleted: false,
    });
    expect(accounts.provider).toMatchObject({ lineUserId: "U_relink_shared", following: true, isDeleted: false });
    expect(accounts.token?.usedAt).toBeUndefined();
    expect(accounts.token?.revokedAt).toBeUndefined();

    const scheduled = await readScheduledFunctions(t);
    expect(
      countScheduledJobs(scheduled, "notification/actions:sendOpenRecruitmentNotificationLinesForStaff", {
        staffId: ids.oldStaffId,
      }),
    ).toBe(0);
    expect(
      countScheduledJobs(scheduled, "notification/actions:sendOpenRecruitmentNotificationLinesForStaff", {
        staffId: ids.newStaffId,
      }),
    ).toBe(0);
  });
});
