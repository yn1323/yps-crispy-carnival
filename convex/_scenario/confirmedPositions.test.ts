import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import { MANAGER_SUBJECT, SCENARIO_NOW, scenarioDate, seedSession, seedStaff } from "../_test/scenarioBuilders";
import { createScenario } from "../_test/scenarioFixtures";
import { seedManagerShop } from "../_test/seed";
import { modules, schema } from "../_test/setup.test-helper";

// SCENARIO_NOW（2026-05-10）は日曜日。募集を翌週の日曜（05-17）から土曜（05-23）に置く。
const SUNDAY = scenarioDate(7);
const MONDAY = scenarioDate(8);
const SATURDAY = scenarioDate(13);

const bar = (positionId: Id<"positions">, startTime: string, endTime: string) => ({ positionId, startTime, endTime });

describe("確定した時点のポジションシナリオ", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(SCENARIO_NOW);
  });
  afterEach(() => vi.useRealTimers());

  it("募集を確定したあとでポジションの名前を変えて削除しても、確定済みのシフト表は確定した時点のポジションと必要人数のまま返し、再確定しても変わらず、未確定の募集だけが変更を反映する", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);

    // Arrange: ポジションを2つ持つ店舗（時間指定 09:00-22:00）に、スタッフを1人置く。
    const ids = await t.run(async (ctx) => {
      const { shopId } = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "positions-manager@example.com",
        shopName: "ポジションの店舗",
      });
      const insertPosition = (name: string, color: string, sortOrder: number) =>
        ctx.db.insert("positions", { shopId, name, color, sortOrder, isDefault: sortOrder === 0, isDeleted: false });
      const hallPositionId = await insertPosition("ホール", "#3b82f6", 0);
      const kitchenPositionId = await insertPosition("キッチン", "#c2410c", 1);
      const staffId = await seedStaff(ctx, { shopId, name: "スタッフ", email: "positions-staff@example.com" });
      return { shopId, hallPositionId, kitchenPositionId, staffId };
    });
    const requirements = {
      kind: "time" as const,
      bars: [bar(ids.hallPositionId, "09:00", "17:00"), bar(ids.kitchenPositionId, "11:00", "22:00")],
    };
    await asManager.saveDayTemplates([
      {
        name: "毎日",
        weekdays: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
        appliesToHolidays: false,
        requirements,
      },
    ]);
    const recruitmentId = await asManager.createRecruitment({
      periodStart: SUNDAY,
      periodEnd: SATURDAY,
      deadline: scenarioDate(3),
    });
    const kitchenShift = {
      staffId: ids.staffId,
      date: MONDAY,
      startTime: "11:00",
      endTime: "15:00",
      positionId: ids.kitchenPositionId,
    };
    await asManager.saveShiftAssignments({ recruitmentId, assignments: [kitchenShift] });

    // Act: シフトを確定し、そのあとでホールの名前と色を変え、キッチンを削除する。
    vi.setSystemTime(SCENARIO_NOW + 1_000);
    await asManager.confirmRecruitment(recruitmentId);
    vi.setSystemTime(SCENARIO_NOW + 2_000);
    await t.run(async (ctx) => {
      await ctx.db.patch(ids.hallPositionId, { name: "フロア", color: "#7c3aed" });
      await ctx.db.patch(ids.kitchenPositionId, { isDeleted: true });
    });

    // Assert: 確定済みのシフト表は、確定した時点の名前と色で、削除したポジションも含めて返す。
    const confirmedPositions = [
      { _id: ids.hallPositionId, name: "ホール", color: "#3b82f6", isDefault: true },
      { _id: ids.kitchenPositionId, name: "キッチン", color: "#c2410c", isDefault: false },
    ];
    const confirmedBoard = await asManager.getShiftBoardData(recruitmentId);
    expect(confirmedBoard?.positions).toEqual(confirmedPositions);
    expect(confirmedBoard?.shiftAssignments).toEqual([expect.objectContaining(kitchenShift)]);
    // 削除したポジションの必要人数も、確定済みのシフト表から消えない。
    const confirmedStaffing = await asManager.getShiftBoardStaffing(recruitmentId);
    expect(confirmedStaffing?.days.find((day) => day.date === MONDAY)?.requirements).toEqual(requirements);

    // Act: 確定済みのシフトで、削除したポジションの勤務の時間を直して保存し、確定し直す。
    const movedKitchenShift = { ...kitchenShift, endTime: "16:00" };
    await asManager.saveShiftAssignments({ recruitmentId, assignments: [movedKitchenShift] });
    vi.setSystemTime(SCENARIO_NOW + 3_000);
    await asManager.confirmRecruitment(recruitmentId);

    // Assert: 削除したポジションのまま保存でき、確定し直しても確定した時点のポジションは書き直さない。
    const reconfirmedBoard = await asManager.getShiftBoardData(recruitmentId);
    expect(reconfirmedBoard?.positions).toEqual(confirmedPositions);
    expect(reconfirmedBoard?.shiftAssignments).toEqual([expect.objectContaining(movedKitchenShift)]);

    // Act: 次の週の募集を作る。
    const nextRecruitmentId = await asManager.createRecruitment({
      periodStart: scenarioDate(14),
      periodEnd: scenarioDate(20),
      deadline: scenarioDate(4),
    });

    // Assert: 未確定の募集は、いまの設定のポジションを返す。
    const nextBoard = await asManager.getShiftBoardData(nextRecruitmentId);
    expect(nextBoard?.positions).toEqual([
      { _id: ids.hallPositionId, name: "フロア", color: "#7c3aed", isDefault: true },
    ]);

    // Act: 未確定の募集へ、削除したポジションの勤務を保存する（シフト表を開いたまま、別の画面で削除した場合に当たる）。
    await asManager.saveShiftAssignments({
      recruitmentId: nextRecruitmentId,
      assignments: [{ ...kitchenShift, date: scenarioDate(15) }],
    });

    // Assert: 勤務は削除したポジションのまま残り、そのポジションを削除済みの印付きで一覧へ足す。
    const savedNextBoard = await asManager.getShiftBoardData(nextRecruitmentId);
    expect(savedNextBoard?.positions).toEqual([
      { _id: ids.hallPositionId, name: "フロア", color: "#7c3aed", isDefault: true },
      { _id: ids.kitchenPositionId, name: "キッチン", color: "#c2410c", isDefault: false, isDeleted: true },
    ]);
    expect(savedNextBoard?.shiftAssignments).toEqual([
      expect.objectContaining({ ...kitchenShift, date: scenarioDate(15) }),
    ]);
  });

  it("確定した時点のポジションを持たない確定済みの募集は、管理者のシフト表でも、スタッフの確定シフトでも、いまの設定のポジションを返す", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);
    const staff = scenario.staff();

    // Arrange: 既定のポジションに勤務がある募集を確定し、確定した時点のポジションを外す（この項目より前に確定した募集にあたる）。
    const ids = await t.run(async (ctx) => {
      const { shopId } = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "legacy-manager@example.com",
        shopName: "以前に確定した店舗",
      });
      const hallPositionId = await ctx.db.insert("positions", {
        shopId,
        name: "ホール",
        color: "#3b82f6",
        sortOrder: 0,
        isDefault: true,
        isDeleted: false,
      });
      const staffId = await seedStaff(ctx, { shopId, name: "スタッフ", email: "legacy-staff@example.com" });
      return { shopId, hallPositionId, staffId };
    });
    const recruitmentId = await asManager.createRecruitment({
      periodStart: SUNDAY,
      periodEnd: SATURDAY,
      deadline: scenarioDate(3),
    });
    const hallShift = {
      staffId: ids.staffId,
      date: MONDAY,
      startTime: "10:00",
      endTime: "15:00",
      positionId: ids.hallPositionId,
    };
    await asManager.saveShiftAssignments({ recruitmentId, assignments: [hallShift] });
    await asManager.confirmRecruitment(recruitmentId);
    await t.run(async (ctx) => {
      await ctx.db.patch(recruitmentId, { confirmedPositions: undefined });
      await seedSession(ctx, {
        sessionToken: "legacy-confirmed-view-session",
        staffId: ids.staffId,
        shopId: ids.shopId,
        recruitmentId,
        accessKind: "view",
      });
    });

    // Act: 確定したあとで、既定のポジションの名前を変える。
    await t.run(async (ctx) => {
      await ctx.db.patch(ids.hallPositionId, { name: "フロア" });
    });

    // Assert: 管理者のシフト表も、スタッフの確定シフトも、変えたあとの名前で返す。
    const currentPositions = [{ _id: ids.hallPositionId, name: "フロア", color: "#3b82f6", isDefault: true }];
    const board = await asManager.getShiftBoardData(recruitmentId);
    expect(board?.positions).toEqual(currentPositions);
    const staffView = await staff.getShiftViewData({ sessionToken: "legacy-confirmed-view-session", recruitmentId });
    expect(staffView?.positions).toEqual(currentPositions);
    expect(staffView?.assignments).toEqual([expect.objectContaining(hallShift)]);
  });

  it("ポジションを削除しても勤務は残り、「くわしく」で保存して確定すると、管理者のシフト表は削除済みの印付きで、スタッフの確定シフトは元の名前でポジションを見せる", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);
    const staff = scenario.staff();

    // Arrange: ポジションを2つ持つ店舗に、スタッフを1人置き、キッチンの勤務を保存した募集を作る。
    const ids = await t.run(async (ctx) => {
      const { shopId } = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "deleted-position-manager@example.com",
        shopName: "削除したポジションの店舗",
      });
      const insertPosition = (name: string, color: string, sortOrder: number) =>
        ctx.db.insert("positions", { shopId, name, color, sortOrder, isDefault: sortOrder === 0, isDeleted: false });
      const hallPositionId = await insertPosition("ホール", "#3b82f6", 0);
      const kitchenPositionId = await insertPosition("キッチン", "#c2410c", 1);
      const staffId = await seedStaff(ctx, { shopId, name: "スタッフ", email: "deleted-position-staff@example.com" });
      return { shopId, hallPositionId, kitchenPositionId, staffId };
    });
    const recruitmentId = await asManager.createRecruitment({
      periodStart: SUNDAY,
      periodEnd: SATURDAY,
      deadline: scenarioDate(3),
    });
    const kitchenShift = {
      staffId: ids.staffId,
      date: MONDAY,
      startTime: "11:00",
      endTime: "15:00",
      positionId: ids.kitchenPositionId,
    };
    await asManager.saveShiftAssignments({ recruitmentId, assignments: [kitchenShift], isDetailMode: true });

    // Act: 確定する前に、ポジションの設定からキッチンを削除する。
    await asManager.savePositions([{ id: ids.hallPositionId, name: "ホール", color: "#3b82f6" }]);

    // Assert: 勤務はキッチンのまま残り、シフト表は削除済みの印付きでキッチンを並べ、「くわしく」で開く。
    const openBoard = await asManager.getShiftBoardData(recruitmentId);
    expect(openBoard?.shiftAssignments).toEqual([expect.objectContaining(kitchenShift)]);
    expect(openBoard?.positions).toEqual([
      { _id: ids.hallPositionId, name: "ホール", color: "#3b82f6", isDefault: true },
      { _id: ids.kitchenPositionId, name: "キッチン", color: "#c2410c", isDefault: false, isDeleted: true },
    ]);
    expect(openBoard?.shiftDetailMode).toBe(true);

    // Act: 直さずに「くわしく」のまま保存して確定する。
    await asManager.saveShiftAssignments({ recruitmentId, assignments: [kitchenShift], isDetailMode: true });
    vi.setSystemTime(SCENARIO_NOW + 1_000);
    await asManager.confirmRecruitment(recruitmentId);
    await t.run(async (ctx) =>
      seedSession(ctx, {
        sessionToken: "deleted-position-view-session",
        staffId: ids.staffId,
        shopId: ids.shopId,
        recruitmentId,
        accessKind: "view",
      }),
    );

    // Assert: 確定済みのシフト表は、写した一覧で削除済みの印を保つ。スタッフの確定シフトは印を付けずに元の名前で返し、ポジションを見せる。
    const confirmedBoard = await asManager.getShiftBoardData(recruitmentId);
    expect(confirmedBoard?.positions).toEqual(openBoard?.positions);
    const staffView = await staff.getShiftViewData({ sessionToken: "deleted-position-view-session", recruitmentId });
    expect(staffView?.positions).toEqual([
      { _id: ids.hallPositionId, name: "ホール", color: "#3b82f6", isDefault: true },
      { _id: ids.kitchenPositionId, name: "キッチン", color: "#c2410c", isDefault: false },
    ]);
    expect(staffView?.assignments).toEqual([expect.objectContaining(kitchenShift)]);
    expect(staffView?.showsShiftDetails).toBe(true);
  });

  it("削除したポジションを同じ名前で足し直すと、残っていた勤務、必要人数、スキルがそのポジションへ戻り、確定シフトにも二重に出ない", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);
    const staff = scenario.staff();

    // Arrange: キッチンに、必要人数、担当外のスキル、勤務が入っている店舗。
    const ids = await t.run(async (ctx) => {
      const { shopId } = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "restored-position-manager@example.com",
        shopName: "足し直すポジションの店舗",
      });
      const kitchenStaffId = await seedStaff(ctx, {
        shopId,
        name: "キッチンの人",
        email: "restored-kitchen@example.com",
      });
      const hallStaffId = await seedStaff(ctx, { shopId, name: "ホールの人", email: "restored-hall@example.com" });
      return { shopId, kitchenStaffId, hallStaffId };
    });
    const [hallPositionId, kitchenPositionId] = await asManager.savePositions([
      { name: "ホール", color: "#60a5fa" },
      { name: "キッチン", color: "#fb923c" },
    ]);
    const requirements = {
      kind: "time" as const,
      bars: [bar(hallPositionId, "09:00", "17:00"), bar(kitchenPositionId, "11:00", "22:00")],
    };
    await asManager.saveDayTemplates([
      {
        name: "毎日",
        weekdays: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
        appliesToHolidays: false,
        requirements,
      },
    ]);
    await asManager.saveStaffShiftProfiles([
      { staffId: ids.hallStaffId, positionSkills: [{ positionId: kitchenPositionId, level: "unavailable" }] },
    ]);
    const recruitmentId = await asManager.createRecruitment({
      periodStart: SUNDAY,
      periodEnd: SATURDAY,
      deadline: scenarioDate(3),
    });
    const shifts = [
      {
        staffId: ids.kitchenStaffId,
        date: MONDAY,
        startTime: "11:00",
        endTime: "15:00",
        positionId: kitchenPositionId,
      },
      { staffId: ids.hallStaffId, date: MONDAY, startTime: "09:00", endTime: "17:00", positionId: hallPositionId },
    ];
    await asManager.saveShiftAssignments({ recruitmentId, assignments: shifts, isDetailMode: true });
    const byStaff = (left: { staffId: Id<"staffs"> }, right: { staffId: Id<"staffs"> }) =>
      left.staffId.localeCompare(right.staffId);
    const readSetup = async () => {
      const setup = await asManager.getShiftSetup();
      if (!setup) throw new Error("shift setup is missing");
      return {
        positions: setup.positions.map(({ _id, name }) => ({ _id, name })),
        requirements: setup.dayTemplates.map((template) => template.requirements),
        skills: setup.staffs
          .map((entry) => ({ staffId: entry._id, positionSkills: entry.positionSkills }))
          .sort(byStaff),
      };
    };

    // Act: ポジションの設定からキッチンを削除する。
    await asManager.savePositions([{ id: hallPositionId, name: "ホール", color: "#60a5fa" }]);

    // Assert: 必要人数設定からはキッチンの必要人数とスキルが消え、シフト表のキッチンの勤務は削除済みの印付きで残る。
    await expect(readSetup()).resolves.toEqual({
      positions: [{ _id: hallPositionId, name: "ホール" }],
      requirements: [{ kind: "time", bars: [bar(hallPositionId, "09:00", "17:00")] }],
      skills: [
        { staffId: ids.kitchenStaffId, positionSkills: [] },
        { staffId: ids.hallStaffId, positionSkills: [] },
      ].sort(byStaff),
    });
    const boardWhileDeleted = await asManager.getShiftBoardData(recruitmentId);
    expect(boardWhileDeleted?.positions.map(({ _id, name, isDeleted }) => ({ _id, name, isDeleted }))).toEqual([
      { _id: hallPositionId, name: "ホール", isDeleted: undefined },
      { _id: kitchenPositionId, name: "キッチン", isDeleted: true },
    ]);
    expect(
      boardWhileDeleted?.shiftAssignments
        .map(({ staffId, date, startTime, endTime, positionId }) => ({ staffId, date, startTime, endTime, positionId }))
        .sort(byStaff),
    ).toEqual([...shifts].sort(byStaff));

    // Act: 同じ名前の「キッチン」を足し直す。
    const restoredIds = await asManager.savePositions([
      { id: hallPositionId, name: "ホール", color: "#60a5fa" },
      { name: "キッチン", color: "#fb923c" },
    ]);

    // Assert: 新しいポジションは増えず、以前のキッチンが戻る。必要人数とスキルも、削除する前の内容へ戻る。
    expect(restoredIds).toEqual([hallPositionId, kitchenPositionId]);
    await expect(readSetup()).resolves.toEqual({
      positions: [
        { _id: hallPositionId, name: "ホール" },
        { _id: kitchenPositionId, name: "キッチン" },
      ],
      requirements: [requirements],
      skills: [
        { staffId: ids.kitchenStaffId, positionSkills: [] },
        { staffId: ids.hallStaffId, positionSkills: [{ positionId: kitchenPositionId, level: "unavailable" }] },
      ].sort(byStaff),
    });
    const boardAfterRestore = await asManager.getShiftBoardData(recruitmentId);
    expect(boardAfterRestore?.positions.map(({ _id, name, isDeleted }) => ({ _id, name, isDeleted }))).toEqual([
      { _id: hallPositionId, name: "ホール", isDeleted: undefined },
      { _id: kitchenPositionId, name: "キッチン", isDeleted: undefined },
    ]);
    expect(
      boardAfterRestore?.shiftAssignments
        .map(({ staffId, date, startTime, endTime, positionId }) => ({ staffId, date, startTime, endTime, positionId }))
        .sort(byStaff),
    ).toEqual([...shifts].sort(byStaff));

    // Act: そのまま確定し、スタッフが確定シフトを開く。
    vi.setSystemTime(SCENARIO_NOW + 1_000);
    await asManager.confirmRecruitment(recruitmentId);
    await t.run(async (ctx) =>
      seedSession(ctx, {
        sessionToken: "restored-position-view-session",
        staffId: ids.kitchenStaffId,
        shopId: ids.shopId,
        recruitmentId,
        accessKind: "view",
      }),
    );

    // Assert: スタッフの確定シフトにも、キッチンは1つだけ出て、勤務は抜けも重なりもなく2件のままである。
    const staffView = await staff.getShiftViewData({ sessionToken: "restored-position-view-session", recruitmentId });
    expect(staffView?.positions.map(({ _id, name }) => ({ _id, name }))).toEqual([
      { _id: hallPositionId, name: "ホール" },
      { _id: kitchenPositionId, name: "キッチン" },
    ]);
    expect(
      staffView?.assignments
        .map(({ staffId, date, startTime, endTime, positionId }) => ({ staffId, date, startTime, endTime, positionId }))
        .sort(byStaff),
    ).toEqual([...shifts].sort(byStaff));
  });
});
