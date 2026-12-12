import { describe, expect, it } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import type { ShiftAssignmentCore } from "@/convex/_lib/shiftAssignmentValidators";
import {
  buildConfirmationSnapshotSignature,
  confirmationSnapshotMatchesAssignments,
} from "@/convex/notification/confirmationSnapshots";
import {
  buildBaselineFromSentAssignments,
  buildConfirmationChangeList,
  type ConfirmationBaseline,
  type ConfirmationLabelContext,
  type CurrentAssignment,
  computeConfirmationChanges,
  formatConfirmationAssignments,
  intersectConfirmationChanges,
} from "./confirmationChanges";

const TANAKA = "tanaka" as Id<"staffs">;
const SATO = "sato" as Id<"staffs">;
const SUZUKI = "suzuki" as Id<"staffs">;
const HALL = "hall" as Id<"positions">;
const KITCHEN = "kitchen" as Id<"positions">;

const work = (date: string, startTime: string, endTime: string, extra: Partial<ShiftAssignmentCore> = {}) => ({
  date,
  startTime,
  endTime,
  positionId: HALL,
  ...extra,
});

const current = (staffId: Id<"staffs">, assignment: ReturnType<typeof work>): CurrentAssignment => ({
  staffId,
  ...assignment,
});

const record = (staffId: Id<"staffs">, assignments: ShiftAssignmentCore[], isComparable = true) => ({
  staffId,
  assignments,
  isComparable,
});

const TIME_CONTEXT: ConfirmationLabelContext = { pattern: { kind: "time" }, positionNameById: null };

describe("computeConfirmationChanges", () => {
  it("前回通知した内容から変わった人と日だけを出し、変わっていない日は出さない", () => {
    const baseline: Pick<ConfirmationBaseline, "staffs"> = {
      staffs: [
        record(TANAKA, [work("2026-12-11", "10:00", "15:00"), work("2026-12-12", "10:00", "15:00")]),
        record(SATO, [work("2026-12-12", "17:00", "22:00")]),
      ],
    };

    const result = computeConfirmationChanges({
      baseline,
      staffIds: [TANAKA, SATO],
      currentAssignments: [
        current(TANAKA, work("2026-12-12", "10:00", "15:00")),
        current(SATO, work("2026-12-11", "10:00", "15:00")),
        current(SATO, work("2026-12-12", "18:00", "22:00")),
      ],
      submissionPatternKind: "time",
      defaultPositionId: HALL,
    });

    expect(result.staffChanges).toEqual([
      { staffId: TANAKA, dates: [{ date: "2026-12-11", before: [work("2026-12-11", "10:00", "15:00")], after: [] }] },
      {
        staffId: SATO,
        dates: [
          { date: "2026-12-11", before: [], after: [work("2026-12-11", "10:00", "15:00")] },
          {
            date: "2026-12-12",
            before: [work("2026-12-12", "17:00", "22:00")],
            after: [work("2026-12-12", "18:00", "22:00")],
          },
        ],
      },
    ]);
    expect([...result.changedDates]).toEqual(["2026-12-11", "2026-12-12"]);
    expect([...(result.changedStaffIdsByDate.get("2026-12-11") ?? [])]).toEqual([TANAKA, SATO]);
    expect([...(result.changedStaffIdsByDate.get("2026-12-12") ?? [])]).toEqual([SATO]);
    expect(result.unrecordedStaffIds).toEqual([]);
  });

  it("時間指定で、続いた勤務の分け方だけが違うものは変わったとみなさない", () => {
    const result = computeConfirmationChanges({
      baseline: { staffs: [record(TANAKA, [work("2026-12-11", "10:00", "15:00")])] },
      staffIds: [TANAKA],
      currentAssignments: [
        current(TANAKA, work("2026-12-11", "10:00", "12:00")),
        current(TANAKA, work("2026-12-11", "12:00", "15:00")),
      ],
      submissionPatternKind: "time",
      defaultPositionId: HALL,
    });

    expect(result.staffChanges).toEqual([]);
  });

  it("休憩だけを変えた日は、確定通知に休憩を書かないため、変わったとみなさない", () => {
    const result = computeConfirmationChanges({
      baseline: {
        staffs: [
          record(TANAKA, [
            work("2026-12-11", "10:00", "15:00", { breaks: [{ startTime: "12:00", endTime: "12:30" }] }),
          ]),
        ],
      },
      staffIds: [TANAKA],
      currentAssignments: [
        current(TANAKA, work("2026-12-11", "10:00", "15:00", { breaks: [{ startTime: "13:00", endTime: "13:30" }] })),
      ],
      submissionPatternKind: "time",
      defaultPositionId: HALL,
    });

    expect(result.staffChanges).toEqual([]);
    expect(result.unrecordedStaffIds).toEqual([]);
  });

  it("ポジションだけを変えた日は、確定通知にポジション名を書かないため、変わったとみなさない", () => {
    const result = computeConfirmationChanges({
      baseline: { staffs: [record(TANAKA, [work("2026-12-11", "10:00", "15:00")])] },
      staffIds: [TANAKA],
      currentAssignments: [current(TANAKA, work("2026-12-11", "10:00", "15:00", { positionId: KITCHEN }))],
      submissionPatternKind: "time",
      defaultPositionId: HALL,
    });

    expect(result.staffChanges).toEqual([]);
    expect(result.changedStaffIdsByDate.size).toBe(0);
    expect(result.unrecordedStaffIds).toEqual([]);
  });

  it("時間指定で、ポジションが違う続いた勤務に分けただけの日は、確定通知の時間が変わらないため、変わったとみなさない", () => {
    const result = computeConfirmationChanges({
      baseline: { staffs: [record(TANAKA, [work("2026-12-11", "10:00", "18:00")])] },
      staffIds: [TANAKA],
      currentAssignments: [
        current(TANAKA, work("2026-12-11", "10:00", "14:00")),
        current(TANAKA, work("2026-12-11", "14:00", "18:00", { positionId: KITCHEN })),
      ],
      submissionPatternKind: "time",
      defaultPositionId: HALL,
    });

    expect(result.staffChanges).toEqual([]);
  });

  it("ポジションと時刻を変えた日は、変更前と変更後をポジションを付けたまま出す", () => {
    const result = computeConfirmationChanges({
      baseline: { staffs: [record(TANAKA, [work("2026-12-11", "10:00", "15:00")])] },
      staffIds: [TANAKA],
      currentAssignments: [current(TANAKA, work("2026-12-11", "10:00", "16:00", { positionId: KITCHEN }))],
      submissionPatternKind: "time",
      defaultPositionId: HALL,
    });

    expect(result.staffChanges).toEqual([
      {
        staffId: TANAKA,
        dates: [
          {
            date: "2026-12-11",
            before: [work("2026-12-11", "10:00", "15:00")],
            after: [work("2026-12-11", "10:00", "16:00", { positionId: KITCHEN })],
          },
        ],
      },
    ]);
  });

  it("ポジションのない勤務は、既定のポジションの勤務として比べる", () => {
    const result = computeConfirmationChanges({
      baseline: { staffs: [record(TANAKA, [work("2026-12-11", "10:00", "15:00")])] },
      staffIds: [TANAKA],
      currentAssignments: [{ staffId: TANAKA, date: "2026-12-11", startTime: "10:00", endTime: "15:00" }],
      submissionPatternKind: "time",
      defaultPositionId: HALL,
    });

    expect(result.staffChanges).toEqual([]);
  });

  it("前回の通知の記録がない人は、勤務があれば休みからの変更として出し、勤務がなければ記録のない人として出す", () => {
    const result = computeConfirmationChanges({
      baseline: { staffs: [] },
      staffIds: [TANAKA, SATO],
      currentAssignments: [current(TANAKA, work("2026-12-11", "10:00", "15:00"))],
      submissionPatternKind: "time",
      defaultPositionId: HALL,
    });

    expect(result.staffChanges).toEqual([
      { staffId: TANAKA, dates: [{ date: "2026-12-11", before: [], after: [work("2026-12-11", "10:00", "15:00")] }] },
    ]);
    expect(result.unrecordedStaffIds).toEqual([SATO]);
  });

  it("記録が壊れている人は、日ごとの変更を出さず、記録のない人として出す", () => {
    const result = computeConfirmationChanges({
      baseline: { staffs: [record(TANAKA, [], false)] },
      staffIds: [TANAKA],
      currentAssignments: [current(TANAKA, work("2026-12-11", "10:00", "15:00"))],
      submissionPatternKind: "time",
      defaultPositionId: HALL,
    });

    expect(result.staffChanges).toEqual([]);
    expect(result.unrecordedStaffIds).toEqual([TANAKA]);
  });

  it("渡したスタッフ以外の勤務は比べない", () => {
    const result = computeConfirmationChanges({
      baseline: { staffs: [record(TANAKA, [])] },
      staffIds: [TANAKA],
      currentAssignments: [current(SUZUKI, work("2026-12-11", "10:00", "15:00"))],
      submissionPatternKind: "time",
      defaultPositionId: HALL,
    });

    expect(result.staffChanges).toEqual([]);
    expect(result.unrecordedStaffIds).toEqual([]);
  });

  it("変わった人は、再通知の対象を決めるサーバーの判定と同じになる", () => {
    const sent = [
      work("2026-12-11", "10:00", "15:00", { breaks: [{ startTime: "12:00", endTime: "12:30" }] }),
      work("2026-12-12", "09:00", "12:00"),
      work("2026-12-12", "12:00", "17:00", { positionId: KITCHEN }),
    ];
    const cases: ShiftAssignmentCore[][] = [
      sent,
      [sent[0], sent[2], sent[1]],
      [work("2026-12-11", "10:00", "12:00", { breaks: [{ startTime: "12:00", endTime: "12:30" }] }), sent[1], sent[2]],
      [work("2026-12-11", "10:00", "15:00", { breaks: [{ startTime: "13:00", endTime: "13:30" }] }), sent[1], sent[2]],
      [work("2026-12-11", "10:00", "15:00"), sent[1], sent[2]],
      [sent[0], work("2026-12-12", "09:00", "17:00")],
      [sent[0], work("2026-12-12", "09:00", "17:00", { positionId: KITCHEN })],
      [sent[0], work("2026-12-12", "09:00", "12:00", { positionId: KITCHEN }), sent[2]],
      [sent[0], work("2026-12-12", "09:00", "13:00"), work("2026-12-12", "13:00", "17:00", { positionId: KITCHEN })],
      [sent[0], work("2026-12-12", "09:00", "12:00"), work("2026-12-12", "13:00", "17:00", { positionId: KITCHEN })],
      [sent[1], sent[2]],
      [],
    ];
    for (const assignments of cases) {
      const result = computeConfirmationChanges({
        baseline: { staffs: [record(TANAKA, sent)] },
        staffIds: [TANAKA],
        currentAssignments: assignments.map((assignment) => ({ staffId: TANAKA, ...assignment })),
        submissionPatternKind: "time",
        defaultPositionId: HALL,
      });
      const serverSaysChanged = !confirmationSnapshotMatchesAssignments(
        { assignments: sent, signature: buildConfirmationSnapshotSignature(sent) },
        assignments,
        true,
      );

      expect(result.staffChanges.length > 0).toBe(serverSaysChanged);
    }
  });
});

describe("computeConfirmationChanges（パターン選択と日付選択）", () => {
  const expectSameAsServer = (
    kind: "shiftType" | "dateOnly",
    sent: ShiftAssignmentCore[],
    cases: ShiftAssignmentCore[][],
  ) => {
    for (const assignments of cases) {
      const result = computeConfirmationChanges({
        baseline: { staffs: [record(TANAKA, sent)] },
        staffIds: [TANAKA],
        currentAssignments: assignments.map((assignment) => ({ staffId: TANAKA, ...assignment })),
        submissionPatternKind: kind,
        defaultPositionId: HALL,
      });
      const serverSaysChanged = !confirmationSnapshotMatchesAssignments(
        { assignments: sent, signature: buildConfirmationSnapshotSignature(sent) },
        assignments,
        false,
      );

      expect(result.staffChanges.length > 0).toBe(serverSaysChanged);
    }
  };

  it("パターン選択で変わった人は、再通知の対象を決めるサーバーの判定と同じになる", () => {
    const sent = [
      work("2026-12-11", "09:00", "15:00", { optionId: "early" }),
      work("2026-12-12", "15:00", "22:00", { optionId: "late" }),
    ];

    expectSameAsServer("shiftType", sent, [
      sent,
      [sent[1], sent[0]],
      [work("2026-12-11", "15:00", "22:00", { optionId: "late" }), sent[1]],
      [sent[0], work("2026-12-12", "15:00", "22:00", { optionId: "late", positionId: KITCHEN })],
      [sent[0]],
      [...sent, work("2026-12-13", "09:00", "15:00", { optionId: "early" })],
    ]);
  });

  it("日付選択で変わった人は、再通知の対象を決めるサーバーの判定と同じになる", () => {
    const sent = [work("2026-12-11", "09:00", "22:00"), work("2026-12-12", "09:00", "22:00")];

    expectSameAsServer("dateOnly", sent, [
      sent,
      [sent[1], sent[0]],
      [sent[0]],
      [sent[0], work("2026-12-12", "09:00", "22:00", { positionId: KITCHEN })],
      [...sent, work("2026-12-13", "09:00", "22:00")],
    ]);
  });

  it("日ごとに比べ、変わった日だけを出す", () => {
    const result = computeConfirmationChanges({
      baseline: {
        staffs: [
          record(TANAKA, [
            work("2026-12-11", "09:00", "15:00", { optionId: "early" }),
            work("2026-12-12", "09:00", "15:00", { optionId: "early" }),
          ]),
        ],
      },
      staffIds: [TANAKA],
      currentAssignments: [
        current(TANAKA, work("2026-12-11", "09:00", "15:00", { optionId: "early" })),
        current(TANAKA, work("2026-12-12", "15:00", "22:00", { optionId: "late" })),
      ],
      submissionPatternKind: "shiftType",
      defaultPositionId: HALL,
    });

    expect(result.staffChanges).toEqual([
      {
        staffId: TANAKA,
        dates: [
          {
            date: "2026-12-12",
            before: [work("2026-12-12", "09:00", "15:00", { optionId: "early" })],
            after: [work("2026-12-12", "15:00", "22:00", { optionId: "late" })],
          },
        ],
      },
    ]);
  });
});

describe("intersectConfirmationChanges", () => {
  it("通知した直後は、前回通知した内容の記録が古くても、送った内容と同じ勤務を変わったとみなさない", () => {
    const staleBaseline: Pick<ConfirmationBaseline, "staffs"> = {
      staffs: [record(TANAKA, [work("2026-12-11", "10:00", "15:00")])],
    };
    const sentAssignments = [current(TANAKA, work("2026-12-11", "12:00", "17:00"))];
    const params = {
      staffIds: [TANAKA, SATO],
      submissionPatternKind: "time" as const,
      defaultPositionId: HALL,
    };
    const sentBaseline = buildBaselineFromSentAssignments(params.staffIds, sentAssignments, HALL);

    const afterSend = intersectConfirmationChanges(
      computeConfirmationChanges({ ...params, baseline: staleBaseline, currentAssignments: sentAssignments }),
      computeConfirmationChanges({ ...params, baseline: sentBaseline, currentAssignments: sentAssignments }),
    );
    // 送ったあとで佐藤さんに勤務を入れると、佐藤さんだけが変わった人になる。
    const editedAssignments = [...sentAssignments, current(SATO, work("2026-12-12", "10:00", "15:00"))];
    const afterEdit = intersectConfirmationChanges(
      computeConfirmationChanges({ ...params, baseline: staleBaseline, currentAssignments: editedAssignments }),
      computeConfirmationChanges({ ...params, baseline: sentBaseline, currentAssignments: editedAssignments }),
    );

    expect(afterSend.staffChanges).toEqual([]);
    expect(afterSend.unrecordedStaffIds).toEqual([]);
    expect(afterEdit.staffChanges.map((change) => change.staffId)).toEqual([SATO]);
    expect([...afterEdit.changedDates]).toEqual(["2026-12-12"]);
  });
});

describe("formatConfirmationAssignments", () => {
  it("勤務がない日は「休み」と書く", () => {
    expect(formatConfirmationAssignments([], TIME_CONTEXT)).toBe("休み");
  });

  it("時間指定は確定通知と同じ時刻の書き方にし、確定通知と同じく休憩は書かない", () => {
    expect(
      formatConfirmationAssignments(
        [
          work("2026-12-11", "18:00", "26:00"),
          work("2026-12-11", "10:00", "15:00", { breaks: [{ startTime: "12:00", endTime: "12:30" }] }),
        ],
        TIME_CONTEXT,
      ),
    ).toBe("10:00-15:00 / 18:00-翌2:00");
  });

  it("ポジション名を添えないときは、ポジションの違いだけで分かれた続いた勤務を1つの時間にまとめる", () => {
    expect(
      formatConfirmationAssignments(
        [work("2026-12-11", "10:00", "12:00"), work("2026-12-11", "12:00", "15:00", { positionId: KITCHEN })],
        TIME_CONTEXT,
      ),
    ).toBe("10:00-15:00");
  });

  it("ポジションが2つ以上ある「くわしく」のシフトでは、勤務の後ろにポジション名を添える", () => {
    const context: ConfirmationLabelContext = {
      pattern: { kind: "time" },
      positionNameById: new Map([
        [HALL, "ホール"],
        [KITCHEN, "キッチン"],
      ]),
    };

    expect(
      formatConfirmationAssignments(
        [work("2026-12-11", "10:00", "12:00"), work("2026-12-11", "12:00", "15:00", { positionId: KITCHEN })],
        context,
      ),
    ).toBe("10:00-12:00 ホール / 12:00-15:00 キッチン");
  });

  it("パターン選択は勤務パターンの名前だけで書き、日付選択は「出勤」と書く", () => {
    const shiftType: ConfirmationLabelContext = {
      pattern: { kind: "shiftType", options: [{ id: "early", name: "早番", startTime: "09:00", endTime: "15:00" }] },
      positionNameById: null,
    };

    expect(
      formatConfirmationAssignments([work("2026-12-11", "09:00", "15:00", { optionId: "early" })], shiftType),
    ).toBe("早番");
    // 名前の分からない勤務パターンの勤務だけ、時間で書く。
    expect(
      formatConfirmationAssignments(
        [work("2026-12-11", "15:00", "21:00", { optionId: "removed" }), work("2026-12-11", "09:00", "15:00")],
        shiftType,
      ),
    ).toBe("早番 / 15:00-21:00");
    expect(
      formatConfirmationAssignments([work("2026-12-11", "09:00", "15:00")], {
        pattern: { kind: "dateOnly" },
        positionNameById: null,
      }),
    ).toBe("出勤");
  });
});

describe("buildConfirmationChangeList", () => {
  it("シフトが変わった人ごとに、日付と変更前と変更後を並べる", () => {
    const changes = computeConfirmationChanges({
      baseline: { staffs: [record(TANAKA, [work("2026-12-11", "10:00", "15:00")])] },
      staffIds: [TANAKA],
      currentAssignments: [],
      submissionPatternKind: "time",
      defaultPositionId: HALL,
    });

    expect(buildConfirmationChangeList(changes, new Map([[TANAKA, "田中 花子"]]), TIME_CONTEXT)).toEqual([
      {
        staffId: TANAKA,
        staffName: "田中 花子",
        rows: [{ date: "2026-12-11", dateLabel: "12/11(金)", beforeLabel: "10:00-15:00", afterLabel: "休み" }],
      },
    ]);
  });
});
