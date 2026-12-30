import { describe, expect, it } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { DEFAULT_POSITION, DELETED_POSITION_COLOR } from "@/src/domains/shift/constants";
import type { StaffType } from "@/src/domains/shift/types";
import type { ShiftBoardData } from "../types";
import { buildShiftData, toShiftFormPositions } from "./buildShiftData";

const date = "2026-05-21";
const secondDate = "2026-05-22";
const shopId = "shop1" as Id<"shops">;
const recruitmentId = "recruitment1" as Id<"recruitments">;
const staffId = "staff1" as Id<"staffs">;
const secondStaffId = "staff2" as Id<"staffs">;
const positionId = "position1" as Id<"positions">;
const secondPositionId = "position2" as Id<"positions">;
const missingPositionId = "missing-position" as Id<"positions">;

const staff: StaffType = { id: staffId, name: "田中 太郎", isSubmitted: true };
const secondStaff: StaffType = { id: secondStaffId, name: "鈴木 花子", isSubmitted: true };

const baseData: ShiftBoardData = {
  shopId,
  canWriteBusinessData: true,
  businessWriteBlockReason: null,
  recruitment: {
    _id: recruitmentId,
    periodStart: date,
    periodEnd: secondDate,
    deadline: "2026-05-18",
    shopClosedDates: [],
    status: "open",
    confirmedAt: null,
    reminderScheduledAt: null,
    lastReminderSentAt: null,
    draftSavedAt: null,
    draftAutoCreated: false,
  },
  submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
  staffs: [
    { _id: staffId, name: staff.name, isSubmitted: true, wasSubmittedAtDraft: false },
    { _id: secondStaffId, name: secondStaff.name, isSubmitted: true, wasSubmittedAtDraft: false },
  ],
  requestedSlots: [],
  requestedDates: [],
  shiftAssignments: [],
  positions: [
    { _id: positionId, name: "ホール", color: "#0d9488", isDefault: true },
    { _id: secondPositionId, name: "キッチン", color: "#f97316", isDefault: false },
  ],
  timeRange: { start: 5, end: 23, unit: 30, editableStartMinutes: 330, editableEndMinutes: 1350 },
};

type DataOverrides = Partial<Omit<ShiftBoardData, "recruitment">> & {
  recruitment?: Partial<ShiftBoardData["recruitment"]>;
};

const makeData = ({ recruitment, ...overrides }: DataOverrides = {}): ShiftBoardData => ({
  ...baseData,
  ...overrides,
  recruitment: { ...baseData.recruitment, ...recruitment },
});

describe("buildShiftData", () => {
  it("時間指定の複数希望を時刻順に並べ、希望全体のspanと各時間帯を保持する", () => {
    const shifts = buildShiftData(
      makeData({
        requestedSlots: [
          { staffId, date, startTime: "15:00", endTime: "18:00" },
          { staffId, date, startTime: "10:00", endTime: "12:00" },
        ],
      }),
      [staff],
      [date],
    );

    expect(shifts).toEqual([
      {
        id: `shift-${staffId}-${date}`,
        staffId,
        staffName: staff.name,
        date,
        requestedTime: { start: "10:00", end: "18:00" },
        requestedTimes: [
          { start: "10:00", end: "12:00" },
          { start: "15:00", end: "18:00" },
        ],
        requestedShiftTypeOptionIds: undefined,
        positions: [
          {
            id: `seg-${staffId}-${date}-0`,
            positionId,
            positionName: "ホール",
            color: "#0d9488",
            start: "10:00",
            end: "12:00",
          },
          {
            id: `seg-${staffId}-${date}-1`,
            positionId,
            positionName: "ホール",
            color: "#0d9488",
            start: "15:00",
            end: "18:00",
          },
        ],
      },
    ]);
  });

  it("日付選択の希望を編集可能範囲いっぱいの時間へ変換する", () => {
    const shifts = buildShiftData(
      makeData({
        submissionPattern: { kind: "dateOnly" },
        requestedDates: [{ staffId, date }],
      }),
      [staff],
      [date],
    );

    expect(shifts[0]).toMatchObject({
      requestedTime: { start: "05:30", end: "22:30" },
      requestedTimes: [{ start: "05:30", end: "22:30" }],
      positions: [
        {
          id: `seg-${staffId}-${date}`,
          start: "05:30",
          end: "22:30",
          positionId,
        },
      ],
    });
  });

  it("勤務パターン希望はoptionIdを優先し、旧データは時間一致するoptionIdへ復元する", () => {
    const shifts = buildShiftData(
      makeData({
        submissionPattern: {
          kind: "shiftType",
          options: [
            { id: "morning", name: "早番", startTime: "09:00", endTime: "13:00", sortOrder: 0 },
            { id: "late", name: "遅番", startTime: "17:00", endTime: "21:00", sortOrder: 1 },
          ],
        },
        requestedSlots: [
          { staffId, date, startTime: "17:00", endTime: "21:00", optionId: null },
          { staffId, date, startTime: "10:00", endTime: "14:00", optionId: "morning" },
        ],
      }),
      [staff],
      [date],
    );

    expect(shifts[0].requestedShiftTypeOptionIds).toEqual(["morning", "late"]);
    expect(shifts[0].requestedTimes).toEqual([
      { start: "10:00", end: "14:00" },
      { start: "17:00", end: "21:00" },
    ]);
    expect(shifts[0].positions.map(({ start, end, shiftTypeOptionId }) => ({ start, end, shiftTypeOptionId }))).toEqual(
      [
        { start: "10:00", end: "14:00", shiftTypeOptionId: "morning" },
        { start: "17:00", end: "21:00", shiftTypeOptionId: "late" },
      ],
    );
  });

  it("対応する勤務パターンがない旧希望は希望時間だけを保持し、誤った割当を生成しない", () => {
    const shifts = buildShiftData(
      makeData({
        submissionPattern: {
          kind: "shiftType",
          options: [{ id: "morning", name: "早番", startTime: "09:00", endTime: "13:00", sortOrder: 0 }],
        },
        requestedSlots: [{ staffId, date, startTime: "10:00", endTime: "15:00", optionId: null }],
      }),
      [staff],
      [date],
    );

    expect(shifts[0]).toMatchObject({
      requestedTime: { start: "10:00", end: "15:00" },
      requestedTimes: [{ start: "10:00", end: "15:00" }],
      requestedShiftTypeOptionIds: [],
      positions: [],
    });
  });

  it("店休日は希望や保存済み割当があっても空セルにする", () => {
    const shifts = buildShiftData(
      makeData({
        recruitment: { shopClosedDates: [date] },
        requestedSlots: [{ staffId, date, startTime: "10:00", endTime: "18:00" }],
        requestedDates: [{ staffId, date }],
        shiftAssignments: [{ staffId, date, startTime: "11:00", endTime: "17:00", positionId }],
      }),
      [staff],
      [date],
    );

    expect(shifts).toEqual([
      {
        id: `shift-${staffId}-${date}`,
        staffId,
        staffName: staff.name,
        date,
        requestedTime: null,
        positions: [],
      },
    ]);
  });

  it("保存済み割当を希望より優先し、入力順に依存せず時刻順で実ポジションへ変換する", () => {
    const shifts = buildShiftData(
      makeData({
        requestedSlots: [{ staffId, date, startTime: "10:00", endTime: "18:00" }],
        shiftAssignments: [
          { staffId, date, startTime: "15:00", endTime: "19:00", positionId: secondPositionId },
          { staffId, date, startTime: "09:00", endTime: "12:00", positionId },
        ],
      }),
      [staff],
      [date],
    );

    expect(shifts[0].requestedTime).toEqual({ start: "10:00", end: "18:00" });
    expect(shifts[0].positions).toEqual([
      {
        id: `seg-${staffId}-${date}-0`,
        positionId,
        positionName: "ホール",
        color: "#0d9488",
        start: "09:00",
        end: "12:00",
        shiftTypeOptionId: undefined,
      },
      {
        id: `seg-${staffId}-${date}-1`,
        positionId: secondPositionId,
        positionName: "キッチン",
        color: "#f97316",
        start: "15:00",
        end: "19:00",
        shiftTypeOptionId: undefined,
      },
    ]);
  });

  it("時間指定の保存済み割当は同じ実ポジションの完全隣接区間を一本で表示する", () => {
    const shifts = buildShiftData(
      makeData({
        shiftAssignments: [
          { staffId, date, startTime: "09:00", endTime: "14:00", positionId },
          { staffId, date, startTime: "08:30", endTime: "09:00", positionId },
        ],
      }),
      [staff],
      [date],
    );

    expect(shifts[0].positions).toEqual([
      {
        id: `seg-${staffId}-${date}-0`,
        positionId,
        positionName: "ホール",
        color: "#0d9488",
        start: "08:30",
        end: "14:00",
        shiftTypeOptionId: undefined,
      },
    ]);
  });

  it("時間指定でも空白・別ポジション・重複を正規化で隠さない", () => {
    const shifts = buildShiftData(
      makeData({
        shiftAssignments: [
          { staffId, date, startTime: "09:00", endTime: "11:00", positionId },
          { staffId, date, startTime: "12:00", endTime: "13:00", positionId },
          { staffId, date, startTime: "13:00", endTime: "14:00", positionId: secondPositionId },
          { staffId: secondStaffId, date, startTime: "09:00", endTime: "12:00", positionId },
          { staffId: secondStaffId, date, startTime: "11:00", endTime: "13:00", positionId },
          { staffId: secondStaffId, date, startTime: "13:00", endTime: "14:00", positionId },
        ],
      }),
      [staff, secondStaff],
      [date],
    );

    expect(shifts[0].positions).toHaveLength(3);
    expect(shifts[1].positions).toHaveLength(3);
  });

  it("保存済み勤務パターン割当もoptionIdを優先し、旧データは時間一致で復元する", () => {
    const shifts = buildShiftData(
      makeData({
        submissionPattern: {
          kind: "shiftType",
          options: [
            { id: "morning", name: "早番", startTime: "09:00", endTime: "13:00", sortOrder: 0 },
            { id: "late", name: "遅番", startTime: "17:00", endTime: "21:00", sortOrder: 1 },
          ],
        },
        shiftAssignments: [
          { staffId, date, startTime: "17:00", endTime: "21:00", positionId, optionId: "late" },
          { staffId, date, startTime: "09:00", endTime: "13:00", positionId, optionId: null },
        ],
      }),
      [staff],
      [date],
    );

    expect(shifts[0].positions.map((position) => position.shiftTypeOptionId)).toEqual(["morning", "late"]);
  });

  it("一覧にないpositionIdの割当は現在のデフォルトポジションへフォールバックする", () => {
    const shifts = buildShiftData(
      makeData({
        positions: [
          { _id: secondPositionId, name: "キッチン", color: "#f97316", isDefault: false },
          { _id: positionId, name: "ホール", color: "#0d9488", isDefault: true },
        ],
        shiftAssignments: [{ staffId, date, startTime: "10:00", endTime: "18:00", positionId: missingPositionId }],
      }),
      [staff],
      [date],
    );

    expect(shifts[0].positions[0]).toMatchObject({
      positionId,
      positionName: "ホール",
      color: "#0d9488",
    });
  });

  it("一覧に既定のない店舗（サーバーが「シフト」を外して返した店舗）では、仮のIDのまま、1つ目のポジションの名前と色で表示する", () => {
    const shifts = buildShiftData(
      makeData({
        positions: [
          { _id: positionId, name: "勤務", color: "#14b8a6", isDefault: false },
          { _id: secondPositionId, name: "キッチン", color: "#f97316", isDefault: false },
        ],
        shiftAssignments: [{ staffId, date, startTime: "10:00", endTime: "18:00", positionId: missingPositionId }],
      }),
      [staff],
      [date],
    );

    // 保存ではポジションを付けずに送るため、IDは仮のIDのまま持つ。
    expect(shifts[0].positions[0]).toMatchObject({
      positionId: DEFAULT_POSITION.id,
      positionName: "勤務",
      color: "#14b8a6",
    });
  });

  it("一覧にないpositionと実デフォルトの隣接区間は異なる保存IDとして統合しない", () => {
    const shifts = buildShiftData(
      makeData({
        shiftAssignments: [
          { staffId, date, startTime: "09:00", endTime: "12:00", positionId: missingPositionId },
          { staffId, date, startTime: "12:00", endTime: "15:00", positionId },
        ],
      }),
      [staff],
      [date],
    );

    expect(
      shifts[0].positions.map(({ positionId: displayedPositionId, start, end }) => ({
        positionId: displayedPositionId,
        start,
        end,
      })),
    ).toEqual([
      { positionId, start: "09:00", end: "12:00" },
      { positionId, start: "12:00", end: "15:00" },
    ]);
  });

  it("削除したあとも勤務が使っているポジションの割当は、IDを保ち、名前を「（削除済み）」付きにして灰色で表示する。有効なポジションの割当の色は変えない", () => {
    const washPositionId = "position-wash" as Id<"positions">;
    const shifts = buildShiftData(
      makeData({
        positions: [
          ...baseData.positions,
          { _id: washPositionId, name: "洗い場", color: "#a78bfa", isDefault: false, isDeleted: true },
        ],
        shiftAssignments: [
          { staffId, date, startTime: "09:00", endTime: "12:00", positionId: washPositionId },
          { staffId, date, startTime: "12:00", endTime: "15:00", positionId },
        ],
      }),
      [staff],
      [date],
    );

    expect(
      shifts[0].positions.map(({ positionId: displayedPositionId, positionName, color, start, end }) => ({
        positionId: displayedPositionId,
        positionName,
        color,
        start,
        end,
      })),
    ).toEqual([
      {
        positionId: washPositionId,
        positionName: "洗い場（削除済み）",
        color: DELETED_POSITION_COLOR,
        start: "09:00",
        end: "12:00",
      },
      { positionId, positionName: "ホール", color: "#0d9488", start: "12:00", end: "15:00" },
    ]);
  });

  it("ポジション定義が空でも標準ポジションで希望を表示する", () => {
    const shifts = buildShiftData(
      makeData({
        positions: [],
        requestedSlots: [{ staffId, date, startTime: "10:00", endTime: "18:00" }],
      }),
      [staff],
      [date],
    );

    expect(shifts[0].positions[0]).toMatchObject({
      positionId: DEFAULT_POSITION.id,
      positionName: DEFAULT_POSITION.name,
      color: DEFAULT_POSITION.color,
    });
  });

  it("下書き保存後は保存時提出済みの新しい希望を自動反映せず、保存時未提出なら反映する", () => {
    const shifts = buildShiftData(
      makeData({
        recruitment: { draftSavedAt: 1_000 },
        staffs: [
          { _id: staffId, name: staff.name, isSubmitted: true, wasSubmittedAtDraft: true },
          { _id: secondStaffId, name: secondStaff.name, isSubmitted: true, wasSubmittedAtDraft: false },
        ],
        requestedSlots: [
          { staffId, date, startTime: "10:00", endTime: "18:00" },
          { staffId: secondStaffId, date, startTime: "11:00", endTime: "17:00" },
        ],
      }),
      [staff, secondStaff],
      [date],
    );

    expect(shifts[0]).toMatchObject({
      staffId,
      requestedTime: { start: "10:00", end: "18:00" },
      positions: [],
    });
    expect(shifts[1]).toMatchObject({
      staffId: secondStaffId,
      requestedTime: { start: "11:00", end: "17:00" },
      positions: [{ start: "11:00", end: "17:00" }],
    });
  });

  it("希望も割当もない場合は空のシフトを生成する", () => {
    const shifts = buildShiftData(makeData(), [staff], [date]);

    expect(shifts).toEqual([
      {
        id: `shift-${staffId}-${date}`,
        staffId,
        staffName: staff.name,
        date,
        requestedTime: null,
        requestedTimes: undefined,
        requestedShiftTypeOptionIds: undefined,
        positions: [],
      },
    ]);
  });

  it("希望と割当を別staffや別日付のセルへ混入させない", () => {
    const shifts = buildShiftData(
      makeData({
        requestedSlots: [{ staffId, date, startTime: "10:00", endTime: "18:00" }],
        shiftAssignments: [{ staffId, date, startTime: "11:00", endTime: "17:00", positionId }],
      }),
      [staff, secondStaff],
      [date, secondDate],
    );

    expect(
      shifts.map((shift) => ({
        staffId: shift.staffId,
        date: shift.date,
        requestedTime: shift.requestedTime,
        positions: shift.positions.map(({ start, end }) => ({ start, end })),
      })),
    ).toEqual([
      {
        staffId,
        date,
        requestedTime: { start: "10:00", end: "18:00" },
        positions: [{ start: "11:00", end: "17:00" }],
      },
      { staffId, date: secondDate, requestedTime: null, positions: [] },
      { staffId: secondStaffId, date, requestedTime: null, positions: [] },
      { staffId: secondStaffId, date: secondDate, requestedTime: null, positions: [] },
    ]);
  });

  it("staffとdateの指定順で全セルを決定的に生成する", () => {
    const shifts = buildShiftData(makeData(), [secondStaff, staff], [secondDate, date]);

    expect(shifts.map((shift) => shift.id)).toEqual([
      `shift-${secondStaffId}-${secondDate}`,
      `shift-${secondStaffId}-${date}`,
      `shift-${staffId}-${secondDate}`,
      `shift-${staffId}-${date}`,
    ]);
    expect(buildShiftData(makeData(), [], [date])).toEqual([]);
    expect(buildShiftData(makeData(), [staff], [])).toEqual([]);
  });
});

describe("buildShiftData: 保存済みの休憩", () => {
  it("保存済みの勤務の休憩を読み込む", () => {
    const shifts = buildShiftData(
      makeData({
        shiftAssignments: [
          {
            staffId,
            date,
            startTime: "10:00",
            endTime: "18:00",
            positionId,
            breaks: [
              { startTime: "15:00", endTime: "15:15" },
              { startTime: "12:00", endTime: "13:00" },
            ],
          },
        ],
      }),
      [staff],
      [date],
    );

    expect(shifts).toEqual([
      {
        id: `shift-${staffId}-${date}`,
        staffId,
        staffName: staff.name,
        date,
        requestedTime: null,
        requestedTimes: undefined,
        requestedShiftTypeOptionIds: undefined,
        positions: [
          {
            id: `seg-${staffId}-${date}-0`,
            positionId,
            positionName: "ホール",
            color: "#0d9488",
            start: "10:00",
            end: "18:00",
            shiftTypeOptionId: undefined,
          },
        ],
        breaks: [
          { start: "12:00", end: "13:00" },
          { start: "15:00", end: "15:15" },
        ],
      },
    ]);
  });

  it("同じ日に勤務が複数ある場合は、それぞれの休憩をその日の休憩として開始順にまとめる", () => {
    const shifts = buildShiftData(
      makeData({
        shiftAssignments: [
          {
            staffId,
            date,
            startTime: "15:00",
            endTime: "19:00",
            positionId: secondPositionId,
            breaks: [{ startTime: "17:00", endTime: "17:15" }],
          },
          {
            staffId,
            date,
            startTime: "09:00",
            endTime: "13:00",
            positionId,
            breaks: [{ startTime: "11:00", endTime: "11:30" }],
          },
        ],
      }),
      [staff],
      [date],
    );

    expect(shifts.map((shift) => shift.breaks)).toEqual([
      [
        { start: "11:00", end: "11:30" },
        { start: "17:00", end: "17:15" },
      ],
    ]);
  });

  it("時間指定で隣り合う保存済みの勤務を一本で表示しても、休憩を落とさない", () => {
    const shifts = buildShiftData(
      makeData({
        shiftAssignments: [
          {
            staffId,
            date,
            startTime: "14:00",
            endTime: "18:00",
            positionId,
            breaks: [{ startTime: "16:00", endTime: "16:15" }],
          },
          {
            staffId,
            date,
            startTime: "09:00",
            endTime: "14:00",
            positionId,
            breaks: [{ startTime: "12:00", endTime: "13:00" }],
          },
        ],
      }),
      [staff],
      [date],
    );

    expect(shifts.map((shift) => shift.positions.map((position) => [position.start, position.end]))).toEqual([
      [["09:00", "18:00"]],
    ]);
    expect(shifts.map((shift) => shift.breaks)).toEqual([
      [
        { start: "12:00", end: "13:00" },
        { start: "16:00", end: "16:15" },
      ],
    ]);
  });

  it("店休日は、保存済みの勤務に休憩があっても空セルにする", () => {
    const shifts = buildShiftData(
      makeData({
        recruitment: { shopClosedDates: [date] },
        shiftAssignments: [
          {
            staffId,
            date,
            startTime: "10:00",
            endTime: "18:00",
            positionId,
            breaks: [{ startTime: "12:00", endTime: "13:00" }],
          },
        ],
      }),
      [staff],
      [date],
    );

    expect(shifts).toStrictEqual([
      {
        id: `shift-${staffId}-${date}`,
        staffId,
        staffName: staff.name,
        date,
        requestedTime: null,
        positions: [],
      },
    ]);
  });

  it("休憩のない保存済みの勤務には、休憩の項目を足さない", () => {
    const shifts = buildShiftData(
      makeData({
        shiftAssignments: [{ staffId, date, startTime: "10:00", endTime: "18:00", positionId, breaks: [] }],
      }),
      [staff],
      [date],
    );

    expect(shifts).toHaveLength(1);
    expect(shifts[0].positions).toHaveLength(1);
    expect(Object.hasOwn(shifts[0], "breaks")).toBe(false);
  });
});

describe("buildShiftData: 休憩を扱わない提出方法", () => {
  it.each([
    [
      "パターン選択",
      {
        kind: "shiftType",
        options: [{ id: "early", name: "早番", startTime: "09:00", endTime: "17:00", sortOrder: 0 }],
      },
      { startTime: "09:00", endTime: "17:00", optionId: "early" },
    ],
    ["日付選択", { kind: "dateOnly" }, { startTime: "09:00", endTime: "22:00" }],
  ] satisfies Array<
    [string, ShiftBoardData["submissionPattern"], { startTime: string; endTime: string; optionId?: string }]
  >)("%sは、保存済みの勤務に休憩が残っていても読み込まず、勤務だけを読み込む", (_label, submissionPattern, time) => {
    const shifts = buildShiftData(
      makeData({
        submissionPattern,
        shiftAssignments: [
          {
            staffId,
            date,
            ...time,
            positionId,
            breaks: [{ startTime: "12:00", endTime: "13:00" }],
          },
        ],
      }),
      [staff],
      [date],
    );

    expect(shifts).toHaveLength(1);
    expect(shifts[0].positions.map((position) => position.positionId)).toEqual([positionId]);
    expect(Object.hasOwn(shifts[0], "breaks")).toBe(false);
  });
});

describe("buildShiftData: 希望から勤務の候補を作らない（くわしく）", () => {
  const shiftTypePattern: ShiftBoardData["submissionPattern"] = {
    kind: "shiftType",
    options: [{ id: "early", name: "早番", startTime: "09:00", endTime: "17:00", sortOrder: 0 }],
  };
  const withoutCandidates = { createsRequestCandidates: false };

  it.each([
    ["時間指定", makeData({ requestedSlots: [{ staffId, date, startTime: "10:00", endTime: "18:00" }] })],
    [
      "パターン選択",
      makeData({
        submissionPattern: shiftTypePattern,
        requestedSlots: [{ staffId, date, startTime: "09:00", endTime: "17:00", optionId: "early" }],
      }),
    ],
    ["日付選択", makeData({ submissionPattern: { kind: "dateOnly" }, requestedDates: [{ staffId, date }] })],
  ])("%sの希望は、勤務にせず希望の時間だけを持つ", (_label, data) => {
    const shifts = buildShiftData(data, [staff], [date], withoutCandidates);

    expect(shifts).toHaveLength(1);
    expect(shifts[0].positions).toEqual([]);
    expect(shifts[0].requestedTime).not.toBeNull();
    expect(Object.hasOwn(shifts[0], "breaks")).toBe(false);
  });

  it("保存済みの勤務は、そのポジションで読み込む", () => {
    const shifts = buildShiftData(
      makeData({
        requestedSlots: [{ staffId, date, startTime: "10:00", endTime: "18:00" }],
        shiftAssignments: [{ staffId, date, startTime: "11:00", endTime: "17:00", positionId: secondPositionId }],
      }),
      [staff],
      [date],
      withoutCandidates,
    );

    expect(shifts[0].positions).toMatchObject([{ positionId: secondPositionId, start: "11:00", end: "17:00" }]);
  });

  it("指定しない場合は、今までどおり希望から既定のポジションで候補を作る", () => {
    const shifts = buildShiftData(
      makeData({ requestedSlots: [{ staffId, date, startTime: "10:00", endTime: "18:00" }] }),
      [staff],
      [date],
    );

    expect(shifts[0].positions).toMatchObject([{ positionId, start: "10:00", end: "18:00" }]);
    expect(Object.hasOwn(shifts[0], "breaks")).toBe(false);
  });
});

describe("toShiftFormPositions", () => {
  it("削除したあとも勤務が使っているポジションだけ、名前に「（削除済み）」を付けて灰色にし、印と元の名前を残す。ほかのポジションは名前も色も変えない", () => {
    expect(
      toShiftFormPositions([
        { _id: positionId, name: "ホール", color: "#0d9488", isDefault: true },
        { _id: secondPositionId, name: "洗い場", color: "#a78bfa", isDefault: false, isDeleted: true },
      ]),
    ).toEqual([
      { id: positionId, name: "ホール", color: "#0d9488", isDefault: true },
      {
        id: secondPositionId,
        name: "洗い場（削除済み）",
        color: DELETED_POSITION_COLOR,
        isDefault: false,
        isDeleted: true,
        // 日付選択とパターン選択のピルが、打ち消し線を引いて出す名前。
        originalName: "洗い場",
      },
    ]);
  });
});
