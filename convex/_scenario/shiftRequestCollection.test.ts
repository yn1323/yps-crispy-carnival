import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import {
  MANAGER_SUBJECT,
  readScheduledFunctions,
  SCENARIO_NOW,
  scenarioDate,
  seedSession,
  seedStaff,
} from "../_test/scenarioBuilders";
import { createScenario } from "../_test/scenarioFixtures";
import { seedManagerShop } from "../_test/seed";
import { modules, schema } from "../_test/setup.test-helper";

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().split("T")[0];
}

describe("希望シフト回収シナリオ", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(SCENARIO_NOW);
  });
  afterEach(() => vi.useRealTimers());

  it("募集作成から提出リンク、希望シフトの提出、再提出、催促対象まで整合する", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);
    const staff = scenario.staff();

    // Arrange: 募集対象のスタッフを提出済み、全休み、未提出に分けて用意する。
    const ids = await t.run(async (ctx) => {
      const { shopId } = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "manager@example.com",
        shopName: "シナリオ店舗",
      });
      const submittedStaffId = await seedStaff(ctx, {
        shopId,
        name: "提出スタッフ",
        email: "submitted@example.com",
      });
      const allOffStaffId = await seedStaff(ctx, {
        shopId,
        name: "全休みスタッフ",
        email: "all-off@example.com",
      });
      const unsubmittedStaffId = await seedStaff(ctx, {
        shopId,
        name: "未提出スタッフ",
        email: "unsubmitted@example.com",
      });
      return { shopId, submittedStaffId, allOffStaffId, unsubmittedStaffId };
    });
    const recruitmentInput = {
      periodStart: scenarioDate(7),
      periodEnd: scenarioDate(13),
      deadline: scenarioDate(3),
    };

    // Act: シフト担当者が募集を作成する。
    const recruitmentId = await asManager.createRecruitment(recruitmentInput);

    // Assert: 募集作成直後の通知予約とダッシュボード集計が整合する。
    const scheduledAfterCreate = await readScheduledFunctions(t);
    expect(
      scheduledAfterCreate.some((job) => job.name === "notification/actions:sendRecruitmentNotificationEmails"),
    ).toBe(true);
    const initialRecruitments = await asManager.getDashboardRecruitments();
    expect(initialRecruitments.page[0]).toMatchObject({ _id: recruitmentId, responseCount: 0, status: "open" });

    // Act: 提出スタッフが通知リンクから提出フォームを開く。
    const { token } = await t.mutation(internal.notification.mutations.createMagicLink, {
      staffId: ids.submittedStaffId,
      shopId: ids.shopId,
      recruitmentId,
      accessKind: "submit",
    });
    const verified = await staff.verifyMagicLink(token);
    expect(verified.status).toBe("ok");
    if (verified.status !== "ok") throw new Error("magic link verification failed");

    // Assert: 提出ページには募集作成時点の店舗情報と未提出状態が表示される。
    const submissionPageResult = await staff.getSubmissionPageData({
      sessionToken: verified.sessionToken,
      recruitmentId,
    });
    expect(submissionPageResult.status).toBe("ok");
    if (submissionPageResult.status !== "ok") throw new Error("提出画面を取得できませんでした");
    const submissionPage = submissionPageResult.data;
    expect(submissionPage).toMatchObject({
      shopName: "シナリオ店舗",
      staffName: "提出スタッフ",
      hasSubmitted: false,
      legalConsentRequired: true,
      timeRange: { startTime: "09:00", endTime: "22:00" },
    });

    // Act: 通常提出、全休み提出、再提出を行う。
    await staff.submitShiftRequests({
      sessionToken: verified.sessionToken,
      recruitmentId,
      acceptedLegal: true,
      submission: {
        kind: "time",
        requests: [{ date: recruitmentInput.periodStart, startTime: "10:00", endTime: "18:00" }],
      },
    });
    await t.run(async (ctx) => {
      await seedSession(ctx, {
        sessionToken: "scenario-all-off-session",
        staffId: ids.allOffStaffId,
        shopId: ids.shopId,
        recruitmentId,
      });
    });
    await staff.submitShiftRequests({
      sessionToken: "scenario-all-off-session",
      recruitmentId,
      acceptedLegal: true,
      submission: { kind: "time", requests: [] },
      dateNotes: [{ date: recruitmentInput.periodStart, note: "テスト期間のため休みたいです" }],
    });
    await staff.submitShiftRequests({
      sessionToken: verified.sessionToken,
      recruitmentId,
      submission: {
        kind: "time",
        requests: [{ date: recruitmentInput.periodStart, startTime: "12:00", endTime: "20:00" }],
      },
      dateNotes: [{ date: recruitmentInput.periodStart, note: "12時以降なら入れます" }],
    });

    // Assert: 提出集計、シフト表、催促対象が提出状態を正しく反映する。
    const recruitmentsAfterSubmit = await asManager.getDashboardRecruitments();
    expect(recruitmentsAfterSubmit.page[0].responseCount).toBe(2);

    const board = await asManager.getShiftBoardData(recruitmentId);
    const staffById = new Map(board?.staffs.map((staff) => [staff._id, staff]));
    expect(staffById.get(ids.submittedStaffId)?.isSubmitted).toBe(true);
    expect(staffById.get(ids.allOffStaffId)?.isSubmitted).toBe(true);
    expect(staffById.get(ids.unsubmittedStaffId)?.isSubmitted).toBe(false);
    expect(board?.requestedSlots).toEqual([
      { staffId: ids.submittedStaffId, date: recruitmentInput.periodStart, startTime: "12:00", endTime: "20:00" },
    ]);
    const dateNotes = await asManager.getShiftBoardDateNotes(recruitmentId);
    expect(new Set(dateNotes?.map((entry) => `${entry.staffId}:${entry.date}:${entry.note}`))).toEqual(
      new Set([
        `${ids.submittedStaffId}:${recruitmentInput.periodStart}:12時以降なら入れます`,
        `${ids.allOffStaffId}:${recruitmentInput.periodStart}:テスト期間のため休みたいです`,
      ]),
    );

    const reminderData = await t.query(internal.notification.reminderQueries.getReminderEmailData, { recruitmentId });
    expect(reminderData?.staffEntries.map((staff) => staff.staffId)).toEqual([ids.unsubmittedStaffId]);
  });

  it("店舗時間変更後も、募集作成時のシフト時間スナップショットで提出できる", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);
    const staff = scenario.staff();

    // Arrange: 募集作成後に店舗営業時間を変更するための店舗とスタッフを用意する。
    const { shopId, staffId } = await t.run(async (ctx) => {
      const seeded = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "manager-snapshot@example.com",
        shopName: "時間変更店舗",
      });
      const staffId = await seedStaff(ctx, {
        shopId: seeded.shopId,
        name: "提出スタッフ",
        email: "snapshot-staff@example.com",
      });
      return { shopId: seeded.shopId, staffId };
    });
    const recruitmentInput = {
      periodStart: scenarioDate(7),
      periodEnd: scenarioDate(13),
      deadline: scenarioDate(3),
    };

    // Act: 募集作成後に店舗設定を変更し、スタッフの提出セッションを用意する。
    const recruitmentId = await asManager.createRecruitment(recruitmentInput);
    await asManager.updateShopSettings({
      shopName: "時間変更店舗",
      submissionPattern: { kind: "time", startTime: "12:00", endTime: "20:00" },
      regularClosedDays: [],
    });
    await t.run(async (ctx) => {
      await seedSession(ctx, {
        sessionToken: "scenario-snapshot-session",
        staffId,
        shopId,
        recruitmentId,
      });
    });

    // Assert: 提出ページは募集作成時点のシフト時間スナップショットを使う。
    const submissionPageResult = await staff.getSubmissionPageData({
      sessionToken: "scenario-snapshot-session",
      recruitmentId,
    });
    expect(submissionPageResult.status).toBe("ok");
    if (submissionPageResult.status !== "ok") throw new Error("提出画面を取得できませんでした");
    const submissionPage = submissionPageResult.data;
    expect(submissionPage.timeRange).toEqual({ startTime: "09:00", endTime: "22:00" });

    // Act: 変更前スナップショットの時間帯で提出する。
    await staff.submitShiftRequests({
      sessionToken: "scenario-snapshot-session",
      recruitmentId,
      acceptedLegal: true,
      submission: {
        kind: "time",
        requests: [{ date: recruitmentInput.periodStart, startTime: "10:00", endTime: "18:00" }],
      },
    });

    // Assert: シフト表も募集作成時点の時間範囲を保持する。
    const board = await asManager.getShiftBoardData(recruitmentId);
    expect(board?.timeRange.editableStartMinutes).toBe(540);
    expect(board?.timeRange.editableEndMinutes).toBe(1320);
  });

  it("日付選択提出は定休日を拒否し、再提出で日付明細だけを全置換する", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);
    const staff = scenario.staff();

    const { shopId, staffId } = await t.run(async (ctx) => {
      const seeded = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "manager-date-only@example.com",
        shopName: "日付選択提出店舗",
      });
      const staffId = await seedStaff(ctx, {
        shopId: seeded.shopId,
        name: "日付選択提出スタッフ",
        email: "date-only-staff@example.com",
      });
      return { shopId: seeded.shopId, staffId };
    });
    await asManager.updateShopSettings({
      shopName: "日付選択提出店舗",
      regularClosedDays: [],
      submissionPattern: { kind: "dateOnly" },
    });
    const recruitmentInput = {
      periodStart: scenarioDate(7),
      periodEnd: scenarioDate(13),
      deadline: scenarioDate(3),
    };
    const shopClosedDate = addDays(recruitmentInput.periodStart, 1);
    const firstWorkingDate = recruitmentInput.periodStart;
    const secondWorkingDate = addDays(recruitmentInput.periodStart, 2);
    const resubmittedWorkingDate = addDays(recruitmentInput.periodStart, 3);
    const recruitmentId = await asManager.createRecruitment({
      ...recruitmentInput,
      shopClosedDates: [shopClosedDate],
    });
    await t.run(async (ctx) => {
      await seedSession(ctx, {
        sessionToken: "scenario-date-only-session",
        staffId,
        shopId,
        recruitmentId,
      });
    });

    const submissionPageResult = await staff.getSubmissionPageData({
      sessionToken: "scenario-date-only-session",
      recruitmentId,
    });
    expect(submissionPageResult.status).toBe("ok");
    if (submissionPageResult.status !== "ok") throw new Error("提出画面を取得できませんでした");
    const submissionPage = submissionPageResult.data;
    expect(submissionPage.submissionPattern).toEqual({ kind: "dateOnly" });
    expect(submissionPage.shopClosedDates).toEqual([shopClosedDate]);

    await expect(
      staff.submitShiftRequests({
        sessionToken: "scenario-date-only-session",
        recruitmentId,
        acceptedLegal: true,
        submission: {
          kind: "dateOnly",
          workingDates: [firstWorkingDate, shopClosedDate],
        },
      }),
    ).rejects.toThrow("定休日には希望シフトを提出できません");

    await staff.submitShiftRequests({
      sessionToken: "scenario-date-only-session",
      recruitmentId,
      acceptedLegal: true,
      submission: {
        kind: "dateOnly",
        workingDates: [firstWorkingDate, secondWorkingDate],
      },
    });
    await staff.submitShiftRequests({
      sessionToken: "scenario-date-only-session",
      recruitmentId,
      submission: {
        kind: "dateOnly",
        workingDates: [resubmittedWorkingDate],
      },
    });

    const [recruitmentsAfterSubmit, board, storage] = await Promise.all([
      asManager.getDashboardRecruitments(),
      asManager.getShiftBoardData(recruitmentId),
      t.run(async (ctx) => {
        const slots = await ctx.db
          .query("shiftSubmissionSlots")
          .withIndex("by_recruitmentId_staffId", (q) => q.eq("recruitmentId", recruitmentId).eq("staffId", staffId))
          .collect();
        const dates = await ctx.db
          .query("shiftSubmissionDates")
          .withIndex("by_recruitmentId_staffId", (q) => q.eq("recruitmentId", recruitmentId).eq("staffId", staffId))
          .collect();
        return { slots, dates };
      }),
    ]);

    expect(recruitmentsAfterSubmit.page[0].responseCount).toBe(1);
    expect(storage.slots).toHaveLength(0);
    expect(storage.dates.map((entry) => entry.date)).toEqual([resubmittedWorkingDate]);
    expect(board?.requestedSlots).toEqual([]);
    expect(board?.requestedDates).toEqual([{ staffId, date: resubmittedWorkingDate }]);
  });

  it("募集作成時の提出方法スナップショットでパターン選択での提出を時間枠化できる", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);
    const staff = scenario.staff();

    // Arrange: 勤務パターンの店舗設定で募集を作成し、その後に店舗側の勤務パターンを別IDへ変える。
    const { shopId, staffId } = await t.run(async (ctx) => {
      const seeded = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "manager-pattern-snapshot@example.com",
        shopName: "提出方法スナップショット店舗",
      });
      const staffId = await seedStaff(ctx, {
        shopId: seeded.shopId,
        name: "パターン提出スタッフ",
        email: "pattern-staff@example.com",
      });
      return { shopId: seeded.shopId, staffId };
    });
    await asManager.updateShopSettings({
      shopName: "提出方法スナップショット店舗",
      regularClosedDays: [],
      submissionPattern: {
        kind: "shiftType",
        options: [
          { id: "morning", name: "早番", startTime: "09:00", endTime: "15:00", sortOrder: 0 },
          { id: "late", name: "遅番", startTime: "15:00", endTime: "22:00", sortOrder: 1 },
        ],
      },
    });
    const recruitmentInput = {
      periodStart: scenarioDate(7),
      periodEnd: scenarioDate(13),
      deadline: scenarioDate(3),
    };
    const recruitmentId = await asManager.createRecruitment(recruitmentInput);
    await asManager.updateShopSettings({
      shopName: "提出方法スナップショット店舗",
      regularClosedDays: [],
      submissionPattern: {
        kind: "shiftType",
        options: [{ id: "new-late", name: "新遅番", startTime: "16:00", endTime: "23:00", sortOrder: 0 }],
      },
    });
    await t.run(async (ctx) => {
      await seedSession(ctx, {
        sessionToken: "scenario-pattern-snapshot-session",
        staffId,
        shopId,
        recruitmentId,
      });
    });

    // Assert: 提出ページは募集作成時点の勤務パターン設定を保持する。
    const submissionPageResult = await staff.getSubmissionPageData({
      sessionToken: "scenario-pattern-snapshot-session",
      recruitmentId,
    });
    expect(submissionPageResult.status).toBe("ok");
    if (submissionPageResult.status !== "ok") throw new Error("提出画面を取得できませんでした");
    const submissionPage = submissionPageResult.data;
    expect(submissionPage.submissionPattern).toEqual({
      kind: "shiftType",
      options: [
        { id: "morning", name: "早番", startTime: "09:00", endTime: "15:00", sortOrder: 0 },
        { id: "late", name: "遅番", startTime: "15:00", endTime: "22:00", sortOrder: 1 },
      ],
    });

    // Act: 変更後の店舗設定にしか存在しない勤務パターンIDは拒否され、募集作成時点のIDでは提出できる。
    await expect(
      staff.submitShiftRequests({
        sessionToken: "scenario-pattern-snapshot-session",
        recruitmentId,
        acceptedLegal: true,
        submission: { kind: "shiftType", selections: [{ date: recruitmentInput.periodStart, optionId: "new-late" }] },
      }),
    ).rejects.toThrow("勤務パターンが見つかりません");
    await staff.submitShiftRequests({
      sessionToken: "scenario-pattern-snapshot-session",
      recruitmentId,
      acceptedLegal: true,
      submission: { kind: "shiftType", selections: [{ date: recruitmentInput.periodStart, optionId: "late" }] },
    });

    // Assert: シフト表では勤務パターンが時間枠として扱われる。
    const [recruitmentsAfterSubmit, board] = await Promise.all([
      asManager.getDashboardRecruitments(),
      asManager.getShiftBoardData(recruitmentId),
    ]);
    expect(recruitmentsAfterSubmit.page[0].responseCount).toBe(1);
    expect(board?.requestedSlots).toEqual([
      { staffId, date: recruitmentInput.periodStart, startTime: "15:00", endTime: "22:00", optionId: "late" },
    ]);
  });

  it("提出リンクは提出期限後も開始日前なら閲覧でき、未提出は初回提出だけできる", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);
    const staff = scenario.staff();

    const { shopId, submittedStaffId, unsubmittedStaffId } = await t.run(async (ctx) => {
      const seeded = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "manager-multi-browser@example.com",
        shopName: "複数ブラウザ店舗",
      });
      const submittedStaffId = await seedStaff(ctx, {
        shopId: seeded.shopId,
        name: "複数ブラウザスタッフ",
        email: "multi-browser@example.com",
      });
      const unsubmittedStaffId = await seedStaff(ctx, {
        shopId: seeded.shopId,
        name: "未提出スタッフ",
        email: "deadline-unsubmitted@example.com",
      });
      return { shopId: seeded.shopId, submittedStaffId, unsubmittedStaffId };
    });
    const recruitmentInput = {
      periodStart: scenarioDate(7),
      periodEnd: scenarioDate(13),
      deadline: scenarioDate(3),
    };
    const recruitmentId = await asManager.createRecruitment(recruitmentInput);
    const { token } = await t.mutation(internal.notification.mutations.getOrCreateSubmitMagicLink, {
      staffId: submittedStaffId,
      shopId,
      recruitmentId,
      expiresAt: new Date(`${addDays(recruitmentInput.deadline, 1)}T00:00:00.000Z`).getTime(),
    });

    const firstBrowser = await staff.verifyMagicLink(token);
    const secondBrowser = await staff.verifyMagicLink(token);
    expect(firstBrowser.status).toBe("ok");
    expect(secondBrowser.status).toBe("ok");
    if (firstBrowser.status !== "ok" || secondBrowser.status !== "ok") {
      throw new Error("submit link should be reusable before deadline");
    }
    expect(firstBrowser.sessionToken).not.toBe(secondBrowser.sessionToken);

    const [firstBrowserPage, secondBrowserPage] = await Promise.all([
      staff.getSubmissionPageData({ sessionToken: firstBrowser.sessionToken, recruitmentId }),
      staff.getSubmissionPageData({ sessionToken: secondBrowser.sessionToken, recruitmentId }),
    ]);
    expect(firstBrowserPage).toMatchObject({
      status: "ok",
      data: { staffName: "複数ブラウザスタッフ", hasSubmitted: false },
    });
    expect(secondBrowserPage).toMatchObject({
      status: "ok",
      data: { staffName: "複数ブラウザスタッフ", hasSubmitted: false },
    });

    await staff.submitShiftRequests({
      sessionToken: firstBrowser.sessionToken,
      recruitmentId,
      acceptedLegal: true,
      submission: {
        kind: "time",
        requests: [{ date: recruitmentInput.periodStart, startTime: "10:00", endTime: "18:00" }],
      },
    });
    await staff.submitShiftRequests({
      sessionToken: secondBrowser.sessionToken,
      recruitmentId,
      submission: {
        kind: "time",
        requests: [{ date: recruitmentInput.periodStart, startTime: "12:00", endTime: "20:00" }],
      },
    });

    const board = await asManager.getShiftBoardData(recruitmentId);
    expect(board?.requestedSlots).toEqual([
      { staffId: submittedStaffId, date: recruitmentInput.periodStart, startTime: "12:00", endTime: "20:00" },
    ]);

    const { token: unsubmittedToken } = await t.mutation(internal.notification.mutations.getOrCreateSubmitMagicLink, {
      staffId: unsubmittedStaffId,
      shopId,
      recruitmentId,
      expiresAt: new Date(`${addDays(recruitmentInput.deadline, 1)}T00:00:00.000Z`).getTime(),
    });

    vi.setSystemTime(new Date(`${addDays(recruitmentInput.deadline, 1)}T00:00:00.000Z`));
    await expect(staff.verifyMagicLink(token)).resolves.toMatchObject({ status: "ok", recruitmentId });
    await expect(
      staff.getSubmissionPageData({ sessionToken: secondBrowser.sessionToken, recruitmentId }),
    ).resolves.toMatchObject({
      status: "ok",
      data: {
        isBeforeDeadline: false,
        hasSubmitted: true,
        existingRequests: [{ date: recruitmentInput.periodStart, startTime: "12:00", endTime: "20:00" }],
      },
    });
    await expect(
      staff.submitShiftRequests({
        sessionToken: secondBrowser.sessionToken,
        recruitmentId,
        submission: {
          kind: "time",
          requests: [{ date: recruitmentInput.periodStart, startTime: "14:00", endTime: "21:00" }],
        },
      }),
    ).rejects.toThrow("Deadline passed");

    const unsubmittedAfterDeadline = await staff.verifyMagicLink(unsubmittedToken);
    expect(unsubmittedAfterDeadline.status).toBe("ok");
    if (unsubmittedAfterDeadline.status !== "ok") {
      throw new Error("submit link should remain readable until confirmation");
    }
    await expect(
      staff.getSubmissionPageData({ sessionToken: unsubmittedAfterDeadline.sessionToken, recruitmentId }),
    ).resolves.toMatchObject({
      status: "ok",
      data: { isBeforeDeadline: false, hasSubmitted: false, existingRequests: [] },
    });
    await staff.submitShiftRequests({
      sessionToken: unsubmittedAfterDeadline.sessionToken,
      recruitmentId,
      acceptedLegal: true,
      submission: {
        kind: "time",
        requests: [{ date: recruitmentInput.periodStart, startTime: "09:00", endTime: "17:00" }],
      },
    });
    await expect(
      staff.getSubmissionPageData({ sessionToken: unsubmittedAfterDeadline.sessionToken, recruitmentId }),
    ).resolves.toMatchObject({
      status: "ok",
      data: {
        isBeforeDeadline: false,
        hasSubmitted: true,
        existingRequests: [{ date: recruitmentInput.periodStart, startTime: "09:00", endTime: "17:00" }],
      },
    });
    await expect(
      staff.submitShiftRequests({
        sessionToken: unsubmittedAfterDeadline.sessionToken,
        recruitmentId,
        submission: {
          kind: "time",
          requests: [{ date: recruitmentInput.periodStart, startTime: "10:00", endTime: "18:00" }],
        },
      }),
    ).rejects.toThrow("Deadline passed");

    await asManager.confirmRecruitment(recruitmentId);
    await expect(staff.verifyMagicLink(token)).resolves.toMatchObject({
      status: "expired",
      reason: "submission_closed",
      recruitmentId,
    });
    await expect(
      staff.getSubmissionPageData({ sessionToken: secondBrowser.sessionToken, recruitmentId }),
    ).resolves.toEqual({ status: "unavailable", reason: "submission_closed" });
  });

  it("過去のシフトあり週を次回募集の前回パターンとして再利用できる", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);
    const staff = scenario.staff();

    // Arrange: シフトあり週、全休み週、2週間募集の順に同じスタッフの提出セッションを用意する。
    const { shopId, staffId } = await t.run(async (ctx) => {
      const seeded = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "manager-reuse@example.com",
        shopName: "履歴再利用店舗",
      });
      const staffId = await seedStaff(ctx, {
        shopId: seeded.shopId,
        name: "履歴再利用スタッフ",
        email: "reuse-staff@example.com",
      });
      return { shopId: seeded.shopId, staffId };
    });
    const workedWeekInput = {
      periodStart: scenarioDate(8),
      periodEnd: scenarioDate(14),
      deadline: scenarioDate(7),
    };
    const allOffWeekInput = {
      periodStart: scenarioDate(15),
      periodEnd: scenarioDate(21),
      deadline: scenarioDate(14),
    };
    const currentInput = {
      periodStart: scenarioDate(22),
      periodEnd: scenarioDate(35),
      deadline: scenarioDate(21),
    };

    const workedRecruitmentId = await asManager.createRecruitment(workedWeekInput);
    const allOffRecruitmentId = await asManager.createRecruitment(allOffWeekInput);
    const currentRecruitmentId = await asManager.createRecruitment(currentInput);
    await t.run(async (ctx) => {
      await seedSession(ctx, {
        sessionToken: "scenario-reuse-worked-session",
        staffId,
        shopId,
        recruitmentId: workedRecruitmentId,
      });
      await seedSession(ctx, {
        sessionToken: "scenario-reuse-all-off-session",
        staffId,
        shopId,
        recruitmentId: allOffRecruitmentId,
      });
      await seedSession(ctx, {
        sessionToken: "scenario-reuse-current-session",
        staffId,
        shopId,
        recruitmentId: currentRecruitmentId,
      });
    });

    // Act: 前々回はシフトあり、前回は全休みで提出する。
    await staff.submitShiftRequests({
      sessionToken: "scenario-reuse-worked-session",
      recruitmentId: workedRecruitmentId,
      acceptedLegal: true,
      submission: {
        kind: "time",
        requests: [
          { date: workedWeekInput.periodStart, startTime: "10:00", endTime: "18:00" },
          { date: addDays(workedWeekInput.periodStart, 2), startTime: "12:00", endTime: "20:00" },
        ],
      },
      dateNotes: [
        { date: workedWeekInput.periodStart, note: "17時以降なら入れます" },
        { date: addDays(workedWeekInput.periodStart, 4), note: "金曜は休みたいです" },
      ],
    });
    await staff.submitShiftRequests({
      sessionToken: "scenario-reuse-all-off-session",
      recruitmentId: allOffRecruitmentId,
      submission: { kind: "time", requests: [] },
    });

    // Assert: 次の募集では全休み週を飛ばし、シフトあり週の曜日パターンと、休みの日を含むメモが返る。
    const currentPageResult = await staff.getSubmissionPageData({
      sessionToken: "scenario-reuse-current-session",
      recruitmentId: currentRecruitmentId,
    });
    expect(currentPageResult.status).toBe("ok");
    if (currentPageResult.status !== "ok") throw new Error("提出画面を取得できませんでした");
    expect(currentPageResult.data.previousWeeklyPattern).toEqual({
      sourceWeekStart: workedWeekInput.periodStart,
      days: [
        { weekday: 1, startTime: "10:00", endTime: "18:00" },
        { weekday: 3, startTime: "12:00", endTime: "20:00" },
      ],
      notes: [
        { weekday: 1, note: "17時以降なら入れます" },
        { weekday: 5, note: "金曜は休みたいです" },
      ],
    });

    // Act: 返されたパターンを2週間分に反映した想定で提出する。
    const repeatedRequests = [
      { date: currentInput.periodStart, startTime: "10:00", endTime: "18:00" },
      { date: addDays(currentInput.periodStart, 2), startTime: "12:00", endTime: "20:00" },
      { date: addDays(currentInput.periodStart, 7), startTime: "10:00", endTime: "18:00" },
      { date: addDays(currentInput.periodStart, 9), startTime: "12:00", endTime: "20:00" },
    ];
    await staff.submitShiftRequests({
      sessionToken: "scenario-reuse-current-session",
      recruitmentId: currentRecruitmentId,
      submission: { kind: "time", requests: repeatedRequests },
    });

    // Assert: 提出集計とシフト表の希望スロットも、再利用後の提出内容として整合する。
    const recruitmentsAfterSubmit = await asManager.getDashboardRecruitments();
    expect(
      recruitmentsAfterSubmit.page.find((recruitment) => recruitment._id === currentRecruitmentId)?.responseCount,
    ).toBe(1);
    const board = await asManager.getShiftBoardData(currentRecruitmentId);
    expect(board?.requestedSlots).toEqual(repeatedRequests.map((request) => ({ staffId, ...request })));
  });

  it("2人が前回と同じシフトを当てはめても、本人の時間とメモだけが営業日に入り、定休日と臨時休業日には入らない", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);
    const staff = scenario.staff();

    // Arrange: 水曜が定休日の店舗に3名。第1週は月曜から日曜、第2週は金曜が臨時休業日になる。
    const ids = await t.run(async (ctx) => {
      const seeded = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "previous-pattern-manager@example.com",
        shopName: "前回のシフトの店舗",
      });
      const staffA = await seedStaff(ctx, {
        shopId: seeded.shopId,
        name: "スタッフA",
        email: "previous-a@example.com",
      });
      const staffB = await seedStaff(ctx, {
        shopId: seeded.shopId,
        name: "スタッフB",
        email: "previous-b@example.com",
      });
      const staffC = await seedStaff(ctx, {
        shopId: seeded.shopId,
        name: "スタッフC",
        email: "previous-c@example.com",
      });
      return { shopId: seeded.shopId, staffA, staffB, staffC };
    });
    await asManager.updateShopSettings({ shopName: "前回のシフトの店舗", regularClosedDays: ["wed"] });
    // SCENARIO_NOW（2026-05-10）は日曜日。第1週は翌週の月曜（05-18）から始める。
    const firstMonday = scenarioDate(8);
    const secondMonday = scenarioDate(15);
    const firstRecruitmentId = await asManager.createRecruitment({
      periodStart: firstMonday,
      periodEnd: addDays(firstMonday, 6),
      deadline: scenarioDate(7),
      shopClosedDates: [addDays(firstMonday, 2)],
    });
    const secondClosedDates = [addDays(secondMonday, 2), addDays(secondMonday, 4)];
    const secondRecruitmentId = await asManager.createRecruitment({
      periodStart: secondMonday,
      periodEnd: addDays(secondMonday, 6),
      deadline: scenarioDate(14),
      shopClosedDates: secondClosedDates,
    });
    const sessionOf = (name: string, week: "first" | "second") => `previous-pattern-${name}-${week}`;
    await t.run(async (ctx) => {
      for (const [name, staffId] of [
        ["a", ids.staffA],
        ["b", ids.staffB],
        ["c", ids.staffC],
      ] as const) {
        await seedSession(ctx, {
          sessionToken: sessionOf(name, "first"),
          staffId,
          shopId: ids.shopId,
          recruitmentId: firstRecruitmentId,
        });
        await seedSession(ctx, {
          sessionToken: sessionOf(name, "second"),
          staffId,
          shopId: ids.shopId,
          recruitmentId: secondRecruitmentId,
        });
      }
    });

    // Act: 第1週に、AとBが別々の曜日と時間の希望と、出勤日と休みの日のメモを提出する。Cは提出しない。
    await staff.submitShiftRequests({
      sessionToken: sessionOf("a", "first"),
      recruitmentId: firstRecruitmentId,
      acceptedLegal: true,
      submission: {
        kind: "time",
        requests: [
          { date: firstMonday, startTime: "10:00", endTime: "18:00" },
          { date: addDays(firstMonday, 4), startTime: "12:00", endTime: "20:00" },
        ],
      },
      dateNotes: [
        { date: firstMonday, note: "Aの月曜は17時まで" },
        { date: addDays(firstMonday, 3), note: "Aの木曜は通院" },
      ],
    });
    await staff.submitShiftRequests({
      sessionToken: sessionOf("b", "first"),
      recruitmentId: firstRecruitmentId,
      acceptedLegal: true,
      submission: {
        kind: "time",
        requests: [
          { date: addDays(firstMonday, 1), startTime: "09:00", endTime: "15:00" },
          { date: addDays(firstMonday, 4), startTime: "17:00", endTime: "22:00" },
        ],
      },
      dateNotes: [
        { date: addDays(firstMonday, 1), note: "Bの火曜は早上がり" },
        { date: addDays(firstMonday, 5), note: "Bの土曜は休み希望" },
      ],
    });

    // Assert: 第2週の提出画面には、本人の第1週の時間とメモだけが返り、提出していないCには何も返らない。
    const readPreviousPattern = async (name: string) => {
      const page = await staff.getSubmissionPageData({
        sessionToken: sessionOf(name, "second"),
        recruitmentId: secondRecruitmentId,
      });
      if (page.status !== "ok") throw new Error("提出画面を取得できませんでした");
      return page.data.previousWeeklyPattern;
    };
    const patternOfA = await readPreviousPattern("a");
    const patternOfB = await readPreviousPattern("b");
    expect(patternOfA).toEqual({
      sourceWeekStart: firstMonday,
      days: [
        { weekday: 1, startTime: "10:00", endTime: "18:00" },
        { weekday: 5, startTime: "12:00", endTime: "20:00" },
      ],
      notes: [
        { weekday: 1, note: "Aの月曜は17時まで" },
        { weekday: 4, note: "Aの木曜は通院" },
      ],
    });
    expect(patternOfB).toEqual({
      sourceWeekStart: firstMonday,
      days: [
        { weekday: 2, startTime: "09:00", endTime: "15:00" },
        { weekday: 5, startTime: "17:00", endTime: "22:00" },
      ],
      notes: [
        { weekday: 2, note: "Bの火曜は早上がり" },
        { weekday: 6, note: "Bの土曜は休み希望" },
      ],
    });
    await expect(readPreviousPattern("c")).resolves.toBeNull();

    // Act: 返された内容を、提出画面と同じく曜日の合う営業日へ当てはめて、第2週の希望として提出する。
    const secondWeekDates = Array.from({ length: 7 }, (_, index) => addDays(secondMonday, index)).filter(
      (date) => !secondClosedDates.includes(date),
    );
    const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
    const applyToSecondWeek = (pattern: NonNullable<typeof patternOfA>) => ({
      requests: secondWeekDates.flatMap((date) =>
        pattern.days
          .filter((day) => day.weekday === weekdayOf(date))
          .map(({ startTime, endTime }) => ({ date, startTime, endTime })),
      ),
      dateNotes: secondWeekDates.flatMap((date) =>
        pattern.notes.filter((entry) => entry.weekday === weekdayOf(date)).map(({ note }) => ({ date, note })),
      ),
    });
    if (!patternOfA || !patternOfB) throw new Error("前回のシフトが返りませんでした");
    for (const [name, pattern] of [
      ["a", patternOfA],
      ["b", patternOfB],
    ] as const) {
      const applied = applyToSecondWeek(pattern);
      await staff.submitShiftRequests({
        sessionToken: sessionOf(name, "second"),
        recruitmentId: secondRecruitmentId,
        submission: { kind: "time", requests: applied.requests },
        dateNotes: applied.dateNotes,
      });
    }

    // Assert: 第2週のシフト表には、Aの月曜とBの火曜だけが入る。臨時休業日の金曜の希望は、2人とも入らない。
    const board = await asManager.getShiftBoardData(secondRecruitmentId);
    const byStaffAndDate = (left: { staffId: string; date: string }, right: { staffId: string; date: string }) =>
      `${left.staffId}:${left.date}`.localeCompare(`${right.staffId}:${right.date}`);
    expect([...(board?.requestedSlots ?? [])].sort(byStaffAndDate)).toEqual(
      [
        { staffId: ids.staffA, date: secondMonday, startTime: "10:00", endTime: "18:00" },
        { staffId: ids.staffB, date: addDays(secondMonday, 1), startTime: "09:00", endTime: "15:00" },
      ].sort(byStaffAndDate),
    );

    // Assert: 連絡事項にも、本人のメモだけが、出勤日にも休みの日にも営業日の分だけ入る。
    const notes = await asManager.getShiftBoardDateNotes(secondRecruitmentId);
    expect([...(notes ?? [])].sort(byStaffAndDate)).toEqual(
      [
        { staffId: ids.staffA, date: secondMonday, note: "Aの月曜は17時まで" },
        { staffId: ids.staffA, date: addDays(secondMonday, 3), note: "Aの木曜は通院" },
        { staffId: ids.staffB, date: addDays(secondMonday, 1), note: "Bの火曜は早上がり" },
        { staffId: ids.staffB, date: addDays(secondMonday, 5), note: "Bの土曜は休み希望" },
      ].sort(byStaffAndDate),
    );
  });
});
