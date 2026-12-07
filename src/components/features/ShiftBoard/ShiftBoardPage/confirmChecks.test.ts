import { describe, expect, it } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import type { AssignmentWarning } from "@/src/domains/shift/assignmentWarnings";
import type { ShiftData } from "@/src/domains/shift/types";
import type { ConfirmationLabelContext, CurrentAssignment } from "./confirmationChanges";
import { buildRequestMismatchList, buildStaffingCheckList } from "./confirmChecks";

// 2026-11-23は月曜日。
const staffA = "staff-a" as Id<"staffs">;
const staffB = "staff-b" as Id<"staffs">;
const staffC = "staff-c" as Id<"staffs">;
const kitchenId = "kitchen" as Id<"positions">;
const hallId = "hall" as Id<"positions">;
const staffNameById = new Map<string, string>([
  [staffA, "アオキ"],
  [staffB, "イトウ"],
  [staffC, "ウエダ"],
]);
const timeContext: ConfirmationLabelContext = { pattern: { kind: "time" }, positionNameById: null };

const warning = (code: AssignmentWarning["code"], staffId: string, date: string): AssignmentWarning => ({
  code,
  staffId,
  date,
  message: "",
});
const shift = (staffId: string, date: string, overrides: Partial<ShiftData> = {}): ShiftData => ({
  id: `${staffId}-${date}`,
  staffId,
  staffName: staffNameById.get(staffId) ?? "",
  date,
  requestedTime: null,
  positions: [],
  ...overrides,
});
const work = (
  staffId: Id<"staffs">,
  date: string,
  startTime: string,
  endTime: string,
  overrides: Partial<CurrentAssignment> = {},
): CurrentAssignment => ({ staffId, date, startTime, endTime, positionId: hallId, ...overrides });

describe("buildRequestMismatchList", () => {
  it("人ごとにまとめ、人はいちばん早い日の順、同じ日は名前の順に並べ、日付は早い順にする", () => {
    const list = buildRequestMismatchList({
      warnings: [
        warning("OFF_REQUEST", staffA, "2026-11-24"),
        warning("OFF_REQUEST", staffC, "2026-11-23"),
        warning("OFF_REQUEST", staffB, "2026-11-23"),
        warning("OFF_REQUEST", staffC, "2026-11-25"),
      ],
      shifts: [],
      assignments: [],
      staffNameById,
      labelContext: timeContext,
      defaultPositionId: undefined,
    });

    expect(list.map((item) => [item.staffName, item.rows.map((row) => row.dateLabel)])).toEqual([
      ["イトウ", ["11/23(月)"]],
      ["ウエダ", ["11/23(月)", "11/25(水)"]],
      ["アオキ", ["11/24(火)"]],
    ]);
  });

  it("時間指定: 希望は休み、未提出、希望の時間で書き、勤務は変更後と同じ書き方にする", () => {
    const list = buildRequestMismatchList({
      warnings: [
        warning("OFF_REQUEST", staffA, "2026-11-23"),
        warning("NOT_SUBMITTED", staffB, "2026-11-23"),
        warning("OUTSIDE_REQUESTED_TIME", staffC, "2026-11-23"),
      ],
      shifts: [
        shift(staffC, "2026-11-23", {
          requestedTimes: [
            { start: "15:00", end: "21:00" },
            { start: "09:00", end: "12:00" },
          ],
        }),
      ],
      // アオキの勤務は、続いた2つの勤務に分けて持っている。
      assignments: [
        work(staffA, "2026-11-23", "10:00", "12:00"),
        work(staffA, "2026-11-23", "12:00", "15:00", { positionId: kitchenId }),
        work(staffB, "2026-11-23", "18:00", "26:00"),
        work(staffC, "2026-11-23", "08:00", "12:00"),
      ],
      staffNameById,
      labelContext: timeContext,
      defaultPositionId: undefined,
    });

    expect(list).toEqual([
      {
        staffId: staffA,
        staffName: "アオキ",
        rows: [{ date: "2026-11-23", dateLabel: "11/23(月)", requestLabel: "休み", workLabel: "10:00-15:00" }],
      },
      {
        staffId: staffB,
        staffName: "イトウ",
        rows: [{ date: "2026-11-23", dateLabel: "11/23(月)", requestLabel: "未提出", workLabel: "18:00-翌2:00" }],
      },
      {
        staffId: staffC,
        staffName: "ウエダ",
        rows: [
          {
            date: "2026-11-23",
            dateLabel: "11/23(月)",
            requestLabel: "09:00-12:00 / 15:00-21:00",
            workLabel: "08:00-12:00",
          },
        ],
      },
    ]);
  });

  it("「くわしく」でポジションが2つ以上ある店舗では、勤務にポジション名を添える", () => {
    const list = buildRequestMismatchList({
      warnings: [warning("OFF_REQUEST", staffA, "2026-11-23")],
      shifts: [],
      assignments: [work(staffA, "2026-11-23", "10:00", "15:00", { positionId: kitchenId })],
      staffNameById,
      labelContext: {
        pattern: { kind: "time" },
        positionNameById: new Map([
          [hallId, "ホール"],
          [kitchenId, "キッチン"],
        ]),
      },
      defaultPositionId: undefined,
    });

    expect(list[0]?.rows.map((row) => row.workLabel)).toEqual(["10:00-15:00 キッチン"]);
  });

  it("パターン選択: 希望も勤務も、勤務パターンの名前だけで書き、時間は書かない", () => {
    const options = [
      { id: "early", name: "早番", startTime: "09:00", endTime: "15:00" },
      { id: "late", name: "遅番", startTime: "15:00", endTime: "21:00" },
      { id: "night", name: "夜番", startTime: "18:00", endTime: "24:00" },
    ];
    const list = buildRequestMismatchList({
      warnings: [warning("OUTSIDE_REQUESTED_TIME", staffA, "2026-11-23")],
      shifts: [shift(staffA, "2026-11-23", { requestedShiftTypeOptionIds: ["night"] })],
      assignments: [
        work(staffA, "2026-11-23", "15:00", "21:00", { optionId: "late" }),
        work(staffA, "2026-11-23", "09:00", "15:00", { optionId: "early" }),
      ],
      staffNameById,
      labelContext: { pattern: { kind: "shiftType", options }, positionNameById: null },
      defaultPositionId: undefined,
    });

    expect(list[0]?.rows).toEqual([
      {
        date: "2026-11-23",
        dateLabel: "11/23(月)",
        requestLabel: "夜番",
        workLabel: "早番 / 遅番",
      },
    ]);
  });

  it("担当外のポジションの確認事項は、希望外の勤務に入れない", () => {
    const list = buildRequestMismatchList({
      warnings: [warning("POSITION_UNAVAILABLE", staffA, "2026-11-23")],
      shifts: [],
      assignments: [work(staffA, "2026-11-23", "10:00", "15:00")],
      staffNameById,
      labelContext: timeContext,
      defaultPositionId: undefined,
    });

    expect(list).toEqual([]);
  });
});

describe("buildStaffingCheckList", () => {
  const positions = [
    { id: "hall", name: "ホール" },
    { id: "kitchen", name: "キッチン" },
  ];

  it("日付の早い順に並べ、同じ日はポジションに関係なく時間の順にし、担当外のポジションを最後に置く", () => {
    const list = buildStaffingCheckList({
      shortagePeriods: [
        {
          date: "2026-11-24",
          positionId: "kitchen",
          scope: { kind: "time", start: "18:00", end: "20:00" },
          shortage: 1,
        },
        { date: "2026-11-23", positionId: "hall", scope: { kind: "time", start: "12:00", end: "13:00" }, shortage: 2 },
      ],
      newcomerOnlyPeriods: [
        { date: "2026-11-23", positionId: "hall", scope: { kind: "time", start: "09:00", end: "11:00" } },
      ],
      warnings: [
        { ...warning("POSITION_UNAVAILABLE", staffA, "2026-11-23"), positionNames: ["キッチン", "レジ"] },
        warning("OFF_REQUEST", staffB, "2026-11-23"),
      ],
      positions,
      staffNameById,
    });

    expect(list).toEqual([
      {
        key: "newcomer-2026-11-23-hall-09:00",
        date: "2026-11-23",
        dateLabel: "11/23(月)",
        label: "09:00〜11:00 ホール見習いのみ",
      },
      {
        key: "shortage-2026-11-23-hall-12:00",
        date: "2026-11-23",
        dateLabel: "11/23(月)",
        label: "12:00〜13:00 ホール2名不足",
      },
      {
        key: `unavailable-2026-11-23-${staffA}`,
        date: "2026-11-23",
        dateLabel: "11/23(月)",
        staffId: staffA,
        label: "アオキがキッチン・レジ（担当外）",
      },
      {
        key: "shortage-2026-11-24-kitchen-18:00",
        date: "2026-11-24",
        dateLabel: "11/24(火)",
        label: "18:00〜20:00 キッチン1名不足",
      },
    ]);
  });

  it("ポジションが1つだけの店舗では、ポジション名を省く", () => {
    const list = buildStaffingCheckList({
      shortagePeriods: [
        { date: "2026-11-23", positionId: "hall", scope: { kind: "time", start: "12:00", end: "13:00" }, shortage: 1 },
      ],
      newcomerOnlyPeriods: [{ date: "2026-11-23", positionId: "hall", scope: { kind: "allDay" } }],
      warnings: [],
      positions: [{ id: "hall", name: "ホール" }],
      staffNameById,
    });

    expect(list.map((item) => item.label)).toEqual(["見習いのみ", "12:00〜13:00 1名不足"]);
  });

  it("同じ日の時間帯は、ポジションの順でなく始まりの早い順にし、同じ始まりは終わりの早い順にする", () => {
    const list = buildStaffingCheckList({
      shortagePeriods: [
        { date: "2026-11-23", positionId: "hall", scope: { kind: "time", start: "11:00", end: "12:00" }, shortage: 1 },
        { date: "2026-11-23", positionId: "hall", scope: { kind: "time", start: "18:30", end: "21:30" }, shortage: 1 },
        {
          date: "2026-11-23",
          positionId: "kitchen",
          scope: { kind: "time", start: "06:00", end: "11:00" },
          shortage: 1,
        },
        {
          date: "2026-11-23",
          positionId: "kitchen",
          scope: { kind: "time", start: "11:00", end: "11:30" },
          shortage: 3,
        },
      ],
      newcomerOnlyPeriods: [
        { date: "2026-11-23", positionId: "hall", scope: { kind: "time", start: "13:30", end: "14:30" } },
      ],
      warnings: [],
      positions,
      staffNameById,
    });

    expect(list.map((item) => item.label)).toEqual([
      "06:00〜11:00 キッチン1名不足",
      "11:00〜11:30 キッチン3名不足",
      "11:00〜12:00 ホール1名不足",
      "13:30〜14:30 ホール見習いのみ",
      "18:30〜21:30 ホール1名不足",
    ]);
  });

  it("パターン選択は、ポジションの順でなく勤務パターンの並び順にする", () => {
    const list = buildStaffingCheckList({
      shortagePeriods: [
        { date: "2026-11-23", positionId: "hall", scope: { kind: "shiftType", optionId: "late" }, shortage: 1 },
        { date: "2026-11-23", positionId: "kitchen", scope: { kind: "shiftType", optionId: "early" }, shortage: 2 },
      ],
      newcomerOnlyPeriods: [
        { date: "2026-11-23", positionId: "hall", scope: { kind: "shiftType", optionId: "early" } },
      ],
      warnings: [],
      positions,
      options: [
        { id: "early", name: "早番" },
        { id: "late", name: "遅番" },
      ],
      staffNameById,
    });

    expect(list.map((item) => item.label)).toEqual([
      "早番 キッチン2名不足",
      "早番 ホール見習いのみ",
      "遅番 ホール1名不足",
    ]);
  });

  it("パターン選択は勤務パターンの名前で、日付選択は区切りを書かずに出す", () => {
    const list = buildStaffingCheckList({
      shortagePeriods: [
        { date: "2026-11-23", positionId: "hall", scope: { kind: "shiftType", optionId: "early" }, shortage: 1 },
        { date: "2026-11-23", positionId: "kitchen", scope: { kind: "shiftType", optionId: "removed" }, shortage: 1 },
        { date: "2026-11-24", positionId: "kitchen", scope: { kind: "allDay" }, shortage: 3 },
      ],
      newcomerOnlyPeriods: [],
      warnings: [],
      positions,
      options: [{ id: "early", name: "早番" }],
      staffNameById,
    });

    expect(list.map((item) => item.label)).toEqual([
      "早番 ホール1名不足",
      "勤務パターン キッチン1名不足",
      "キッチン3名不足",
    ]);
  });

  it("同じ日の同じポジションに2つの時間帯があっても、keyを重ねない", () => {
    const list = buildStaffingCheckList({
      shortagePeriods: [],
      newcomerOnlyPeriods: [
        { date: "2026-11-23", positionId: "hall", scope: { kind: "time", start: "09:00", end: "12:00" } },
        { date: "2026-11-23", positionId: "hall", scope: { kind: "time", start: "14:00", end: "18:00" } },
      ],
      warnings: [],
      positions,
      staffNameById,
    });

    expect(list.map((item) => item.key)).toEqual(["newcomer-2026-11-23-hall-09:00", "newcomer-2026-11-23-hall-14:00"]);
  });
});
