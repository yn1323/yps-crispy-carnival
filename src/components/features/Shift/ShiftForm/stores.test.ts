import type { ExtractAtomValue } from "jotai";
import { createStore } from "jotai/vanilla";
import { describe, expect, it } from "vitest";
import { DEFAULT_POSITION, DELETED_POSITION_COLOR } from "@/src/domains/shift/constants";
import { timeToMinutes } from "@/src/domains/shift/time";
import type { PositionSegment, PositionType, ShiftData, StaffType } from "@/src/domains/shift/types";
import { DEFAULT_TIME_PATTERN } from "@/src/domains/shop/submissionPattern";
import {
  applyShiftDraftsAtom,
  applyStaffSortModeAtom,
  assignDateOnlyAtom,
  assignShiftRangeAtom,
  assignShiftTypeAtom,
  breakEditorTargetAtom,
  breakToolActiveAtom,
  canEditDayStaffingAtom,
  changeDateOnlyPositionAtom,
  changeShiftTypePositionAtom,
  clearShiftDraftPositionsAtom,
  dailySortedStaffsAtom,
  dayStaffingViewByDateAtom,
  deleteShiftRangeAtom,
  detailModeAtom,
  isBreakToolActiveAtom,
  isPositionSelectableAtom,
  isToolPaletteActiveAtom,
  lockDailyStaffOrderAtom,
  newcomerOnlyPeriodsAtom,
  nextWorkPositionAtom,
  paintsPositionColorAtom,
  rememberWorkPositionAtom,
  removeDateOnlyAssignmentAtom,
  removeShiftTypeAssignmentAtom,
  replaceShiftDraftsAtom,
  restoreRememberedWorkPositionAtom,
  type ShiftFormStaffing,
  selectDateWithDailyStaffOrderAtom,
  selectedDateAtom,
  selectedDayFulfillmentViewAtom,
  selectedPositionAtom,
  selectedPositionIdAtom,
  setShiftBreaksAtom,
  shiftConfigAtom,
  shiftsAtom,
  staffWarningCountByDateAtom,
  staffWorkTotalsAtom,
  updateShiftDraftsAtom,
  upsertShiftDraftAtom,
  usesPositionColorsAtom,
  validationWarningsAtom,
  warningCountByDateAtom,
} from "./stores";

const staff: StaffType = { id: "staff-1", name: "山田", isSubmitted: true };
const position: PositionType = { id: "position-1", name: "ホール", color: "#0d9488", isDefault: true };
const date = "2026-07-14";

function createShiftStore() {
  const store = createStore();
  store.set(shiftConfigAtom, {
    shopId: "shop-1",
    staffs: [staff],
    positions: [position],
    dates: [date],
    timeRange: { start: 9, end: 18, unit: 30 },
    holidays: [],
    isReadOnly: false,
    submissionPattern: DEFAULT_TIME_PATTERN,
    displayMode: "request",
  });
  return store;
}

describe("ShiftForm draft intents", () => {
  it("日付選択の割当を追加・解除する", () => {
    const store = createShiftStore();

    store.set(assignDateOnlyAtom, { staff, date });
    expect(store.get(shiftsAtom)).toMatchObject([
      {
        staffId: staff.id,
        date,
        positions: [{ positionId: position.id, start: "09:00", end: "18:00" }],
      },
    ]);

    store.set(removeDateOnlyAssignmentAtom, { staffId: staff.id, date });
    expect(store.get(shiftsAtom)[0]?.positions).toEqual([]);
  });

  it("勤務パターンの割当を追加・解除する", () => {
    const store = createShiftStore();
    const option = { id: "early", name: "早番", startTime: "09:00", endTime: "13:00" };

    store.set(assignShiftTypeAtom, { staff, date, option });
    expect(store.get(shiftsAtom)[0]?.positions).toMatchObject([
      { positionId: position.id, shiftTypeOptionId: option.id, start: option.startTime, end: option.endTime },
    ]);

    store.set(removeShiftTypeAssignmentAtom, { staffId: staff.id, date, optionId: option.id });
    expect(store.get(shiftsAtom)[0]?.positions).toEqual([]);
  });

  it("新規割当には先頭ではなく実デフォルトポジションを使う", () => {
    const store = createShiftStore();
    const defaultPosition: PositionType = {
      id: "position-default",
      name: "標準シフト",
      color: "#3b82f6",
      isDefault: true,
    };
    store.set(shiftConfigAtom, {
      ...store.get(shiftConfigAtom),
      positions: [{ id: "position-other", name: "キッチン", color: "#f97316", isDefault: false }, defaultPosition],
    });

    store.set(assignDateOnlyAtom, { staff, date });

    expect(store.get(shiftsAtom)[0]?.positions[0]).toMatchObject({
      positionId: defaultPosition.id,
      positionName: defaultPosition.name,
      color: defaultPosition.color,
    });
  });

  it("読み取り専用または定休日では割当を変更しない", () => {
    const store = createShiftStore();
    const currentConfig = store.get(shiftConfigAtom);
    store.set(shiftConfigAtom, { ...currentConfig, holidays: [date] });

    store.set(assignDateOnlyAtom, { staff, date });
    expect(store.get(shiftsAtom)).toEqual([]);

    store.set(shiftConfigAtom, { ...currentConfig, isReadOnly: true });
    store.set(assignShiftTypeAtom, {
      staff,
      date,
      option: { id: "early", name: "早番", startTime: "09:00", endTime: "13:00" },
    });
    expect(store.get(shiftsAtom)).toEqual([]);
  });

  it("更新・範囲の削除・クリアをintent経由で反映する", () => {
    const store = createShiftStore();
    const shift: ShiftData = {
      id: "shift-1",
      staffId: staff.id,
      staffName: staff.name,
      date,
      requestedTime: null,
      positions: [
        {
          id: "segment-1",
          positionId: position.id,
          positionName: position.name,
          color: position.color,
          start: "09:00",
          end: "12:00",
        },
        {
          id: "segment-2",
          positionId: position.id,
          positionName: position.name,
          color: position.color,
          start: "12:00",
          end: "15:00",
        },
      ],
    };

    store.set(upsertShiftDraftAtom, shift);
    const afterDelete = store.set(deleteShiftRangeAtom, {
      shiftId: shift.id,
      range: { start: timeToMinutes("09:00"), end: timeToMinutes("12:00") },
      segmentId: "new",
    });
    expect(afterDelete).toBe("changed");
    expect(store.get(shiftsAtom)[0]?.positions).toHaveLength(1);

    store.set(clearShiftDraftPositionsAtom, { staffId: staff.id, date });
    expect(store.get(shiftsAtom)[0]?.positions).toEqual([]);

    store.set(replaceShiftDraftsAtom, []);
    expect(store.get(shiftsAtom)).toEqual([]);
  });
});

// ==========================================
// くわしく表示（ポジション、休憩、合計）
// ==========================================
const kitchen: PositionType = { id: "position-2", name: "キッチン", color: "#f97316", isDefault: false };
const secondStaff: StaffType = { id: "staff-2", name: "佐藤", isSubmitted: false };
const nextDate = "2026-07-15";
const earlyOption = { id: "early", name: "早番", startTime: "09:00", endTime: "17:00", sortOrder: 0 };
const shortOption = { id: "short", name: "短時間", startTime: "17:00", endTime: "21:00", sortOrder: 1 };
const shiftTypePattern = { kind: "shiftType" as const, options: [earlyOption, shortOption] };
const dateOnlyPattern = { kind: "dateOnly" as const };
const breakRule = { minWorkMinutes: 360, breakMinutes: 60 };

type StoreConfig = Partial<ExtractAtomValue<typeof shiftConfigAtom>>;

const staffingWith = (
  rule: ShiftFormStaffing["breakRule"],
  overrides: Partial<ShiftFormStaffing> = {},
): ShiftFormStaffing => ({
  breakRule: rule,
  isLocked: false,
  templates: [],
  days: [],
  ...overrides,
});

function createDetailStore(config: StoreConfig = {}, options: { detailMode?: boolean } = {}) {
  const store = createShiftStore();
  store.set(shiftConfigAtom, {
    ...store.get(shiftConfigAtom),
    staffs: [staff, secondStaff],
    positions: [position, kitchen],
    dates: [date, nextDate],
    ...config,
  });
  store.set(detailModeAtom, options.detailMode ?? true);
  return store;
}

const workSegment = (
  segmentPosition: PositionType,
  start: string,
  end: string,
  overrides: Partial<PositionSegment> = {},
): PositionSegment => ({
  id: `segment-${segmentPosition.id}-${start}`,
  positionId: segmentPosition.id,
  positionName: segmentPosition.name,
  color: segmentPosition.color,
  start,
  end,
  ...overrides,
});

const draft = (overrides: Partial<ShiftData> = {}): ShiftData => ({
  id: `shift-${staff.id}-${date}`,
  staffId: staff.id,
  staffName: staff.name,
  date,
  requestedTime: null,
  positions: [],
  ...overrides,
});

const positionIdsOf = (shifts: ShiftData[]) => shifts.map((shift) => shift.positions.map((item) => item.positionId));

describe("入れるポジションの選択", () => {
  describe("シンプル表示", () => {
    it("ポジションを選んでいても、日付選択の勤務は既定のポジションで入る", () => {
      const store = createDetailStore({ submissionPattern: dateOnlyPattern }, { detailMode: false });
      store.set(selectedPositionIdAtom, kitchen.id);

      store.set(assignDateOnlyAtom, { staff, date });

      expect(positionIdsOf(store.get(shiftsAtom))).toEqual([[position.id]]);
    });

    it("ポジションを選んでいても、勤務パターンは既定のポジションで入る", () => {
      const store = createDetailStore({ submissionPattern: shiftTypePattern }, { detailMode: false });
      store.set(selectedPositionIdAtom, kitchen.id);

      store.set(assignShiftTypeAtom, { staff, date, option: earlyOption });

      expect(positionIdsOf(store.get(shiftsAtom))).toEqual([[position.id]]);
    });

    it("別のポジションで入っている日付選択の勤務を、ポジションにかかわらず外す", () => {
      const store = createDetailStore({ submissionPattern: dateOnlyPattern }, { detailMode: false });
      store.set(replaceShiftDraftsAtom, [draft({ positions: [workSegment(kitchen, "09:00", "18:00")] })]);

      store.set(removeDateOnlyAssignmentAtom, { staffId: staff.id, date });

      expect(positionIdsOf(store.get(shiftsAtom))).toEqual([[]]);
    });

    it("別のポジションで入っている勤務パターンを、ポジションにかかわらず外す", () => {
      const store = createDetailStore({ submissionPattern: shiftTypePattern }, { detailMode: false });
      store.set(replaceShiftDraftsAtom, [
        draft({ positions: [workSegment(kitchen, "09:00", "17:00", { shiftTypeOptionId: earlyOption.id })] }),
      ]);

      store.set(removeShiftTypeAssignmentAtom, { staffId: staff.id, date, optionId: earlyOption.id });

      expect(positionIdsOf(store.get(shiftsAtom))).toEqual([[]]);
    });
  });

  describe("「シフト」を一覧に持たず、ポジションが1つの店舗", () => {
    // サーバーは「シンプル」表示だけが使う「シフト」を一覧に入れずに返す。
    const work: PositionType = { id: "position-work", name: "勤務", color: "#60a5fa", isDefault: false };

    it("くわしく表示では、次に入れる勤務を1つだけのポジションへ入れる", () => {
      expect(createDetailStore({ positions: [work] }).get(nextWorkPositionAtom)).toEqual(work);
    });

    it("シンプル表示では、ポジションを選ばずに入れ、名前と色だけ1つだけのポジションのものを見せる", () => {
      expect(createDetailStore({ positions: [work] }, { detailMode: false }).get(nextWorkPositionAtom)).toEqual({
        ...DEFAULT_POSITION,
        name: "勤務",
        color: "#60a5fa",
      });
    });
  });

  describe("勤務をポジションの色で塗るか（paintsPositionColorAtom）", () => {
    it("くわしく表示では、名前を付けたポジションが1つの店舗でも塗る", () => {
      expect(createDetailStore({ positions: [position] }).get(paintsPositionColorAtom)).toBe(true);
      expect(createDetailStore().get(paintsPositionColorAtom)).toBe(true);
    });

    it("シンプル表示と、ポジションを分けていない店舗では塗らない", () => {
      const unnamed: PositionType = { id: "position-0", name: "シフト", color: "#60a5fa", isDefault: true };

      expect(createDetailStore({ positions: [position] }, { detailMode: false }).get(paintsPositionColorAtom)).toBe(
        false,
      );
      expect(createDetailStore({ positions: [unnamed] }).get(paintsPositionColorAtom)).toBe(false);
    });
  });

  describe("くわしく表示でポジションが2つ以上ある店舗", () => {
    it("日付選択の勤務を最後に選んだポジションで入れ、ポジションを変えると次に入れるポジションとして覚える", () => {
      const store = createDetailStore({ submissionPattern: dateOnlyPattern });

      store.set(selectedPositionIdAtom, kitchen.id);
      store.set(assignDateOnlyAtom, { staff, date });
      expect(store.get(shiftsAtom)[0]?.positions).toMatchObject([
        { positionId: kitchen.id, positionName: kitchen.name, color: kitchen.color, start: "09:00", end: "18:00" },
      ]);

      store.set(changeDateOnlyPositionAtom, { staff, date, positionId: position.id });
      // 1人の1日に持てるポジションは1つで、入れ替わる。
      expect(store.get(shiftsAtom)[0]?.positions).toMatchObject([
        { positionId: position.id, positionName: position.name, color: position.color, start: "09:00", end: "18:00" },
      ]);
      expect(store.get(selectedPositionIdAtom)).toBe(position.id);

      // 次に入れる勤務は、覚えたポジションで入る。
      store.set(assignDateOnlyAtom, { staff: secondStaff, date });
      expect(positionIdsOf(store.get(shiftsAtom))).toEqual([[position.id], [position.id]]);

      store.set(removeDateOnlyAssignmentAtom, { staffId: staff.id, date });
      expect(positionIdsOf(store.get(shiftsAtom))).toEqual([[], [position.id]]);
    });

    it("日付選択で、店舗にないポジションへは変えず、閲覧専用ではどの操作も受け付けない", () => {
      const store = createDetailStore({ submissionPattern: dateOnlyPattern });
      store.set(assignDateOnlyAtom, { staff, date });
      const before = store.get(shiftsAtom);

      store.set(changeDateOnlyPositionAtom, { staff, date, positionId: "removed-position" });
      expect(store.get(shiftsAtom)).toBe(before);

      store.set(shiftConfigAtom, { ...store.get(shiftConfigAtom), isReadOnly: true });
      store.set(changeDateOnlyPositionAtom, { staff, date, positionId: kitchen.id });
      store.set(removeDateOnlyAssignmentAtom, { staffId: staff.id, date });
      store.set(assignDateOnlyAtom, { staff: secondStaff, date });
      expect(store.get(shiftsAtom)).toBe(before);
    });

    it("空いている勤務パターンは、最後に選んだポジションで入る。選んでいなければ一覧の先頭で入る", () => {
      const store = createDetailStore({ submissionPattern: shiftTypePattern, positions: [kitchen, position] });

      store.set(assignShiftTypeAtom, { staff, date, option: earlyOption });
      expect(positionIdsOf(store.get(shiftsAtom))).toEqual([[kitchen.id]]);

      store.set(selectedPositionIdAtom, position.id);
      store.set(assignShiftTypeAtom, { staff, date, option: shortOption });
      expect(positionIdsOf(store.get(shiftsAtom))).toEqual([[kitchen.id, position.id]]);
    });

    it("入っている勤務パターンのポジションを変えると、そのポジションを次に入れるポジションとして覚える", () => {
      const store = createDetailStore({ submissionPattern: shiftTypePattern });
      store.set(assignShiftTypeAtom, { staff, date, option: earlyOption });
      expect(positionIdsOf(store.get(shiftsAtom))).toEqual([[position.id]]);

      store.set(changeShiftTypePositionAtom, { staff, date, option: earlyOption, positionId: kitchen.id });

      expect(store.get(shiftsAtom)[0]?.positions).toMatchObject([
        { positionId: kitchen.id, positionName: kitchen.name, shiftTypeOptionId: earlyOption.id },
      ]);
      expect(store.get(selectedPositionIdAtom)).toBe(kitchen.id);

      // 次に入れる勤務パターンは、覚えたポジションで入る。
      store.set(assignShiftTypeAtom, { staff: secondStaff, date, option: earlyOption });
      expect(positionIdsOf(store.get(shiftsAtom))).toEqual([[kitchen.id], [kitchen.id]]);
    });

    it("店舗にないポジションへは変えず、閲覧専用ではどの操作も受け付けない", () => {
      const store = createDetailStore({ submissionPattern: shiftTypePattern });
      store.set(assignShiftTypeAtom, { staff, date, option: earlyOption });
      const before = store.get(shiftsAtom);

      store.set(changeShiftTypePositionAtom, { staff, date, option: earlyOption, positionId: "removed-position" });
      expect(store.get(shiftsAtom)).toBe(before);

      store.set(shiftConfigAtom, { ...store.get(shiftConfigAtom), isReadOnly: true });
      store.set(changeShiftTypePositionAtom, { staff, date, option: earlyOption, positionId: kitchen.id });
      store.set(removeShiftTypeAssignmentAtom, { staffId: staff.id, date, optionId: earlyOption.id });
      store.set(assignShiftTypeAtom, { staff, date, option: shortOption });
      expect(store.get(shiftsAtom)).toBe(before);
    });

    it("日付選択でポジションを選んでいない間は、既定のポジションではなく、一覧の先頭のポジションで入れる", () => {
      const store = createDetailStore({ submissionPattern: dateOnlyPattern, positions: [kitchen, position] });

      store.set(assignDateOnlyAtom, { staff, date });

      expect(positionIdsOf(store.get(shiftsAtom))).toEqual([[kitchen.id]]);
    });

    it("日付選択で店舗にないポジションを選んでいる場合は、一覧の先頭のポジションで入れる", () => {
      const store = createDetailStore({ submissionPattern: dateOnlyPattern });
      store.set(selectedPositionIdAtom, "removed-position");

      store.set(assignDateOnlyAtom, { staff, date });

      expect(positionIdsOf(store.get(shiftsAtom))).toEqual([[position.id]]);
    });
  });

  it("くわしく表示でもポジションが1つの店舗では、日付選択の勤務を既定のポジションで入れる", () => {
    const store = createDetailStore({ submissionPattern: dateOnlyPattern, positions: [position] });
    store.set(selectedPositionIdAtom, kitchen.id);

    store.set(assignDateOnlyAtom, { staff, date });

    expect(positionIdsOf(store.get(shiftsAtom))).toEqual([[position.id]]);
  });
});

describe("休憩を選んでいる間の操作", () => {
  const withWork = () => [
    draft({ positions: [workSegment(position, "09:00", "17:00", { shiftTypeOptionId: earlyOption.id })] }),
    draft({ id: `shift-${staff.id}-${nextDate}`, date: nextDate }),
  ];

  it("パターン選択は休憩を扱わないため、休憩を選んだ状態が残っていても、休憩の編集を開かずに勤務を入れる", () => {
    const store = createDetailStore({ submissionPattern: shiftTypePattern });
    store.set(replaceShiftDraftsAtom, withWork());
    store.set(breakToolActiveAtom, true);

    store.set(assignShiftTypeAtom, { staff, date, option: shortOption });

    expect(store.get(shiftsAtom)[0]?.positions.map((item) => item.shiftTypeOptionId)).toEqual([
      earlyOption.id,
      shortOption.id,
    ]);
    expect(store.get(breakEditorTargetAtom)).toBeNull();
  });

  it("日付選択は休憩を扱わないため、休憩を選んだ状態が残っていても、休憩の編集を開かずに勤務を入れて外す", () => {
    const store = createDetailStore({ submissionPattern: dateOnlyPattern });
    store.set(replaceShiftDraftsAtom, withWork());
    store.set(breakToolActiveAtom, true);

    store.set(assignDateOnlyAtom, { staff, date: nextDate });
    expect(positionIdsOf(store.get(shiftsAtom))).toEqual([[position.id], [position.id]]);

    store.set(removeDateOnlyAssignmentAtom, { staffId: staff.id, date });
    expect(positionIdsOf(store.get(shiftsAtom))).toEqual([[], [position.id]]);
    expect(store.get(breakEditorTargetAtom)).toBeNull();
  });
});

describe("手で入れた勤務の休憩", () => {
  it("時間指定のくわしく表示で、店舗に休憩の決まりがあっても、新しく入れた勤務に休憩を入れない", () => {
    const store = createDetailStore({ staffing: staffingWith(breakRule) });

    store.set(upsertShiftDraftAtom, draft({ positions: [workSegment(position, "10:00", "18:00")] }));

    const shifts = store.get(shiftsAtom);
    expect(shifts.map((shift) => shift.positions.map((item) => [item.start, item.end]))).toEqual([
      [["10:00", "18:00"]],
    ]);
    expect(shifts[0].breaks).toBeUndefined();
  });

  it("勤務のなかった日へ勤務を入れる更新でも、休憩を入れない", () => {
    const store = createDetailStore({ staffing: staffingWith(breakRule) });
    store.set(replaceShiftDraftsAtom, [draft(), draft({ id: "shift-other", staffId: secondStaff.id })]);

    store.set(updateShiftDraftsAtom, (current) =>
      current.map((shift) =>
        shift.staffId === staff.id ? { ...shift, positions: [workSegment(position, "10:00", "16:00")] } : shift,
      ),
    );

    expect(store.get(shiftsAtom).map((shift) => [shift.staffId, shift.positions.length, shift.breaks])).toEqual([
      [staff.id, 1, undefined],
      [secondStaff.id, 0, undefined],
    ]);
  });

  it("新しく入れた勤務と一緒に担当者が入れた休憩は、そのまま残す", () => {
    const store = createDetailStore({ staffing: staffingWith(breakRule) });

    store.set(
      upsertShiftDraftAtom,
      draft({ positions: [workSegment(position, "10:00", "18:00")], breaks: [{ start: "11:00", end: "11:15" }] }),
    );

    expect(store.get(shiftsAtom).map((shift) => shift.breaks)).toEqual([[{ start: "11:00", end: "11:15" }]]);
  });
});

describe("勤務がなくなった日の休憩", () => {
  const draftWithBreak = () =>
    draft({
      requestedTime: { start: "09:00", end: "18:00" },
      positions: [
        workSegment(position, "09:00", "12:00", { id: "segment-1" }),
        workSegment(kitchen, "12:00", "18:00", { id: "segment-2", shiftTypeOptionId: earlyOption.id }),
      ],
      breaks: [{ start: "13:00", end: "14:00" }],
    });
  const clearedDraft = { ...draft({ requestedTime: { start: "09:00", end: "18:00" } }) };

  it("勤務をまとめて消すと、休憩も消える", () => {
    const store = createDetailStore();
    store.set(replaceShiftDraftsAtom, [draftWithBreak()]);

    store.set(clearShiftDraftPositionsAtom, { staffId: staff.id, date });

    expect(store.get(shiftsAtom)).toStrictEqual([clearedDraft]);
  });

  it("範囲を削除して勤務がなくなると、休憩も消える", () => {
    const store = createDetailStore();
    const shift = draftWithBreak();
    store.set(replaceShiftDraftsAtom, [shift]);
    const deleteRange = (start: string, end: string) =>
      store.set(deleteShiftRangeAtom, {
        shiftId: shift.id,
        range: { start: timeToMinutes(start), end: timeToMinutes(end) },
        segmentId: "new",
      });

    deleteRange("09:00", "12:00");
    expect(store.get(shiftsAtom).map((item) => item.breaks)).toEqual([[{ start: "13:00", end: "14:00" }]]);

    deleteRange("12:00", "18:00");
    expect(store.get(shiftsAtom)).toStrictEqual([clearedDraft]);
  });

  it("日付選択の勤務を外すと、休憩も消える", () => {
    const store = createDetailStore({ submissionPattern: dateOnlyPattern });
    store.set(replaceShiftDraftsAtom, [
      draft({
        positions: [workSegment(position, "09:00", "18:00")],
        breaks: [{ start: "12:00", end: "13:00" }],
      }),
    ]);

    store.set(removeDateOnlyAssignmentAtom, { staffId: staff.id, date });

    expect(store.get(shiftsAtom)).toStrictEqual([draft()]);
  });

  it("最後の勤務パターンを外すと、休憩も消える", () => {
    const store = createDetailStore({ submissionPattern: shiftTypePattern });
    store.set(replaceShiftDraftsAtom, [
      draft({
        positions: [workSegment(position, "09:00", "17:00", { shiftTypeOptionId: earlyOption.id })],
        breaks: [{ start: "12:00", end: "13:00" }],
      }),
    ]);

    store.set(removeShiftTypeAssignmentAtom, { staffId: staff.id, date, optionId: earlyOption.id });

    expect(store.get(shiftsAtom)).toStrictEqual([draft()]);
  });

  it("勤務が残る変更では、休憩を残す", () => {
    const store = createDetailStore();
    const shift = draftWithBreak();
    store.set(replaceShiftDraftsAtom, [shift]);

    store.set(upsertShiftDraftAtom, { ...shift, positions: [workSegment(position, "09:00", "18:00")] });

    expect(store.get(shiftsAtom)).toMatchObject([{ breaks: [{ start: "13:00", end: "14:00" }] }]);
  });

  it("変えていないほかの日の休憩は残す", () => {
    const store = createDetailStore();
    const other = { ...draftWithBreak(), id: "shift-other", staffId: secondStaff.id };
    store.set(replaceShiftDraftsAtom, [draftWithBreak(), other]);

    store.set(clearShiftDraftPositionsAtom, { staffId: staff.id, date });

    expect(store.get(shiftsAtom)).toStrictEqual([clearedDraft, other]);
  });
});

describe("休憩の置き換え（setShiftBreaksAtom）", () => {
  const worked = () => [
    draft({ positions: [workSegment(position, "10:00", "18:00")], breaks: [{ start: "12:00", end: "13:00" }] }),
    draft({ id: "shift-next", date: nextDate, positions: [workSegment(position, "10:00", "18:00")] }),
    draft({ id: "shift-other", staffId: secondStaff.id }),
  ];

  it("勤務のある日の休憩を、渡した休憩で置き換える", () => {
    const store = createDetailStore();
    const shifts = worked();
    store.set(replaceShiftDraftsAtom, shifts);
    const breaks = [
      { start: "11:00", end: "11:15" },
      { start: "14:00", end: "15:00" },
    ];

    store.set(setShiftBreaksAtom, { staffId: staff.id, date, breaks });

    expect(store.get(shiftsAtom)).toStrictEqual([{ ...shifts[0], breaks }, shifts[1], shifts[2]]);
  });

  it.each([
    ["空の配列", []],
    ["未指定", undefined],
  ])("%sを渡すと、その日の休憩を消す", (_label, breaks) => {
    const store = createDetailStore();
    const shifts = worked();
    store.set(replaceShiftDraftsAtom, shifts);

    store.set(setShiftBreaksAtom, { staffId: staff.id, date, breaks });

    const { breaks: _removed, ...withoutBreaks } = shifts[0];
    expect(store.get(shiftsAtom)).toStrictEqual([withoutBreaks, shifts[1], shifts[2]]);
  });

  it("勤務のない日には入れない", () => {
    const store = createDetailStore();
    const shifts = worked();
    store.set(replaceShiftDraftsAtom, shifts);

    store.set(setShiftBreaksAtom, { staffId: secondStaff.id, date, breaks: [{ start: "12:00", end: "13:00" }] });

    expect(store.get(shiftsAtom)).toStrictEqual(shifts);
  });

  it("シンプル表示でも置き換える", () => {
    const store = createDetailStore({}, { detailMode: false });
    store.set(replaceShiftDraftsAtom, worked());

    store.set(setShiftBreaksAtom, { staffId: staff.id, date: nextDate, breaks: [{ start: "12:00", end: "12:30" }] });

    expect(store.get(shiftsAtom).map((shift) => shift.breaks)).toEqual([
      [{ start: "12:00", end: "13:00" }],
      [{ start: "12:00", end: "12:30" }],
      undefined,
    ]);
  });
});

describe("勤務の範囲へのポジションと休憩の割当（assignShiftRangeAtom）", () => {
  const minutes = (start: string, end: string) => ({ start: timeToMinutes(start), end: timeToMinutes(end) });
  const worked = (overrides: Partial<ShiftData> = {}) =>
    draft({ positions: [workSegment(position, "09:00", "18:00", { id: "segment-1" })], ...overrides });
  const workOf = (shifts: ShiftData[]) =>
    shifts.map((shift) => shift.positions.map((item) => [item.positionName, item.start, item.end]));
  const assign = (
    store: ReturnType<typeof createDetailStore>,
    start: string,
    end: string,
    assignment: { kind: "position"; positionId: string } | { kind: "break" } | { kind: "removeBreak" },
    shiftId = draft().id,
  ) => store.set(assignShiftRangeAtom, { shiftId, range: minutes(start, end), assignment, segmentId: "new" });

  it("選んだ範囲だけを指定したポジションにし、ほかの値は変えない", () => {
    const store = createDetailStore();
    const shift = worked({ breaks: [{ start: "15:00", end: "16:00" }] });
    const other = draft({ id: "shift-other", staffId: secondStaff.id });
    store.set(replaceShiftDraftsAtom, [shift, other]);

    const result = assign(store, "12:00", "14:00", { kind: "position", positionId: kitchen.id }, shift.id);

    expect(result).toBe("changed");
    const [updated, untouched] = store.get(shiftsAtom);
    expect(untouched).toBe(other);
    expect(workOf([updated])).toEqual([
      [
        ["ホール", "09:00", "12:00"],
        ["キッチン", "12:00", "14:00"],
        ["ホール", "14:00", "18:00"],
      ],
    ]);
    expect({ ...updated, positions: [] }).toStrictEqual({ ...shift, positions: [] });
  });

  it("休憩だけを選んでポジションを入れると、その休憩を外す", () => {
    const store = createDetailStore();
    const shift = worked({ breaks: [{ start: "12:00", end: "13:00" }] });
    store.set(replaceShiftDraftsAtom, [shift]);

    expect(assign(store, "12:00", "13:00", { kind: "position", positionId: position.id }, shift.id)).toBe("changed");

    expect(store.get(shiftsAtom)[0]).not.toHaveProperty("breaks");
    expect(workOf(store.get(shiftsAtom))).toEqual([[["ホール", "09:00", "18:00"]]]);
  });

  it("選んだ範囲を休憩にする。勤務の頭を選んだ場合は、休憩を残さず勤務を短くする", () => {
    const store = createDetailStore();
    const shift = worked();
    store.set(replaceShiftDraftsAtom, [shift]);

    expect(assign(store, "12:00", "13:00", { kind: "break" }, shift.id)).toBe("changed");
    expect(store.get(shiftsAtom)[0]?.breaks).toEqual([{ start: "12:00", end: "13:00" }]);

    expect(assign(store, "09:00", "10:00", { kind: "break" }, shift.id)).toBe("changed");
    expect(workOf(store.get(shiftsAtom))).toEqual([[["ホール", "10:00", "18:00"]]]);
    expect(store.get(shiftsAtom)[0]?.breaks).toEqual([{ start: "12:00", end: "13:00" }]);
  });

  it("休憩だけを選んだ範囲から休憩を外す。勤務は変えない。休憩でない範囲では何も変えない", () => {
    const store = createDetailStore();
    const shift = worked({
      breaks: [
        { start: "12:00", end: "13:00" },
        { start: "15:00", end: "15:30" },
      ],
    });
    store.set(replaceShiftDraftsAtom, [shift]);

    expect(assign(store, "10:00", "11:00", { kind: "removeBreak" }, shift.id)).toBe("unchanged");
    expect(assign(store, "12:00", "13:00", { kind: "removeBreak" }, shift.id)).toBe("changed");

    expect(store.get(shiftsAtom)).toStrictEqual([{ ...shift, breaks: [{ start: "15:00", end: "15:30" }] }]);
  });

  it("勤務と休憩が混ざる範囲から、範囲にかかる休憩をすべて外す。範囲の外の休憩は残す", () => {
    const store = createDetailStore();
    const shift = worked({
      breaks: [
        { start: "10:00", end: "10:30" },
        { start: "12:00", end: "13:00" },
        { start: "15:00", end: "15:30" },
      ],
    });
    store.set(replaceShiftDraftsAtom, [shift]);

    expect(assign(store, "11:00", "16:00", { kind: "removeBreak" }, shift.id)).toBe("changed");

    expect(store.get(shiftsAtom)).toStrictEqual([{ ...shift, breaks: [{ start: "10:00", end: "10:30" }] }]);
  });

  it("休憩をまたぐ範囲をポジションにすると、範囲の中の休憩を外す", () => {
    const store = createDetailStore();
    const shift = worked({ breaks: [{ start: "12:00", end: "13:00" }] });
    store.set(replaceShiftDraftsAtom, [shift]);

    expect(assign(store, "11:00", "14:00", { kind: "position", positionId: kitchen.id }, shift.id)).toBe("changed");

    expect(workOf(store.get(shiftsAtom))).toEqual([
      [
        ["ホール", "09:00", "11:00"],
        ["キッチン", "11:00", "14:00"],
        ["ホール", "14:00", "18:00"],
      ],
    ]);
    expect(store.get(shiftsAtom)[0]?.breaks).toBeUndefined();
  });

  it("すでに休憩の範囲へ休憩を入れても、休憩は外れない", () => {
    const store = createDetailStore();
    const shifts = [worked({ breaks: [{ start: "12:00", end: "13:00" }] })];
    store.set(replaceShiftDraftsAtom, shifts);

    expect(assign(store, "12:00", "13:00", { kind: "break" })).toBe("unchanged");
    expect(store.get(shiftsAtom)).toBe(shifts);
  });

  it("すでに同じポジションの範囲、ひと続きの勤務の全体への休憩、店舗にないポジション、存在しない勤務では、何も変えない", () => {
    const store = createDetailStore();
    const shifts = [worked()];
    store.set(replaceShiftDraftsAtom, shifts);

    expect(assign(store, "10:00", "12:00", { kind: "position", positionId: position.id })).toBe("unchanged");
    expect(assign(store, "09:00", "18:00", { kind: "break" })).toBe("unchanged");
    expect(assign(store, "10:00", "12:00", { kind: "position", positionId: "removed" })).toBe("unchanged");
    expect(assign(store, "10:00", "12:00", { kind: "position", positionId: kitchen.id }, "missing-shift")).toBe(
      "unchanged",
    );
    expect(store.get(shiftsAtom)).toBe(shifts);
  });

  it("閲覧専用では何も変えない", () => {
    const store = createDetailStore({ isReadOnly: true });
    const shifts = [worked()];
    store.set(replaceShiftDraftsAtom, shifts);

    expect(assign(store, "10:00", "12:00", { kind: "position", positionId: kitchen.id })).toBe("unchanged");
    expect(store.get(shiftsAtom)).toBe(shifts);
  });

  it("メニューで選んだポジションを、次に入れるポジションとして覚える。休憩を選んだときは覚えない", () => {
    const store = createDetailStore();
    store.set(replaceShiftDraftsAtom, [worked()]);
    expect(store.get(selectedPositionIdAtom)).toBeNull();

    assign(store, "10:00", "12:00", { kind: "position", positionId: kitchen.id });
    expect(store.get(nextWorkPositionAtom)).toEqual(kitchen);

    assign(store, "14:00", "15:00", { kind: "break" });
    expect(store.get(nextWorkPositionAtom)).toEqual(kitchen);
    expect(store.get(breakToolActiveAtom)).toBe(false);

    // すでに同じポジションの範囲で選び直した場合も、選んだポジションを覚える。
    assign(store, "13:00", "14:00", { kind: "position", positionId: position.id });
    expect(store.get(nextWorkPositionAtom)).toEqual(position);
  });

  it("休憩を選んでいる間にメニューでポジションを選ぶと、休憩の選択を外して、そのポジションを覚える", () => {
    const store = createDetailStore();
    store.set(replaceShiftDraftsAtom, [worked()]);
    store.set(breakToolActiveAtom, true);

    assign(store, "10:00", "12:00", { kind: "position", positionId: kitchen.id });

    expect(store.get(breakToolActiveAtom)).toBe(false);
    expect(store.get(nextWorkPositionAtom)).toEqual(kitchen);
  });
});

describe("画面の外で組み立てた編集結果の取り込み（applyShiftDraftsAtom）", () => {
  it("渡した処理の結果を、現在の勤務としてそのまま取り込む", () => {
    const store = createDetailStore({ staffing: staffingWith(breakRule) });
    const current = [draft(), draft({ id: "shift-other", staffId: secondStaff.id })];
    store.set(replaceShiftDraftsAtom, current);
    const assigned = {
      ...current[1],
      positions: [workSegment(kitchen, "10:00", "18:00")],
    };

    let received: ShiftData[] | undefined;
    store.set(applyShiftDraftsAtom, (shifts) => {
      received = shifts;
      return [shifts[0], assigned];
    });

    expect(received).toBe(current);
    expect(store.get(shiftsAtom)).toStrictEqual([current[0], assigned]);
  });
});

describe("人ごとの合計（staffWorkTotalsAtom）", () => {
  const shifts = () => [
    draft({ positions: [workSegment(position, "10:00", "18:00")], breaks: [{ start: "12:00", end: "13:00" }] }),
    draft({ id: "shift-next", date: nextDate, positions: [workSegment(kitchen, "10:00", "14:30")] }),
    draft({ id: "shift-other", staffId: secondStaff.id }),
  ];

  it.each([
    ["時間指定", DEFAULT_TIME_PATTERN],
    ["パターン選択", shiftTypePattern],
  ])("%sでは、募集期間の全日について休憩を引いた時間を合計する", (_label, submissionPattern) => {
    const store = createDetailStore({ submissionPattern });
    store.set(replaceShiftDraftsAtom, shifts());

    expect(store.get(staffWorkTotalsAtom)).toEqual(new Map([[staff.id, { kind: "minutes", minutes: 690 }]]));
  });

  it("日付選択では、出勤日数を数える", () => {
    const store = createDetailStore({ submissionPattern: dateOnlyPattern });
    store.set(replaceShiftDraftsAtom, shifts());

    expect(store.get(staffWorkTotalsAtom)).toEqual(new Map([[staff.id, { kind: "days", days: 2 }]]));
  });

  it("編集のたびに合計を更新する", () => {
    const store = createDetailStore();
    store.set(replaceShiftDraftsAtom, shifts());

    store.set(setShiftBreaksAtom, { staffId: staff.id, date, breaks: [] });
    store.set(clearShiftDraftPositionsAtom, { staffId: staff.id, date: nextDate });

    expect(store.get(staffWorkTotalsAtom)).toEqual(new Map([[staff.id, { kind: "minutes", minutes: 480 }]]));
  });
});

describe("閲覧専用のくわしく表示", () => {
  it("休憩の置き換え、ポジションの変更、編集結果の取り込み、勤務の更新と削除のどれでも勤務を変えない", () => {
    const store = createDetailStore({ isReadOnly: true, staffing: staffingWith(breakRule) });
    const shift = draft({
      positions: [
        workSegment(position, "09:00", "12:00", { id: "segment-1" }),
        workSegment(position, "13:00", "18:00", { id: "segment-2" }),
      ],
      breaks: [{ start: "15:00", end: "16:00" }],
    });
    const shifts = [shift];
    store.set(replaceShiftDraftsAtom, shifts);
    store.set(selectedPositionIdAtom, kitchen.id);

    store.set(setShiftBreaksAtom, { staffId: staff.id, date, breaks: [] });
    store.set(assignShiftRangeAtom, {
      shiftId: shift.id,
      range: { start: timeToMinutes("09:00"), end: timeToMinutes("12:00") },
      assignment: { kind: "position", positionId: kitchen.id },
      segmentId: "new",
    });
    store.set(applyShiftDraftsAtom, () => []);
    store.set(upsertShiftDraftAtom, { ...shift, positions: [] });
    store.set(clearShiftDraftPositionsAtom, { staffId: staff.id, date });
    const deleted = store.set(deleteShiftRangeAtom, {
      shiftId: shift.id,
      range: { start: timeToMinutes("09:00"), end: timeToMinutes("12:00") },
      segmentId: "new",
    });

    expect(deleted).toBe("unchanged");
    expect(store.get(shiftsAtom)).toBe(shifts);
  });
});

// ==========================================
// 人数と過不足（全日の判定）
// ==========================================
describe("全日の人数と過不足（dayStaffingViewByDateAtom）", () => {
  const thirdDate = "2026-07-16";
  // ホールでは見習い、キッチンでは一人前。
  const newcomer: StaffType = {
    id: "staff-new",
    name: "新田",
    isSubmitted: true,
    positionSkills: [{ positionId: position.id, level: "newcomer" }],
  };
  const removed: StaffType = { id: "staff-removed", name: "退職", isSubmitted: true, isRemoved: true };
  const hallBar = (startTime: string, endTime: string) => ({ positionId: position.id, startTime, endTime });
  const dayOf = (targetDate: string, bars: Array<ReturnType<typeof hallBar>>) => ({
    date: targetDate,
    source: "weekday" as const,
    templateId: "template-1",
    templateName: "通常",
    requirements: { kind: "time" as const, bars },
  });
  // 1日目は9〜18時に1人、2日目は9〜12時に1人が必要。3日目は未設定。
  const staffing = staffingWith(null, {
    templates: [{ id: "template-1", name: "通常" }],
    days: [dayOf(date, [hallBar("09:00", "18:00")]), dayOf(nextDate, [hallBar("09:00", "12:00")])],
  });
  const createStaffingStore = (config: StoreConfig = {}, options: { detailMode?: boolean } = {}) =>
    createDetailStore(
      { staffs: [staff, secondStaff, newcomer, removed], dates: [date, nextDate, thirdDate], staffing, ...config },
      options,
    );
  const shiftOf = (target: StaffType, targetDate: string, start: string, end: string): ShiftData =>
    draft({
      id: `shift-${target.id}-${targetDate}`,
      staffId: target.id,
      staffName: target.name,
      date: targetDate,
      positions: [workSegment(position, start, end)],
    });

  // 日ごとの [日付, 不足がある, 多い時間がある]
  const imbalanceByDate = (store: ReturnType<typeof createStaffingStore>) =>
    [...store.get(dayStaffingViewByDateAtom)].map(([viewDate, view]) => [viewDate, view.hasShortage, view.hasExcess]);

  it("募集期間の全日の人数を数え、不足のある日と多い時間のある日を見分ける", () => {
    const store = createStaffingStore();
    store.set(replaceShiftDraftsAtom, [
      // 1日目: 9〜12時だけ1人。12〜18時が不足。
      shiftOf(staff, date, "09:00", "12:00"),
      // 2日目: 9〜12時に2人。1人多い。
      shiftOf(staff, nextDate, "09:00", "12:00"),
      shiftOf(secondStaff, nextDate, "09:00", "12:00"),
      // 3日目: 未設定の日は、人が入っても過不足にしない。
      shiftOf(staff, thirdDate, "09:00", "18:00"),
    ]);

    expect(imbalanceByDate(store)).toEqual([
      [date, true, false],
      [nextDate, false, true],
      [thirdDate, false, false],
    ]);
  });

  it("勤務を編集すると、過不足も変わる", () => {
    const store = createStaffingStore();
    store.set(replaceShiftDraftsAtom, [shiftOf(staff, date, "09:00", "12:00")]);
    expect(imbalanceByDate(store)[0]).toEqual([date, true, false]);

    store.set(replaceShiftDraftsAtom, [shiftOf(staff, date, "09:00", "18:00")]);

    // 1日目は足り、2日目は9〜12時が不足のまま。
    expect(imbalanceByDate(store)).toEqual([
      [date, false, false],
      [nextDate, true, false],
      [thirdDate, false, false],
    ]);
  });

  it("「シフト」に入っている勤務は、1つ目のポジションの勤務として数える。勤務の持つIDは変えない", () => {
    const store = createStaffingStore({ positions: [kitchen, position] });
    const simpleOnly = draft({
      id: `shift-${staff.id}-${date}`,
      positions: [workSegment({ ...DEFAULT_POSITION, name: "キッチン" }, "09:00", "18:00")],
    });
    store.set(replaceShiftDraftsAtom, [simpleOnly]);

    const view = store.get(dayStaffingViewByDateAtom).get(date);
    expect(view?.bands.map((band) => [band.name, band.segments.map((segment) => segment.count)])).toEqual([
      ["キッチン", [1]],
      ["ホール", [0]],
    ]);
    expect(positionIdsOf(store.get(shiftsAtom))).toEqual([[DEFAULT_POSITION.id]]);
  });

  it("削除済みのスタッフに残った勤務は数えない", () => {
    const store = createStaffingStore();
    store.set(replaceShiftDraftsAtom, [shiftOf(removed, date, "09:00", "18:00")]);

    expect(imbalanceByDate(store)[0]).toEqual([date, true, false]);
  });

  it("見習いだけが入っている区間に、見習いだけの印を持たせる", () => {
    const store = createStaffingStore();
    store.set(replaceShiftDraftsAtom, [shiftOf(newcomer, date, "09:00", "18:00")]);

    const view = store.get(dayStaffingViewByDateAtom).get(date);
    expect(view?.bands[0].segments.map((segment) => [segment.label, segment.isNewcomerOnly])).toEqual([["1/1", true]]);
  });

  it("見習いだけの印は、入っているポジションでの値で決める", () => {
    const store = createStaffingStore();
    // ホールでは見習いの人が、一人前のキッチンに1人で入っている。
    store.set(replaceShiftDraftsAtom, [
      draft({
        id: `shift-${newcomer.id}-${date}`,
        staffId: newcomer.id,
        staffName: newcomer.name,
        positions: [workSegment(kitchen, "09:00", "18:00")],
      }),
    ]);

    const view = store.get(dayStaffingViewByDateAtom).get(date);
    expect(
      view?.bands.map((band) => [band.name, band.segments.map((segment) => [segment.count, segment.isNewcomerOnly])]),
    ).toEqual([
      ["ホール", [[0, false]]],
      ["キッチン", [[1, false]]],
    ]);
  });

  it("定休日は数えない", () => {
    const store = createStaffingStore({ holidays: [date] });

    expect([...store.get(dayStaffingViewByDateAtom).keys()]).toEqual([nextDate, thirdDate]);
  });

  it("シンプル表示と、スタッフ向けの確定シフト表示では、人数を出さない", () => {
    const simple = createStaffingStore({}, { detailMode: false });
    const confirmed = createStaffingStore({ displayMode: "confirmed" });

    for (const store of [simple, confirmed]) {
      expect(store.get(dayStaffingViewByDateAtom).size).toBe(0);
    }
  });

  it("必要人数を渡さない画面でも、くわしく表示なら全日の人数だけを出す", () => {
    const store = createStaffingStore({ staffing: undefined });
    store.set(replaceShiftDraftsAtom, [shiftOf(staff, date, "09:00", "18:00")]);

    const view = store.get(dayStaffingViewByDateAtom).get(date);
    expect(view?.hasRequirements).toBe(false);
    expect(view?.template.label).toBe("未設定");
    expect([view?.hasShortage, view?.hasExcess]).toEqual([false, false]);
  });
});

describe("その日の必要人数を変えられるか（canEditDayStaffingAtom）", () => {
  it("編集できる募集では変えられる", () => {
    expect(createDetailStore({ staffing: staffingWith(null) }).get(canEditDayStaffingAtom)).toBe(true);
  });

  it("確定済み、閲覧専用、必要人数を渡さない画面では変えられない", () => {
    const locked = createDetailStore({ staffing: staffingWith(null, { isLocked: true }) });
    const readOnly = createDetailStore({ staffing: staffingWith(null), isReadOnly: true });
    const withoutStaffing = createDetailStore();

    expect(locked.get(canEditDayStaffingAtom)).toBe(false);
    expect(readOnly.get(canEditDayStaffingAtom)).toBe(false);
    expect(withoutStaffing.get(canEditDayStaffingAtom)).toBe(false);
  });
});

describe("日付ごとの確認事項の件数（warningCountByDateAtom）", () => {
  const period = (targetDate: string, start: string) => ({
    date: targetDate,
    positionId: position.id,
    scope: { kind: "time" as const, start, end: "18:00" },
  });
  const setWarnings = (store: ReturnType<typeof createDetailStore>) => {
    store.set(validationWarningsAtom, [{ code: "NOT_SUBMITTED", date, staffId: secondStaff.id, message: "未提出" }]);
    store.set(newcomerOnlyPeriodsAtom, [period(date, "09:00"), period(date, "14:00"), period(nextDate, "09:00")]);
  };

  it("くわしく表示では、スタッフ別の確認事項に、見習いだけの時間帯の件数を足す", () => {
    const store = createDetailStore();
    setWarnings(store);

    expect([...store.get(warningCountByDateAtom)]).toEqual([
      [date, 3],
      [nextDate, 1],
    ]);
  });

  it("シンプル表示では、見習いだけの時間帯を件数へ足さない", () => {
    const store = createDetailStore({}, { detailMode: false });
    setWarnings(store);

    expect([...store.get(warningCountByDateAtom)]).toEqual([[date, 1]]);
  });

  it("時間指定のスマートフォンが使う件数は、くわしく表示でも、見習いだけの時間帯を足さない", () => {
    const store = createDetailStore();
    setWarnings(store);

    expect([...store.get(staffWarningCountByDateAtom)]).toEqual([[date, 1]]);
  });
});

describe("勤務の間の空きを、休憩として持つ", () => {
  const threeSegments = () =>
    draft({
      positions: [
        workSegment(position, "09:00", "12:00", { id: "segment-1" }),
        workSegment(kitchen, "12:00", "14:00", { id: "segment-2" }),
        workSegment(position, "14:00", "18:00", { id: "segment-3" }),
      ],
    });
  const workOf = (shift: ShiftData | undefined) =>
    shift?.positions.map((item) => [item.positionName, item.start, item.end]);

  it("時間指定で間の区間を削除すると、空きを前の勤務のポジションで埋め、その時間を休憩にする", () => {
    const store = createDetailStore();
    const shift = threeSegments();
    store.set(replaceShiftDraftsAtom, [shift]);

    store.set(deleteShiftRangeAtom, {
      shiftId: shift.id,
      range: { start: timeToMinutes("12:00"), end: timeToMinutes("14:00") },
      segmentId: "new",
    });

    const [updated] = store.get(shiftsAtom);
    expect(workOf(updated)).toEqual([["ホール", "09:00", "18:00"]]);
    expect(updated?.breaks).toEqual([{ start: "12:00", end: "14:00" }]);
  });

  it("端の区間を削除した場合は、空きができないため、休憩を足さない", () => {
    const store = createDetailStore();
    const shift = threeSegments();
    store.set(replaceShiftDraftsAtom, [shift]);

    store.set(deleteShiftRangeAtom, {
      shiftId: shift.id,
      range: { start: timeToMinutes("14:00"), end: timeToMinutes("18:00") },
      segmentId: "new",
    });

    const [updated] = store.get(shiftsAtom);
    expect(workOf(updated)).toEqual([
      ["ホール", "09:00", "12:00"],
      ["キッチン", "12:00", "14:00"],
    ]);
    expect(updated).not.toHaveProperty("breaks");
  });

  it("前からあった空きは、その勤務の範囲へポジションを入れた時点で、休憩として持つ形にそろえる", () => {
    const store = createDetailStore();
    const shift = draft({
      positions: [
        workSegment(position, "09:00", "12:00", { id: "segment-1" }),
        workSegment(position, "14:00", "18:00", { id: "segment-2" }),
      ],
    });
    store.set(replaceShiftDraftsAtom, [shift]);

    store.set(assignShiftRangeAtom, {
      shiftId: shift.id,
      range: { start: timeToMinutes("09:00"), end: timeToMinutes("10:00") },
      assignment: { kind: "position", positionId: kitchen.id },
      segmentId: "new",
    });

    const [updated] = store.get(shiftsAtom);
    expect(workOf(updated)).toEqual([
      ["キッチン", "09:00", "10:00"],
      ["ホール", "10:00", "18:00"],
    ]);
    expect(updated?.breaks).toEqual([{ start: "12:00", end: "14:00" }]);
  });
});

describe("次に入れるポジション（nextWorkPositionAtom / restoreRememberedWorkPositionAtom）", () => {
  // 既定のポジション（ホール）が、一覧の先頭ではない店舗。
  const kitchenFirst = { positions: [kitchen, position] };

  it("まだ選んでいなければ、既定のポジションではなく、一覧の先頭を使う", () => {
    const store = createDetailStore(kitchenFirst);

    expect(store.get(nextWorkPositionAtom)).toEqual(kitchen);
  });

  it("日付の見出しで押したポジションを覚え、休憩の選択を外す", () => {
    const store = createDetailStore(kitchenFirst);
    store.set(breakToolActiveAtom, true);

    store.set(rememberWorkPositionAtom, position.id);

    expect(store.get(nextWorkPositionAtom)).toEqual(position);
    expect(store.get(breakToolActiveAtom)).toBe(false);
  });

  it("シンプル表示とポジションが1つの店舗では、既定のポジションを使う", () => {
    const simple = createDetailStore(kitchenFirst, { detailMode: false });
    const single = createDetailStore({ positions: [position] });

    expect(simple.get(nextWorkPositionAtom)).toEqual(position);
    expect(single.get(nextWorkPositionAtom)).toEqual(position);
  });

  it("端末に覚えたポジションがなければ、開いた時点で一覧の先頭を選ぶ。すでに選んでいれば変えない", () => {
    const store = createDetailStore(kitchenFirst);

    store.set(restoreRememberedWorkPositionAtom);
    expect(store.get(selectedPositionIdAtom)).toBe(kitchen.id);

    store.set(selectedPositionIdAtom, position.id);
    store.set(restoreRememberedWorkPositionAtom);
    expect(store.get(selectedPositionIdAtom)).toBe(position.id);
  });
});

describe("削除したあとも勤務が使っているポジション", () => {
  // 管理者のシフト表は、削除済みのポジションを、名前に「（削除済み）」を付け、決まった灰色にして、印を付けて渡す。
  const wash: PositionType = {
    id: "position-3",
    name: "洗い場（削除済み）",
    color: DELETED_POSITION_COLOR,
    isDefault: false,
    isDeleted: true,
  };
  const washShift = (overrides: Partial<ShiftData> = {}) =>
    draft({ positions: [workSegment(wash, "09:00", "18:00", { id: "segment-wash" })], ...overrides });

  it("選び分けられるか、分けていない店舗か、色で塗るかは有効なポジションで数え、名前と色を出すかは一覧の全部で数える", () => {
    // 有効なポジションは名前を付けたホールだけで、ほかに削除済みの洗い場の勤務がある店舗。
    const store = createDetailStore({ positions: [position, wash] });

    expect(store.get(isPositionSelectableAtom)).toBe(false);
    expect(store.get(paintsPositionColorAtom)).toBe(true);
    expect(store.get(usesPositionColorsAtom)).toBe(true);
    // 新しく入れる勤務は、有効な既定のポジションになる。
    expect(store.get(nextWorkPositionAtom)).toEqual(position);
  });

  it("開いた時点で選ぶポジションと、次に入れる勤務のポジションは、削除済みのポジションにならない", () => {
    // 並びにかかわらず、削除済みのポジションは選ばない。
    const store = createDetailStore({ submissionPattern: dateOnlyPattern, positions: [wash, kitchen, position] });

    store.set(restoreRememberedWorkPositionAtom);
    expect(store.get(selectedPositionIdAtom)).toBe(kitchen.id);

    // 削除済みのポジションを選んだ状態が残っていても、有効なポジションの先頭で入れる。
    store.set(selectedPositionIdAtom, wash.id);
    expect(store.get(selectedPositionAtom)).toBeNull();
    store.set(assignDateOnlyAtom, { staff, date });
    expect(positionIdsOf(store.get(shiftsAtom))).toEqual([[kitchen.id]]);
  });

  it("勤務のポジションを、削除済みのポジションへは変えない", () => {
    const dateOnly = createDetailStore({ submissionPattern: dateOnlyPattern, positions: [position, kitchen, wash] });
    dateOnly.set(assignDateOnlyAtom, { staff, date });
    const dateOnlyBefore = dateOnly.get(shiftsAtom);
    dateOnly.set(changeDateOnlyPositionAtom, { staff, date, positionId: wash.id });
    expect(dateOnly.get(shiftsAtom)).toBe(dateOnlyBefore);

    const shiftType = createDetailStore({ submissionPattern: shiftTypePattern, positions: [position, kitchen, wash] });
    shiftType.set(assignShiftTypeAtom, { staff, date, option: earlyOption });
    const shiftTypeBefore = shiftType.get(shiftsAtom);
    shiftType.set(changeShiftTypePositionAtom, { staff, date, option: earlyOption, positionId: wash.id });
    expect(shiftType.get(shiftsAtom)).toBe(shiftTypeBefore);

    const time = createDetailStore({ positions: [position, kitchen, wash] });
    time.set(replaceShiftDraftsAtom, [draft({ positions: [workSegment(position, "09:00", "18:00")] })]);
    expect(
      time.set(assignShiftRangeAtom, {
        shiftId: draft().id,
        range: { start: timeToMinutes("12:00"), end: timeToMinutes("14:00") },
        assignment: { kind: "position", positionId: wash.id },
        segmentId: "new",
      }),
    ).toBe("unchanged");
  });

  it("削除済みのポジションの勤務の範囲を、有効なポジションへ変えられる。休憩を入れても、残りの勤務のポジションは変えない", () => {
    const store = createDetailStore({ positions: [position, kitchen, wash] });
    store.set(replaceShiftDraftsAtom, [washShift()]);

    store.set(assignShiftRangeAtom, {
      shiftId: draft().id,
      range: { start: timeToMinutes("09:00"), end: timeToMinutes("12:00") },
      assignment: { kind: "position", positionId: kitchen.id },
      segmentId: "new",
    });
    store.set(assignShiftRangeAtom, {
      shiftId: draft().id,
      range: { start: timeToMinutes("14:00"), end: timeToMinutes("15:00") },
      assignment: { kind: "break" },
      segmentId: "break",
    });

    const [shift] = store.get(shiftsAtom);
    expect(shift.positions.map((item) => [item.positionId, item.positionName, item.start, item.end])).toEqual([
      [kitchen.id, kitchen.name, "09:00", "12:00"],
      [wash.id, wash.name, "12:00", "18:00"],
    ]);
    expect(shift.breaks).toEqual([{ start: "14:00", end: "15:00" }]);
  });

  it("削除済みのポジションの勤務は、人数と過不足に入れず、どのポジションの人数にも数えない", () => {
    const store = createDetailStore({
      submissionPattern: dateOnlyPattern,
      positions: [position, kitchen, wash],
      staffing: staffingWith(null, {
        days: [
          {
            date,
            source: "weekday",
            templateId: null,
            templateName: null,
            requirements: {
              kind: "dateOnly",
              counts: [
                { positionId: position.id, count: 1 },
                { positionId: kitchen.id, count: 1 },
              ],
            },
          },
        ],
      }),
    });
    store.set(replaceShiftDraftsAtom, [
      washShift(),
      draft({
        id: `shift-${secondStaff.id}-${date}`,
        staffId: secondStaff.id,
        staffName: secondStaff.name,
        positions: [workSegment(position, "09:00", "18:00")],
      }),
    ]);

    const view = store.get(dayStaffingViewByDateAtom).get(date);
    expect(view?.slots.map((slot) => slot.positions.map((item) => [item.name, item.label]))).toEqual([
      [
        ["ホール", "1/1"],
        ["キッチン", "0/1 ▲1"],
      ],
    ]);
  });
});

describe("入れるものを選べるか（isPositionSelectableAtom / isBreakToolActiveAtom / usesPositionColorsAtom）", () => {
  const selectKitchenAndBreak = (store: ReturnType<typeof createDetailStore>) => {
    store.set(selectedPositionIdAtom, kitchen.id);
    store.set(breakToolActiveAtom, true);
  };

  it("編集できるくわしく表示でポジションが2つ以上ある店舗では、選んだポジションと休憩を使う", () => {
    const store = createDetailStore();
    selectKitchenAndBreak(store);

    expect(store.get(isToolPaletteActiveAtom)).toBe(true);
    expect(store.get(isPositionSelectableAtom)).toBe(true);
    expect(store.get(selectedPositionAtom)).toEqual(kitchen);
    expect(store.get(isBreakToolActiveAtom)).toBe(true);
    expect(store.get(usesPositionColorsAtom)).toBe(true);
  });

  it("閲覧専用のくわしく表示では、ポジションを見分けて示すが、ポジションも休憩も選べない", () => {
    const store = createDetailStore({ isReadOnly: true });
    selectKitchenAndBreak(store);

    expect(store.get(usesPositionColorsAtom)).toBe(true);
    expect(store.get(isToolPaletteActiveAtom)).toBe(false);
    expect(store.get(isPositionSelectableAtom)).toBe(false);
    expect(store.get(selectedPositionAtom)).toBeNull();
    expect(store.get(isBreakToolActiveAtom)).toBe(false);
  });

  it("シンプル表示では、選んだポジションと休憩が残っていても、選んでいない扱いにし、ポジションを見分けない", () => {
    const store = createDetailStore({}, { detailMode: false });
    selectKitchenAndBreak(store);

    expect(store.get(isToolPaletteActiveAtom)).toBe(false);
    expect(store.get(isPositionSelectableAtom)).toBe(false);
    expect(store.get(selectedPositionAtom)).toBeNull();
    expect(store.get(isBreakToolActiveAtom)).toBe(false);
    expect(store.get(usesPositionColorsAtom)).toBe(false);
  });

  it("ポジションが1つの店舗のくわしく表示では、休憩は選べるが、ポジションを選び分けず、見分けもしない", () => {
    const store = createDetailStore({ positions: [position] });
    store.set(selectedPositionIdAtom, position.id);
    store.set(breakToolActiveAtom, true);

    expect(store.get(isBreakToolActiveAtom)).toBe(true);
    expect(store.get(isPositionSelectableAtom)).toBe(false);
    expect(store.get(selectedPositionAtom)).toBeNull();
    expect(store.get(usesPositionColorsAtom)).toBe(false);
  });
});

describe("選んでいる日の充足率（selectedDayFulfillmentViewAtom）", () => {
  const removed: StaffType = { id: "staff-removed", name: "退職", isSubmitted: true, isRemoved: true };
  // 1日目は9〜18時にホールへ1人が必要。2日目は必要人数を入れていない。
  const staffing = staffingWith(null, {
    templates: [{ id: "template-1", name: "通常" }],
    days: [
      {
        date,
        source: "weekday",
        templateId: "template-1",
        templateName: "通常",
        requirements: { kind: "time", bars: [{ positionId: position.id, startTime: "09:00", endTime: "18:00" }] },
      },
    ],
  });
  const createFulfillmentStore = (config: StoreConfig = {}, options: { detailMode?: boolean } = {}) => {
    const store = createDetailStore({ staffs: [staff, secondStaff, removed], staffing, ...config }, options);
    store.set(selectedDateAtom, date);
    // 在籍している山田は9〜12時。削除済みのスタッフには、9〜18時の勤務が残っている。
    store.set(replaceShiftDraftsAtom, [
      draft({ positions: [workSegment(position, "09:00", "12:00")] }),
      draft({
        id: "shift-removed",
        staffId: removed.id,
        staffName: removed.name,
        positions: [workSegment(position, "09:00", "18:00")],
      }),
    ]);
    return store;
  };

  it("時間指定のくわしく表示で、選んでいる日の充足率を、在籍しているスタッフの勤務から求める", () => {
    const store = createFulfillmentStore();

    // 必要は1人×9時間。満たすのは山田の3時間だけで、削除済みのスタッフの勤務は数えない。
    expect(store.get(selectedDayFulfillmentViewAtom)?.percent).toBe(33);
  });

  it("勤務を編集すると充足率が変わり、必要人数のない日を選ぶと出さない", () => {
    const store = createFulfillmentStore();

    store.set(upsertShiftDraftAtom, draft({ positions: [workSegment(position, "09:00", "18:00")] }));
    expect(store.get(selectedDayFulfillmentViewAtom)?.percent).toBe(100);

    store.set(selectedDateAtom, nextDate);
    expect(store.get(selectedDayFulfillmentViewAtom)).toBeNull();
  });

  it("シンプル表示、スタッフ向けの確定シフト表示、定休日、パターン選択、日付選択では出さない", () => {
    const stores = [
      createFulfillmentStore({}, { detailMode: false }),
      createFulfillmentStore({ displayMode: "confirmed" }),
      createFulfillmentStore({ holidays: [date] }),
      createFulfillmentStore({ submissionPattern: shiftTypePattern }),
      createFulfillmentStore({ submissionPattern: dateOnlyPattern }),
    ];

    for (const store of stores) {
      expect(store.get(selectedDayFulfillmentViewAtom)).toBeNull();
    }
  });
});

describe("日別のスタッフの並び（dailySortedStaffsAtom）", () => {
  // スタッフのページで決めた並び順は、山田 → 佐藤 → 鈴木。3人とも提出済みで、希望は出していない。
  const first: StaffType = { ...staff, displayOrder: 0 };
  const second: StaffType = { ...secondStaff, isSubmitted: true, displayOrder: 1 };
  const third: StaffType = { id: "staff-3", name: "鈴木", isSubmitted: true, displayOrder: 2 };
  const shiftOf = (target: StaffType, targetDate: string, start: string, end: string): ShiftData =>
    draft({
      id: `shift-${target.id}-${targetDate}`,
      staffId: target.id,
      staffName: target.name,
      date: targetDate,
      positions: [workSegment(position, start, end)],
    });
  const createSortStore = (config: StoreConfig = {}) => {
    const store = createDetailStore({ staffs: [first, second, third], ...config });
    // 1日目は、山田が13時から、佐藤が9時から勤務。2日目は、鈴木だけが10時から勤務。
    store.set(replaceShiftDraftsAtom, [
      shiftOf(first, date, "13:00", "17:00"),
      shiftOf(second, date, "09:00", "12:00"),
      shiftOf(third, nextDate, "10:00", "14:00"),
    ]);
    return store;
  };
  const staffOrder = (store: ReturnType<typeof createSortStore>) =>
    store.get(dailySortedStaffsAtom).map((item) => item.id);

  it("「固定」では、勤務があっても決めた並び順のままにする。「勤務時間順」へ変えると、表示中の日の並びを勤務の早い順に決め直す", () => {
    const store = createSortStore();
    store.set(applyStaffSortModeAtom, "fixed");

    store.set(selectDateWithDailyStaffOrderAtom, date);
    expect(staffOrder(store)).toEqual([first.id, second.id, third.id]);

    store.set(applyStaffSortModeAtom, "workTime");
    expect(staffOrder(store)).toEqual([second.id, first.id, third.id]);

    store.set(applyStaffSortModeAtom, "fixed");
    expect(staffOrder(store)).toEqual([first.id, second.id, third.id]);
  });

  it("日付を選ぶ前に「勤務時間順」を受け取っていれば、日付を選んだ時点から勤務の早い順に並べる", () => {
    const store = createSortStore();

    store.set(applyStaffSortModeAtom, "workTime");
    store.set(selectDateWithDailyStaffOrderAtom, date);

    expect(store.get(selectedDateAtom)).toBe(date);
    expect(staffOrder(store)).toEqual([second.id, first.id, third.id]);
  });

  it("「勤務時間順」の並びは日付を選んだ時点で決め、勤務を編集しても行を動かさない。日付を選び直すと、その日の勤務で決め直す", () => {
    const store = createSortStore();
    store.set(applyStaffSortModeAtom, "workTime");
    store.set(selectDateWithDailyStaffOrderAtom, date);

    // いちばん上の佐藤の勤務を消しても、編集中の行は動かさない。
    store.set(clearShiftDraftPositionsAtom, { staffId: second.id, date });
    expect(staffOrder(store)).toEqual([second.id, first.id, third.id]);

    store.set(selectDateWithDailyStaffOrderAtom, nextDate);
    expect(store.get(selectedDateAtom)).toBe(nextDate);
    expect(staffOrder(store)).toEqual([third.id, first.id, second.id]);

    // 1日目へ戻ると、勤務のある山田が先になり、勤務のなくなった佐藤は決めた並び順で続く。
    store.set(selectDateWithDailyStaffOrderAtom, date);
    expect(staffOrder(store)).toEqual([first.id, second.id, third.id]);
  });

  it("並びを決めたあとで増えたスタッフは、決め直すまで末尾に出し、同じ日の並びを決め直すと、選んだ並び替えで並べる", () => {
    const store = createSortStore();
    store.set(applyStaffSortModeAtom, "workTime");
    store.set(selectDateWithDailyStaffOrderAtom, date);

    // 高橋は、1日目の9時から10時まで勤務。開始が同じ佐藤より、終了が早い。
    const fourth: StaffType = { id: "staff-4", name: "高橋", isSubmitted: true, displayOrder: 3 };
    store.set(shiftConfigAtom, { ...store.get(shiftConfigAtom), staffs: [first, second, third, fourth] });
    store.set(upsertShiftDraftAtom, shiftOf(fourth, date, "09:00", "10:00"));
    expect(staffOrder(store)).toEqual([second.id, first.id, third.id, fourth.id]);

    store.set(lockDailyStaffOrderAtom, date);
    expect(staffOrder(store)).toEqual([fourth.id, second.id, first.id, third.id]);
  });

  it("日付選択では、「勤務時間順」を受け取っても、勤務で行を動かさず、決めた並び順のままにする", () => {
    const store = createSortStore({ submissionPattern: dateOnlyPattern });

    store.set(applyStaffSortModeAtom, "workTime");
    store.set(selectDateWithDailyStaffOrderAtom, nextDate);

    expect(staffOrder(store)).toEqual([first.id, second.id, third.id]);
  });
});
