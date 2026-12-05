import type { Id } from "@/convex/_generated/dataModel";
import { buildShiftTimeLabel } from "@/convex/_lib/time";
import type { ConfirmRequestMismatchItem, ConfirmStaffingItem } from "@/src/components/shared/ShiftConfirmationContent";
import type { AssignmentWarning } from "@/src/domains/shift/assignmentWarnings";
import { formatDateWithWeekday } from "@/src/domains/shift/date";
import type { NewcomerOnlyPeriod, ShortagePeriod, StaffingPeriodScope } from "@/src/domains/shift/staffing";
import { formatShiftClockTimeRange } from "@/src/domains/shift/time";
import type { ShiftData } from "@/src/domains/shift/types";
import {
  type ConfirmationLabelContext,
  type CurrentAssignment,
  formatCurrentAssignments,
  REST_LABEL,
} from "./confirmationChanges";

// 確定の前の確認に出す、希望と違う勤務と、時間帯人数とポジションの一覧。

const cellKey = (staffId: string, date: string) => `${staffId}\u0000${date}`;

const REQUEST_MISMATCH_CODES: ReadonlySet<string> = new Set(["NOT_SUBMITTED", "OFF_REQUEST", "OUTSIDE_REQUESTED_TIME"]);

/** 本人の希望を、勤務と同じ書き方で書く。 */
const formatRequest = (
  warning: AssignmentWarning,
  shift: ShiftData | undefined,
  pattern: ConfirmationLabelContext["pattern"],
): string => {
  if (warning.code === "NOT_SUBMITTED") return "未提出";
  if (warning.code === "OFF_REQUEST" || !shift) return REST_LABEL;
  if (pattern.kind === "shiftType") {
    const optionById = new Map(pattern.options.map((option) => [option.id, option]));
    const requested = (shift.requestedShiftTypeOptionIds ?? []).flatMap((optionId) => {
      const option = optionById.get(optionId);
      return option ? [{ startTime: option.startTime, endTime: option.endTime, optionId }] : [];
    });
    return buildShiftTimeLabel(requested, { kind: "shiftType", options: [...pattern.options] }) ?? REST_LABEL;
  }
  const requestedTimes = shift.requestedTimes ?? (shift.requestedTime ? [shift.requestedTime] : []);
  return (
    buildShiftTimeLabel(
      requestedTimes.map((range) => ({ startTime: range.start, endTime: range.end })),
      pattern,
    ) ?? REST_LABEL
  );
};

/**
 * 希望と違う勤務を、人ごとにまとめる。
 * 人は、いちばん早い日の順に並べ、同じ日は名前の順にする。日付は早い順にする。
 * 勤務は「シフトが変わったスタッフ」の変更後と同じ書き方にし、希望もその書き方にそろえる。
 */
export const buildRequestMismatchList = (input: {
  warnings: readonly AssignmentWarning[];
  shifts: readonly ShiftData[];
  /** 保存するときと同じ形にした、編集中の勤務。 */
  assignments: readonly CurrentAssignment[];
  staffNameById: ReadonlyMap<string, string>;
  labelContext: ConfirmationLabelContext;
  defaultPositionId: Id<"positions"> | undefined;
}): ConfirmRequestMismatchItem[] => {
  const shiftByCell = new Map(input.shifts.map((shift) => [cellKey(shift.staffId, shift.date), shift]));
  const assignmentsByCell = new Map<string, CurrentAssignment[]>();
  for (const assignment of input.assignments) {
    const key = cellKey(assignment.staffId, assignment.date);
    assignmentsByCell.set(key, [...(assignmentsByCell.get(key) ?? []), assignment]);
  }
  const nameOf = (staffId: string) => input.staffNameById.get(staffId) ?? "";

  const items = new Map<
    string,
    { staffId: string; staffName: string; rows: ConfirmRequestMismatchItem["rows"][number][] }
  >();
  const warnings = input.warnings
    .filter((warning) => REQUEST_MISMATCH_CODES.has(warning.code))
    .sort((a, b) => a.date.localeCompare(b.date) || nameOf(a.staffId).localeCompare(nameOf(b.staffId), "ja"));
  for (const warning of warnings) {
    const key = cellKey(warning.staffId, warning.date);
    const row = {
      date: warning.date,
      dateLabel: formatDateWithWeekday(warning.date),
      requestLabel: formatRequest(warning, shiftByCell.get(key), input.labelContext.pattern),
      workLabel: formatCurrentAssignments(
        assignmentsByCell.get(key) ?? [],
        input.labelContext,
        input.defaultPositionId,
      ),
    };
    const item = items.get(warning.staffId);
    if (item) item.rows.push(row);
    else items.set(warning.staffId, { staffId: warning.staffId, staffName: nameOf(warning.staffId), rows: [row] });
  }
  return [...items.values()];
};

const scopeKey = (scope: StaffingPeriodScope) =>
  scope.kind === "time" ? scope.start : scope.kind === "shiftType" ? scope.optionId : "allDay";

/**
 * 人が足りない時間帯、見習いだけの時間帯、担当外のポジションを、日付の早い順に1つの一覧にする。
 * 同じ日の中は、足りない時間帯、見習いだけの時間帯、担当外のポジションの順にする。
 * ポジションが1つだけの店舗では、ポジション名を省く。
 */
export const buildStaffingCheckList = (input: {
  shortagePeriods: readonly ShortagePeriod[];
  newcomerOnlyPeriods: readonly NewcomerOnlyPeriod[];
  warnings: readonly AssignmentWarning[];
  positions: ReadonlyArray<{ id: string; name: string }>;
  /** パターン選択の勤務パターン。ほかの集め方では渡さない。 */
  options?: ReadonlyArray<{ id: string; name: string }>;
  staffNameById: ReadonlyMap<string, string>;
}): ConfirmStaffingItem[] => {
  const positionNameById = new Map(input.positions.map((position) => [position.id, position.name]));
  const optionNameById = new Map((input.options ?? []).map((option) => [option.id, option.name]));
  const showsPositionName = input.positions.length > 1;
  // 「18:00〜20:00 キッチンが1人足りない」の形にする。勤務パターンは名前、1日の単位は区切りを書かない。
  const formatPeriod = (period: { positionId: string; scope: StaffingPeriodScope }, state: string) => {
    const scope = period.scope;
    const scopeLabel =
      scope.kind === "time"
        ? formatShiftClockTimeRange(scope.start, scope.end)
        : scope.kind === "shiftType"
          ? (optionNameById.get(scope.optionId) ?? "勤務パターン")
          : null;
    const positionName = showsPositionName ? positionNameById.get(period.positionId) : undefined;
    return [scopeLabel, positionName ? `${positionName}が${state}` : state].filter(Boolean).join(" ");
  };

  const items: Array<Omit<ConfirmStaffingItem, "dateLabel">> = [
    ...input.shortagePeriods.map((period) => ({
      key: `shortage-${period.date}-${period.positionId}-${scopeKey(period.scope)}`,
      date: period.date,
      label: formatPeriod(period, `${period.shortage}人足りない`),
    })),
    ...input.newcomerOnlyPeriods.map((period) => ({
      key: `newcomer-${period.date}-${period.positionId}-${scopeKey(period.scope)}`,
      date: period.date,
      label: formatPeriod(period, "見習いだけ"),
    })),
    ...input.warnings
      .filter((warning) => warning.code === "POSITION_UNAVAILABLE")
      .map((warning) => ({
        key: `unavailable-${warning.date}-${warning.staffId}`,
        date: warning.date,
        staffId: warning.staffId,
        label: `${input.staffNameById.get(warning.staffId) ?? ""}が${(warning.positionNames ?? []).join("・")}（担当外）`,
      })),
  ];
  // 並べ替えは安定なので、同じ日の中は上の順のまま残る。
  return items
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((item) => ({ ...item, dateLabel: formatDateWithWeekday(item.date) }));
};
