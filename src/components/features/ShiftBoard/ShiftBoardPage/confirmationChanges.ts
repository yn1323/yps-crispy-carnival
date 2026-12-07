import type { Id } from "@/convex/_generated/dataModel";
import { normalizeExactAdjacentTimeAssignments } from "@/convex/_lib/shiftAssignmentNormalization";
import type { ShiftAssignmentCore } from "@/convex/_lib/shiftAssignmentValidators";
import { buildShiftTimeLabel, formatShiftClockTimeRange, timeToMinutes } from "@/convex/_lib/time";
import {
  canonicalizeConfirmationSnapshotAssignments,
  normalizeConfirmationSnapshotAssignments,
  toComparableConfirmationAssignments,
} from "@/convex/notification/confirmationSnapshots";
import { formatDateWithWeekday } from "@/src/domains/shift/date";

type SubmissionPatternKind = "time" | "dateOnly" | "shiftType";

/** 前回スタッフに通知した勤務。`getShiftConfirmationBaseline`が返す形。 */
export type ConfirmationBaseline = {
  staffs: ReadonlyArray<{
    staffId: Id<"staffs">;
    assignments: readonly ShiftAssignmentCore[];
    /** 記録が壊れていて比べられない人はfalse。再通知では、この人も通知の対象になる。 */
    isComparable: boolean;
  }>;
  /**
   * 保存で、ポジションのない勤務を入れる既定のポジション。
   * 画面は「シフト」に入っている勤務をポジションなしで持つため、比べるときはこのポジションの勤務とみなす。
   */
  defaultPositionId: Id<"positions"> | null;
};

/** 比べるのに使う、スタッフごとの記録。 */
type ConfirmationRecords = Pick<ConfirmationBaseline, "staffs">;

/** シフト表で編集中の勤務。保存するときと同じ形にしたもの。 */
export type CurrentAssignment = {
  staffId: Id<"staffs">;
  date: string;
  startTime: string;
  endTime: string;
  positionId?: Id<"positions">;
  optionId?: string;
  breaks?: ReadonlyArray<{ startTime: string; endTime: string }>;
};

export type ConfirmationDateChange = {
  date: string;
  before: ShiftAssignmentCore[];
  after: ShiftAssignmentCore[];
};

export type ConfirmationStaffChange = {
  staffId: Id<"staffs">;
  dates: ConfirmationDateChange[];
};

export type ConfirmationChanges = {
  /** 前回通知した内容からシフトが変わった人。並びは渡したスタッフの順。 */
  staffChanges: ConfirmationStaffChange[];
  /** シフトは変わっていないが、前回の通知の記録がない、または比べられないため、再通知で通知が届く人。 */
  unrecordedStaffIds: Id<"staffs">[];
  /** シフトが変わった人がいる日。 */
  changedDates: ReadonlySet<string>;
  /** 日ごとの、シフトが変わった人。 */
  changedStaffIdsByDate: ReadonlyMap<string, ReadonlySet<Id<"staffs">>>;
};

export const EMPTY_CONFIRMATION_CHANGES: ConfirmationChanges = {
  staffChanges: [],
  unrecordedStaffIds: [],
  changedDates: new Set(),
  changedStaffIdsByDate: new Map(),
};

type ComputeParams = {
  baseline: ConfirmationRecords;
  /** 通知の対象になる在籍スタッフ。シフト表に残っていても、店舗から外した人は含めない。 */
  staffIds: readonly Id<"staffs">[];
  currentAssignments: readonly CurrentAssignment[];
  submissionPatternKind: SubmissionPatternKind;
  /** 保存するときに、ポジションのない勤務へ入れる既定のポジション。`ConfirmationBaseline.defaultPositionId`を渡す。 */
  defaultPositionId: Id<"positions"> | undefined;
};

/**
 * 保存するときにサーバーが直す形へそろえる。ポジションのない勤務へ既定のポジションを入れる。
 * 休憩は持たない。スタッフへの確定通知に休憩を出さないためである。
 * ポジションは、変更前と変更後の書き方で名前を添えるときに使う。比べるときはポジションを除く。
 */
const toAssignmentCore = (
  assignment: CurrentAssignment,
  defaultPositionId: Id<"positions"> | undefined,
): ShiftAssignmentCore => ({
  date: assignment.date,
  startTime: assignment.startTime,
  endTime: assignment.endTime,
  positionId: (assignment.positionId ?? defaultPositionId) as Id<"positions">,
  ...(assignment.optionId !== undefined ? { optionId: assignment.optionId } : {}),
});

// 変更前と変更後を書くための形へそろえる。休憩を除き、時間指定では、同じポジションの続いた勤務をまとめる。
const canonicalize = (assignments: readonly ShiftAssignmentCore[], kind: SubmissionPatternKind) => {
  const withoutBreaks = assignments.map(({ breaks: _breaks, ...assignment }) => assignment);
  return kind === "time"
    ? canonicalizeConfirmationSnapshotAssignments(withoutBreaks)
    : normalizeConfirmationSnapshotAssignments(withoutBreaks);
};

const groupByDate = (assignments: readonly ShiftAssignmentCore[]) => {
  const byDate = new Map<string, ShiftAssignmentCore[]>();
  for (const assignment of assignments) {
    const items = byDate.get(assignment.date) ?? [];
    items.push(assignment);
    byDate.set(assignment.date, items);
  }
  return byDate;
};

const indexChanges = (
  staffChanges: ConfirmationStaffChange[],
  unrecordedStaffIds: Id<"staffs">[],
): ConfirmationChanges => {
  const changedStaffIdsByDate = new Map<string, Set<Id<"staffs">>>();
  for (const change of staffChanges) {
    for (const { date } of change.dates) {
      const staffIds = changedStaffIdsByDate.get(date) ?? new Set<Id<"staffs">>();
      staffIds.add(change.staffId);
      changedStaffIdsByDate.set(date, staffIds);
    }
  }
  return {
    staffChanges,
    unrecordedStaffIds,
    changedDates: new Set(changedStaffIdsByDate.keys()),
    changedStaffIdsByDate,
  };
};

/**
 * 前回通知した勤務と、編集中の勤務を、人と日ごとに比べる。
 * どの人が変わったかは、再通知の対象を決めるサーバーの処理と同じ結果になる。
 */
export const computeConfirmationChanges = ({
  baseline,
  staffIds,
  currentAssignments,
  submissionPatternKind,
  defaultPositionId,
}: ComputeParams): ConfirmationChanges => {
  const recordByStaffId = new Map(baseline.staffs.map((staff) => [staff.staffId, staff]));
  const currentByStaffId = new Map<Id<"staffs">, ShiftAssignmentCore[]>();
  for (const assignment of currentAssignments) {
    const items = currentByStaffId.get(assignment.staffId) ?? [];
    items.push(toAssignmentCore(assignment, defaultPositionId));
    currentByStaffId.set(assignment.staffId, items);
  }

  const staffChanges: ConfirmationStaffChange[] = [];
  const unrecordedStaffIds: Id<"staffs">[] = [];
  for (const staffId of staffIds) {
    const record = recordByStaffId.get(staffId);
    if (record && !record.isComparable) {
      unrecordedStaffIds.push(staffId);
      continue;
    }
    const before = groupByDate(record?.assignments ?? []);
    const after = groupByDate(currentByStaffId.get(staffId) ?? []);
    const dates = [...new Set([...before.keys(), ...after.keys()])].sort();
    const dateChanges = dates.flatMap((date) => {
      const beforeOfDate = before.get(date) ?? [];
      const afterOfDate = after.get(date) ?? [];
      // 通知の対象を決めるサーバーの処理（confirmationSnapshotMatchesAssignments）と同じ形で比べる。
      // 休憩だけ、ポジションだけの違いは、通知の文が変わらないため変更として扱わない。
      const isTimeKind = submissionPatternKind === "time";
      return JSON.stringify(toComparableConfirmationAssignments(beforeOfDate, isTimeKind)) ===
        JSON.stringify(toComparableConfirmationAssignments(afterOfDate, isTimeKind))
        ? []
        : [
            {
              date,
              before: canonicalize(beforeOfDate, submissionPatternKind),
              after: canonicalize(afterOfDate, submissionPatternKind),
            },
          ];
    });
    if (dateChanges.length > 0) {
      staffChanges.push({ staffId, dates: dateChanges });
    } else if (!record) {
      unrecordedStaffIds.push(staffId);
    }
  }
  return indexChanges(staffChanges, unrecordedStaffIds);
};

/**
 * 通知した直後のために、送った勤務を前回通知した記録として扱う。
 * 前回通知した内容の記録は、通知を送る処理が少し遅れて書くため、それまでの間に変更が残って見えないようにする。
 */
export const buildBaselineFromSentAssignments = (
  staffIds: readonly Id<"staffs">[],
  sentAssignments: readonly CurrentAssignment[],
  defaultPositionId: Id<"positions"> | undefined,
): ConfirmationRecords => {
  const assignmentsByStaffId = new Map<Id<"staffs">, ShiftAssignmentCore[]>();
  for (const assignment of sentAssignments) {
    const items = assignmentsByStaffId.get(assignment.staffId) ?? [];
    items.push(toAssignmentCore(assignment, defaultPositionId));
    assignmentsByStaffId.set(assignment.staffId, items);
  }
  return {
    staffs: staffIds.map((staffId) => ({
      staffId,
      assignments: assignmentsByStaffId.get(staffId) ?? [],
      isComparable: true,
    })),
  };
};

/** 両方で変わったと判定した人と日だけを残す。 */
export const intersectConfirmationChanges = (
  primary: ConfirmationChanges,
  secondary: ConfirmationChanges,
): ConfirmationChanges => {
  const staffChanges = primary.staffChanges.flatMap((change) => {
    const dates = change.dates.filter(({ date }) => secondary.changedStaffIdsByDate.get(date)?.has(change.staffId));
    return dates.length > 0 ? [{ staffId: change.staffId, dates }] : [];
  });
  const secondaryUnrecorded = new Set(secondary.unrecordedStaffIds);
  return indexChanges(
    staffChanges,
    primary.unrecordedStaffIds.filter((staffId) => secondaryUnrecorded.has(staffId)),
  );
};

// ---- 通知の前の確認に出す文字列 ----

export const REST_LABEL = "休み";

type ShiftTypeOption = { id: string; name: string; startTime: string; endTime: string };

/** 変更前と変更後の書き方を決める値。スタッフに届く確定通知と同じ書き方にし、パターン選択だけは勤務パターンの名前で書く。 */
export type ConfirmationLabelContext = {
  pattern: { kind: "time" } | { kind: "dateOnly" } | { kind: "shiftType"; options: ReadonlyArray<ShiftTypeOption> };
  /** 「くわしく」で作ったシフトで、ポジションが2つ以上ある店舗だけ渡す。勤務の後ろにポジション名を添える。 */
  positionNameById: ReadonlyMap<Id<"positions">, string> | null;
  /** 一覧にないポジションの勤務に添える、既定のポジションの名前。 */
  defaultPositionName?: string;
};

/**
 * パターン選択の勤務を、勤務パターンの名前だけで書く（「早番 / 遅番」）。
 * 時間は名前で分かるため書かない。名前の分からない勤務だけ時間で書く。
 */
export const formatShiftTypeNames = (
  assignments: ReadonlyArray<{ startTime: string; endTime: string; optionId?: string; positionName?: string }>,
  options: ReadonlyArray<ShiftTypeOption>,
): string => {
  const optionById = new Map(options.map((option) => [option.id, option]));
  return [...assignments]
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime))
    .map((assignment) => {
      const option = assignment.optionId
        ? optionById.get(assignment.optionId)
        : options.find((item) => item.startTime === assignment.startTime && item.endTime === assignment.endTime);
      const label = option?.name ?? formatShiftClockTimeRange(assignment.startTime, assignment.endTime, "-");
      return assignment.positionName ? `${label} ${assignment.positionName}` : label;
    })
    .join(" / ");
};

/**
 * 1日分の勤務を書く。時間指定と日付選択は確定通知と同じ書き方にし、パターン選択は勤務パターンの名前だけにする。
 * 勤務がなければ「休み」。確定通知と同じく、休憩は書かない。
 */
export const formatConfirmationAssignments = (
  assignments: readonly ShiftAssignmentCore[],
  context: ConfirmationLabelContext,
): string => {
  if (assignments.length === 0) return REST_LABEL;
  const { pattern, positionNameById, defaultPositionName } = context;
  // ポジション名を添えないときは、ポジションの違いだけで分かれた続いた勤務を、確定通知と同じく1つの時間にまとめる。
  const displayAssignments =
    pattern.kind === "time" && !positionNameById
      ? normalizeExactAdjacentTimeAssignments(
          assignments.map((assignment) => ({ ...assignment, positionId: assignments[0].positionId })),
        )
      : assignments;
  const labelAssignments = displayAssignments.map((assignment) => {
    const positionName = positionNameById
      ? (positionNameById.get(assignment.positionId) ?? defaultPositionName)
      : undefined;
    return {
      startTime: assignment.startTime,
      endTime: assignment.endTime,
      ...(assignment.optionId ? { optionId: assignment.optionId } : {}),
      ...(positionName ? { positionName } : {}),
    };
  });
  if (pattern.kind === "shiftType") return formatShiftTypeNames(labelAssignments, pattern.options);
  return buildShiftTimeLabel(labelAssignments, pattern) ?? REST_LABEL;
};

/** 編集中の1日分の勤務を、変更後と同じ書き方で書く。比べるときと同じ形へそろえてから書く。 */
export const formatCurrentAssignments = (
  assignments: readonly CurrentAssignment[],
  context: ConfirmationLabelContext,
  defaultPositionId: Id<"positions"> | undefined,
): string =>
  formatConfirmationAssignments(
    canonicalize(
      assignments.map((assignment) => toAssignmentCore(assignment, defaultPositionId)),
      context.pattern.kind,
    ),
    context,
  );

export type ConfirmationChangeListItem = {
  staffId: Id<"staffs">;
  staffName: string;
  rows: Array<{ date: string; dateLabel: string; beforeLabel: string; afterLabel: string }>;
};

/** 通知の前の確認に出す、シフトが変わった人ごとの一覧。 */
export const buildConfirmationChangeList = (
  changes: ConfirmationChanges,
  staffNameById: ReadonlyMap<Id<"staffs">, string>,
  context: ConfirmationLabelContext,
): ConfirmationChangeListItem[] =>
  changes.staffChanges.map((change) => ({
    staffId: change.staffId,
    staffName: staffNameById.get(change.staffId) ?? "",
    rows: change.dates.map(({ date, before, after }) => ({
      date,
      dateLabel: formatDateWithWeekday(date),
      beforeLabel: formatConfirmationAssignments(before, context),
      afterLabel: formatConfirmationAssignments(after, context),
    })),
  }));
