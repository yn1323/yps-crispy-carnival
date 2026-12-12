import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { resetResendEmailQueueForTest } from "../_lib/resend";
import {
  deliverPendingNotifications,
  runDueScheduledFunctions,
  stubNotificationProviders,
} from "../_test/notificationScenario.test-helper";
import { MANAGER_SUBJECT, SCENARIO_NOW, scenarioDate, seedSession, seedStaff } from "../_test/scenarioBuilders";
import { createScenario } from "../_test/scenarioFixtures";
import { seedManagerShop } from "../_test/seed";
import { modules, schema } from "../_test/setup.test-helper";

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().split("T")[0];
}

describe("シフト表作成・確定シナリオ", () => {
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
  });

  it("提出状況の混在から下書き保存、下書き後再提出、確定、スタッフ閲覧まで整合する", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);
    const staff = scenario.staff();

    // Arrange: 下書き保存前後で提出タイミングが異なるスタッフを用意する。
    const ids = await t.run(async (ctx) => {
      const { shopId } = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "board-manager@example.com",
        shopName: "シフト表店舗",
      });
      const beforeDraftStaffId = await seedStaff(ctx, {
        shopId,
        name: "保存前提出スタッフ",
        email: "before-draft@example.com",
      });
      const afterDraftStaffId = await seedStaff(ctx, {
        shopId,
        name: "保存後提出スタッフ",
        email: "after-draft@example.com",
      });
      return { shopId, beforeDraftStaffId, afterDraftStaffId };
    });
    const recruitmentInput = {
      periodStart: scenarioDate(7),
      periodEnd: scenarioDate(9),
      deadline: scenarioDate(3),
    };
    const recruitmentId = await asManager.createRecruitment(recruitmentInput);
    await t.run(async (ctx) => {
      await seedSession(ctx, {
        sessionToken: "scenario-before-draft-session",
        staffId: ids.beforeDraftStaffId,
        shopId: ids.shopId,
        recruitmentId,
      });
      await seedSession(ctx, {
        sessionToken: "scenario-after-draft-session",
        staffId: ids.afterDraftStaffId,
        shopId: ids.shopId,
        recruitmentId,
      });
    });

    // Act: 保存前スタッフが希望を提出する。
    vi.setSystemTime(SCENARIO_NOW + 1_000);
    await staff.submitShiftRequests({
      sessionToken: "scenario-before-draft-session",
      recruitmentId,
      acceptedLegal: true,
      submission: {
        kind: "time",
        requests: [{ date: recruitmentInput.periodStart, startTime: "10:00", endTime: "18:00" }],
      },
    });

    // Act: シフト担当者が提出済み希望を元に下書き保存する。
    vi.setSystemTime(SCENARIO_NOW + 2_000);
    await asManager.saveShiftAssignments({
      recruitmentId,
      assignments: [
        { staffId: ids.beforeDraftStaffId, date: recruitmentInput.periodStart, startTime: "11:00", endTime: "14:00" },
        { staffId: ids.beforeDraftStaffId, date: recruitmentInput.periodStart, startTime: "14:00", endTime: "17:00" },
      ],
    });

    // Act: 下書き後に別スタッフが提出し、保存前スタッフも再提出する。
    vi.setSystemTime(SCENARIO_NOW + 3_000);
    await staff.submitShiftRequests({
      sessionToken: "scenario-after-draft-session",
      recruitmentId,
      acceptedLegal: true,
      submission: {
        kind: "time",
        requests: [{ date: recruitmentInput.periodStart, startTime: "12:00", endTime: "20:00" }],
      },
    });
    await staff.submitShiftRequests({
      sessionToken: "scenario-before-draft-session",
      recruitmentId,
      submission: {
        kind: "time",
        requests: [{ date: recruitmentInput.periodStart, startTime: "13:00", endTime: "21:00" }],
      },
    });

    // Assert: 下書き時点の提出済み判定と最新希望がシフト表に反映される。
    const draftBoard = await asManager.getShiftBoardData(recruitmentId);
    const staffById = new Map(draftBoard?.staffs.map((staff) => [staff._id, staff]));
    expect(staffById.get(ids.beforeDraftStaffId)).toMatchObject({ isSubmitted: true, wasSubmittedAtDraft: true });
    expect(staffById.get(ids.afterDraftStaffId)).toMatchObject({ isSubmitted: true, wasSubmittedAtDraft: false });
    const byStaffId = (left: { staffId: string }, right: { staffId: string }) =>
      left.staffId.localeCompare(right.staffId);
    expect([...(draftBoard?.requestedSlots ?? [])].sort(byStaffId)).toEqual(
      [
        { staffId: ids.beforeDraftStaffId, date: recruitmentInput.periodStart, startTime: "13:00", endTime: "21:00" },
        { staffId: ids.afterDraftStaffId, date: recruitmentInput.periodStart, startTime: "12:00", endTime: "20:00" },
      ].sort(byStaffId),
    );
    expect(draftBoard?.shiftAssignments).toHaveLength(1);
    expect(draftBoard?.shiftAssignments[0]).toMatchObject({
      staffId: ids.beforeDraftStaffId,
      date: recruitmentInput.periodStart,
      startTime: "11:00",
      endTime: "17:00",
    });
    // ポジションを付けずに保存した勤務は、保存のときに作られた「シフト」に入る。シフト表へ返す一覧には「シフト」を出さない。
    expect(draftBoard?.positions).toEqual([]);
    const draftPositionId = draftBoard?.shiftAssignments[0].positionId;
    if (!draftPositionId) throw new Error("draft assignment is missing");
    const draftPosition = await t.run(async (ctx) => await ctx.db.get(draftPositionId));
    expect(draftPosition).toMatchObject({ shopId: ids.shopId, name: "シフト", isDefault: true, isDeleted: false });

    // Act: シフト担当者がシフトを確定する。
    vi.setSystemTime(SCENARIO_NOW + 4_000);
    await asManager.confirmRecruitment(recruitmentId);

    // Assert: 確定状態、スタッフ閲覧、確定通知データが下書き保存内容を参照する。
    const confirmedBoard = await asManager.getShiftBoardData(recruitmentId);
    expect(confirmedBoard?.recruitment.status).toBe("confirmed");
    expect(confirmedBoard?.recruitment.confirmedAt).toBe(SCENARIO_NOW + 4_000);
    await t.run(async (ctx) => {
      await seedSession(ctx, {
        sessionToken: "scenario-before-draft-view-session",
        staffId: ids.beforeDraftStaffId,
        shopId: ids.shopId,
        recruitmentId,
        accessKind: "view",
      });
    });

    const staffView = await staff.getShiftViewData({
      sessionToken: "scenario-before-draft-view-session",
      recruitmentId,
    });
    expect(staffView?.assignments).toEqual([
      {
        staffId: ids.beforeDraftStaffId,
        date: recruitmentInput.periodStart,
        startTime: "11:00",
        endTime: "17:00",
        positionId: confirmedBoard?.shiftAssignments[0].positionId,
      },
    ]);

    const confirmationData = await t.query(internal.notification.queries.getConfirmationEmailData, { recruitmentId });
    // 確定の通知に載る勤務は、下書き保存した保存前スタッフの1件だけで、保存後スタッフには勤務のある日がない。
    expect(
      confirmationData?.staffEntries
        .map(({ staffId, shifts }) => ({ staffId, workedShifts: shifts.filter((shift) => shift.timeLabel !== null) }))
        .sort(byStaffId),
    ).toEqual(
      [
        { staffId: ids.beforeDraftStaffId, workedShifts: [{ date: "5/17(日)", timeLabel: "11:00-17:00" }] },
        { staffId: ids.afterDraftStaffId, workedShifts: [] },
      ].sort(byStaffId),
    );
  });

  it("日付選択・パターン選択は下書き保存後の再提出で既存割当を勝手に上書きしない", async () => {
    const t = convexTest(schema, modules);

    const cases = [
      {
        kind: "dateOnly" as const,
        managerSubject: `${MANAGER_SUBJECT}_draft_date_only`,
        shopName: "日付選択下書き店舗",
        submissionPattern: { kind: "dateOnly" as const },
      },
      {
        kind: "shiftType" as const,
        managerSubject: `${MANAGER_SUBJECT}_draft_shift_type`,
        shopName: "勤務パターン下書き店舗",
        submissionPattern: {
          kind: "shiftType" as const,
          options: [
            { id: "early", name: "早番", startTime: "09:00", endTime: "15:00", sortOrder: 0 },
            { id: "late", name: "遅番", startTime: "15:00", endTime: "22:00", sortOrder: 1 },
          ],
        },
      },
    ];

    for (const testCase of cases) {
      const scenario = createScenario(t);
      const asManager = scenario.manager(testCase.managerSubject);
      const staff = scenario.staff();
      const { shopId, staffId } = await t.run(async (ctx) => {
        const seeded = await seedManagerShop(ctx, {
          subject: testCase.managerSubject,
          email: `${testCase.kind}-draft-manager@example.com`,
          shopName: testCase.shopName,
        });
        const staffId = await seedStaff(ctx, {
          shopId: seeded.shopId,
          name: `${testCase.shopName}スタッフ`,
          email: `${testCase.kind}-draft-staff@example.com`,
        });
        return { shopId: seeded.shopId, staffId };
      });

      await asManager.updateShopSettings({
        shopName: testCase.shopName,
        regularClosedDays: [],
        submissionPattern: testCase.submissionPattern,
      });
      const recruitmentInput = {
        periodStart: scenarioDate(7),
        periodEnd: scenarioDate(13),
        deadline: scenarioDate(3),
      };
      const recruitmentId = await asManager.createRecruitment(recruitmentInput);
      await t.run(async (ctx) => {
        await seedSession(ctx, {
          sessionToken: `${testCase.kind}-draft-session`,
          staffId,
          shopId,
          recruitmentId,
        });
      });

      vi.setSystemTime(SCENARIO_NOW + 1_000);
      await staff.submitShiftRequests({
        sessionToken: `${testCase.kind}-draft-session`,
        recruitmentId,
        acceptedLegal: true,
        submission:
          testCase.kind === "dateOnly"
            ? { kind: "dateOnly", workingDates: [recruitmentInput.periodStart] }
            : {
                kind: "shiftType",
                selections: [{ date: recruitmentInput.periodStart, optionId: "early" }],
              },
      });

      vi.setSystemTime(SCENARIO_NOW + 2_000);
      await asManager.saveShiftAssignments({
        recruitmentId,
        assignments: [
          {
            staffId,
            date: recruitmentInput.periodStart,
            startTime: "09:00",
            endTime: testCase.kind === "dateOnly" ? "22:00" : "15:00",
            ...(testCase.kind === "shiftType" ? { optionId: "early" } : {}),
          },
        ],
      });

      vi.setSystemTime(SCENARIO_NOW + 3_000);
      await staff.submitShiftRequests({
        sessionToken: `${testCase.kind}-draft-session`,
        recruitmentId,
        submission:
          testCase.kind === "dateOnly"
            ? { kind: "dateOnly", workingDates: [addDays(recruitmentInput.periodStart, 2)] }
            : {
                kind: "shiftType",
                selections: [{ date: recruitmentInput.periodStart, optionId: "late" }],
              },
      });

      const board = await asManager.getShiftBoardData(recruitmentId);
      expect(board?.shiftAssignments).toEqual([
        expect.objectContaining({
          staffId,
          date: recruitmentInput.periodStart,
          startTime: "09:00",
          endTime: testCase.kind === "dateOnly" ? "22:00" : "15:00",
          ...(testCase.kind === "shiftType" ? { optionId: "early" } : {}),
        }),
      ]);

      if (testCase.kind === "dateOnly") {
        expect(board?.requestedDates).toEqual([{ staffId, date: addDays(recruitmentInput.periodStart, 2) }]);
        expect(board?.requestedSlots).toEqual([]);
      } else {
        expect(board?.requestedDates).toEqual([]);
        expect(board?.requestedSlots).toEqual([
          {
            staffId,
            date: recruitmentInput.periodStart,
            startTime: "15:00",
            endTime: "22:00",
            optionId: "late",
          },
        ]);
      }
    }
  });

  it("時間指定・日付選択・パターン選択のシフト表を下書き保存し、確定通知と閲覧ページまで通る", async () => {
    const t = convexTest(schema, modules);

    const cases = [
      {
        kind: "time",
        managerSubject: `${MANAGER_SUBJECT}_board_time`,
        shopName: "時間指定シフト表店舗",
        submissionPattern: { kind: "time" as const, startTime: "09:00", endTime: "22:00" },
        assignment: { startTime: "10:00", endTime: "18:00" },
        expected: { startTime: "10:00", endTime: "18:00", optionId: undefined },
        notificationLabel: "10:00-18:00",
      },
      {
        kind: "dateOnly",
        managerSubject: `${MANAGER_SUBJECT}_board_date_only`,
        shopName: "日付選択シフト表店舗",
        submissionPattern: { kind: "dateOnly" as const },
        assignment: { startTime: "09:00", endTime: "22:00" },
        expected: { startTime: "09:00", endTime: "22:00", optionId: undefined },
        notificationLabel: "出勤",
      },
      {
        kind: "shiftType",
        managerSubject: `${MANAGER_SUBJECT}_board_shift_type`,
        shopName: "勤務パターンシフト表店舗",
        submissionPattern: {
          kind: "shiftType" as const,
          options: [
            { id: "morning", name: "早番", startTime: "09:00", endTime: "15:00", sortOrder: 0 },
            { id: "late", name: "遅番", startTime: "15:00", endTime: "22:00", sortOrder: 1 },
          ],
        },
        assignment: { startTime: "15:00", endTime: "22:00", optionId: "late" },
        expected: { startTime: "15:00", endTime: "22:00", optionId: "late" },
        notificationLabel: "遅番（15:00-22:00）",
      },
    ];

    for (const testCase of cases) {
      const scenario = createScenario(t);
      const asManager = scenario.manager(testCase.managerSubject);
      const staff = scenario.staff();
      const { shopId, staffId } = await t.run(async (ctx) => {
        const seeded = await seedManagerShop(ctx, {
          subject: testCase.managerSubject,
          email: `${testCase.kind}-board-manager@example.com`,
          shopName: testCase.shopName,
        });
        const staffId = await seedStaff(ctx, {
          shopId: seeded.shopId,
          name: `${testCase.shopName}スタッフ`,
          email: `${testCase.kind}-board-staff@example.com`,
        });
        return { shopId: seeded.shopId, staffId };
      });

      await asManager.updateShopSettings({
        shopName: testCase.shopName,
        regularClosedDays: [],
        submissionPattern: testCase.submissionPattern,
      });
      const recruitmentInput = {
        periodStart: scenarioDate(7),
        periodEnd: scenarioDate(13),
        deadline: scenarioDate(3),
      };
      const recruitmentId = await asManager.createRecruitment(recruitmentInput);

      await asManager.saveShiftAssignments({
        recruitmentId,
        assignments: [
          {
            staffId,
            date: recruitmentInput.periodStart,
            ...testCase.assignment,
          },
        ],
      });

      const savedBoard = await asManager.getShiftBoardData(recruitmentId);
      expect(savedBoard?.shopId).toBe(shopId);
      expect(savedBoard?.shiftAssignments).toEqual([
        expect.objectContaining({
          staffId,
          date: recruitmentInput.periodStart,
          startTime: testCase.expected.startTime,
          endTime: testCase.expected.endTime,
          ...(testCase.expected.optionId ? { optionId: testCase.expected.optionId } : {}),
        }),
      ]);
      expect(savedBoard?.recruitment.draftSavedAt).toBeTypeOf("number");

      await asManager.confirmRecruitment(recruitmentId);

      const confirmedBoard = await asManager.getShiftBoardData(recruitmentId);
      expect(confirmedBoard?.recruitment.status).toBe("confirmed");
      expect(confirmedBoard?.recruitment.confirmedAt).toBeTypeOf("number");
      expect(confirmedBoard?.shiftAssignments).toEqual(savedBoard?.shiftAssignments);

      await t.run(async (ctx) => {
        await seedSession(ctx, {
          sessionToken: `${testCase.kind}-board-view-session`,
          staffId,
          shopId,
          recruitmentId,
          accessKind: "view",
        });
      });
      const staffView = await staff.getShiftViewData({
        sessionToken: `${testCase.kind}-board-view-session`,
        recruitmentId,
      });
      expect(staffView?.submissionPattern).toEqual(testCase.submissionPattern);
      expect(staffView?.assignments).toEqual([
        expect.objectContaining({
          staffId,
          date: recruitmentInput.periodStart,
          startTime: testCase.expected.startTime,
          endTime: testCase.expected.endTime,
          ...(testCase.expected.optionId ? { optionId: testCase.expected.optionId } : {}),
        }),
      ]);

      const confirmationData = await t.query(internal.notification.queries.getConfirmationEmailData, { recruitmentId });
      // 同じconvexTestに3店舗を作るため、この募集の通知データだけを見る。スタッフは1名で、勤務のある日も1日だけである。
      expect(
        confirmationData?.staffEntries.map(({ staffId, shifts }) => ({
          staffId,
          workedShifts: shifts.filter((shift) => shift.timeLabel !== null),
        })),
      ).toEqual([{ staffId, workedShifts: [{ date: "5/17(日)", timeLabel: testCase.notificationLabel }] }]);
    }
  });

  it("確定後に時間、休憩だけ、ポジションだけを変えると、時間が変わった人だけに通知し、ほかの人の確定シフトにも変更が出る", async () => {
    const providers = stubNotificationProviders();
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);
    const staff = scenario.staff();

    // Arrange: 3名の勤務を「くわしく」で入れて確定し、確定の通知を届ける。
    const ids = await t.run(async (ctx) => {
      const { shopId } = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "revision-manager@example.com",
        shopName: "確定後変更店舗",
      });
      const staffA = await seedStaff(ctx, { shopId, name: "スタッフA", email: "revision-a@example.com" });
      const staffB = await seedStaff(ctx, { shopId, name: "スタッフB", email: "revision-b@example.com" });
      const staffC = await seedStaff(ctx, { shopId, name: "スタッフC", email: "revision-c@example.com" });
      return { shopId, staffA, staffB, staffC };
    });
    const [hallId, kitchenId] = await asManager.savePositions([
      { name: "ホール", color: "#60a5fa" },
      { name: "キッチン", color: "#fb923c" },
    ]);
    const day1 = scenarioDate(7);
    const day2 = scenarioDate(8);
    const recruitmentId = await asManager.createRecruitment({
      periodStart: day1,
      periodEnd: scenarioDate(9),
      deadline: scenarioDate(3),
    });
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);
    const confirmedAssignments = [
      { staffId: ids.staffA, date: day1, startTime: "10:00", endTime: "18:00", positionId: hallId },
      {
        staffId: ids.staffB,
        date: day1,
        startTime: "11:00",
        endTime: "19:00",
        positionId: hallId,
        breaks: [{ startTime: "14:00", endTime: "15:00" }],
      },
      { staffId: ids.staffC, date: day2, startTime: "09:00", endTime: "13:00", positionId: hallId },
      { staffId: ids.staffC, date: day2, startTime: "13:00", endTime: "17:00", positionId: kitchenId },
    ];
    await asManager.saveShiftAssignments({ recruitmentId, isDetailMode: true, assignments: confirmedAssignments });
    vi.setSystemTime(Date.now() + 60_000);
    await asManager.confirmRecruitment(recruitmentId);
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);
    const viewLinks = await t.run(async (ctx) =>
      (await ctx.db.query("magicLinks").collect()).filter(
        (link) => link.recruitmentId === recruitmentId && link.accessKind === "view",
      ),
    );
    const openView = async (staffId: Id<"staffs">) => {
      const token = viewLinks.find((link) => link.staffId === staffId)?.token;
      if (!token) throw new Error("view link is missing");
      const verified = await staff.verifyMagicLink(token, "view");
      if (verified.status !== "ok") throw new Error("view link was not accepted");
      return verified.sessionToken;
    };
    const sessionOfB = await openView(ids.staffB);
    const sessionOfC = await openView(ids.staffC);
    const outboxAfterConfirm = await t.run(async (ctx) => await ctx.db.query("notificationOutbox").collect());
    providers.emails.length = 0;

    // Act: Aは開始時刻、Bは休憩だけ、Cは合計の時間を変えずにポジションの区切りだけを変えて下書き保存する。
    vi.setSystemTime(Date.now() + 60_000);
    const revisedAssignments = [
      { staffId: ids.staffA, date: day1, startTime: "11:00", endTime: "18:00", positionId: hallId },
      {
        staffId: ids.staffB,
        date: day1,
        startTime: "11:00",
        endTime: "19:00",
        positionId: hallId,
        breaks: [{ startTime: "15:00", endTime: "16:00" }],
      },
      { staffId: ids.staffC, date: day2, startTime: "09:00", endTime: "12:00", positionId: hallId },
      { staffId: ids.staffC, date: day2, startTime: "12:00", endTime: "17:00", positionId: kitchenId },
    ];
    await asManager.saveShiftAssignments({ recruitmentId, isDetailMode: true, assignments: revisedAssignments });

    // Assert: シフト表が比べる「前回通知した勤務」は、下書き保存では変わらず、確定したときの3名の勤務のままである。
    const byStaffAndStart = (
      left: { staffId: Id<"staffs">; startTime: string },
      right: { staffId: Id<"staffs">; startTime: string },
    ) => `${left.staffId}:${left.startTime}`.localeCompare(`${right.staffId}:${right.startTime}`);
    const baseline = await asManager.getShiftConfirmationBaseline(recruitmentId);
    expect(
      baseline?.staffs
        .flatMap((entry) => {
          expect(entry.isComparable).toBe(true);
          return entry.assignments.map((assignment) => ({ staffId: entry.staffId, ...assignment }));
        })
        .sort(byStaffAndStart),
    ).toEqual([...confirmedAssignments].sort(byStaffAndStart));

    // Act: 「変更を通知」を押し、予約された通知を配送する。
    vi.setSystemTime(Date.now() + 60_000);
    await expect(asManager.notifyShiftChanges(recruitmentId)).resolves.toEqual({
      status: "scheduled",
      notifiedStaffCount: 1,
    });
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);

    // Assert: 通知は時間が変わったAの1件だけで、休憩だけのBとポジションだけのCには作られない。
    const earlierOutboxIds = new Set(outboxAfterConfirm.map((job) => job._id));
    const outboxAfterNotify = await t.run(async (ctx) => await ctx.db.query("notificationOutbox").collect());
    expect(
      outboxAfterNotify
        .filter((job) => !earlierOutboxIds.has(job._id))
        .map((job) => ({ staffId: job.staffId, to: job.payload.kind === "email" ? job.payload.to : null })),
    ).toEqual([{ staffId: ids.staffA, to: "revision-a@example.com" }]);
    expect(providers.emails.map((email) => email.to)).toEqual(["revision-a@example.com"]);

    // Assert: 通知していないBとCが開いたままの確定シフトにも、変えたあとの休憩とポジションが出る。
    const viewOfB = await staff.getShiftViewData({ sessionToken: sessionOfB, recruitmentId });
    const viewOfC = await staff.getShiftViewData({ sessionToken: sessionOfC, recruitmentId });
    expect(viewOfB?.assignments.filter((assignment) => assignment.staffId === ids.staffB)).toEqual([
      revisedAssignments[1],
    ]);
    expect(
      viewOfC?.assignments
        .filter((assignment) => assignment.staffId === ids.staffC)
        .sort((left, right) => left.startTime.localeCompare(right.startTime)),
    ).toEqual([revisedAssignments[2], revisedAssignments[3]]);

    // Act: さらに下書きを変えて保存したあと、表示を「シンプル」へ切り替えようとする。
    vi.setSystemTime(Date.now() + 60_000);
    const draftAfterNotify = [
      { ...revisedAssignments[0], endTime: "20:00" },
      revisedAssignments[1],
      revisedAssignments[2],
      revisedAssignments[3],
    ];
    await asManager.saveShiftAssignments({ recruitmentId, isDetailMode: true, assignments: draftAfterNotify });
    await expect(asManager.switchShiftDetailMode({ recruitmentId, isDetailMode: false })).rejects.toThrowError(
      "確定済みのシフトでは、表示を切り替えられません",
    );

    // Assert: 確定済みのシフトでは切り替えを受け付けず、下書きの勤務、確定の状態、「くわしく」の表示がそのまま残る。
    const boardAfterRejectedSwitch = await asManager.getShiftBoardData(recruitmentId);
    expect(boardAfterRejectedSwitch?.recruitment.status).toBe("confirmed");
    expect(boardAfterRejectedSwitch?.shiftDetailMode).toBe(true);
    expect(
      boardAfterRejectedSwitch?.shiftAssignments
        .map(({ staffId, date, startTime, endTime, positionId, breaks }) => ({
          staffId,
          date,
          startTime,
          endTime,
          positionId,
          ...(breaks ? { breaks } : {}),
        }))
        .sort(byStaffAndStart),
    ).toEqual([...draftAfterNotify].sort(byStaffAndStart));
  });
});
