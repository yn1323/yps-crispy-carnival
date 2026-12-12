import type { AssignmentWarning } from "@/src/domains/shift/assignmentWarnings";
import { type BuildAssignmentsOptions, buildAssignments } from "@/src/domains/shift/buildAssignments";
import type { ShiftData } from "@/src/domains/shift/types";

type ChangeParams = {
  currentShifts: ShiftData[];
  baselineShifts: ShiftData[];
  closedDateSet: ReadonlySet<string>;
  buildAssignmentsOptions: BuildAssignmentsOptions;
  isConfirmed: boolean;
  /**
   * 前回スタッフに通知した内容から変わった、日ごとの人。渡したときは、`baselineShifts`と比べる代わりにこれを使う。
   * 下書き保存して開き直しても、通知していない変更の確認事項を出し続けるためである。
   */
  changedStaffIdsByDate?: ReadonlyMap<string, ReadonlySet<string>>;
};

type Params = ChangeParams & { warnings: AssignmentWarning[] };

const CELL_KEY_SEPARATOR = "\u0000";
const cellKey = (staffId: string, date: string) => `${staffId}${CELL_KEY_SEPARATOR}${date}`;

const assignmentSignatureByCell = (
  shifts: ShiftData[],
  closedDateSet: ReadonlySet<string>,
  buildAssignmentsOptions: BuildAssignmentsOptions,
) => {
  const signatures = new Map<string, string[]>();

  for (const shift of shifts) {
    signatures.set(cellKey(shift.staffId, shift.date), []);
  }

  for (const assignment of buildAssignments(shifts, closedDateSet, buildAssignmentsOptions)) {
    const key = cellKey(assignment.staffId, assignment.date);
    const segments = signatures.get(key) ?? [];
    segments.push(
      [assignment.startTime, assignment.endTime, assignment.positionId ?? "", assignment.optionId ?? ""].join("|"),
    );
    signatures.set(key, segments);
  }

  return new Map([...signatures].map(([key, segments]) => [key, segments.sort().join("\n")]));
};

const changedCellKeys = (
  currentShifts: ShiftData[],
  baselineShifts: ShiftData[],
  closedDateSet: ReadonlySet<string>,
  buildAssignmentsOptions: BuildAssignmentsOptions,
) => {
  const current = assignmentSignatureByCell(currentShifts, closedDateSet, buildAssignmentsOptions);
  const baseline = assignmentSignatureByCell(baselineShifts, closedDateSet, buildAssignmentsOptions);
  const keys = new Set([...current.keys(), ...baseline.keys()]);

  return new Set([...keys].filter((key) => current.get(key) !== baseline.get(key)));
};

const resolveChangedCellKeys = ({
  currentShifts,
  baselineShifts,
  closedDateSet,
  buildAssignmentsOptions,
  changedStaffIdsByDate,
}: ChangeParams) =>
  changedStaffIdsByDate
    ? new Set(
        [...changedStaffIdsByDate].flatMap(([date, staffIds]) =>
          [...staffIds].map((staffId) => cellKey(staffId, date)),
        ),
      )
    : changedCellKeys(currentShifts, baselineShifts, closedDateSet, buildAssignmentsOptions);

export const visibleAssignmentWarnings = ({ warnings, ...params }: Params): AssignmentWarning[] => {
  if (!params.isConfirmed) return warnings;

  const changed = resolveChangedCellKeys(params);
  if (changed.size === 0) return [];

  return warnings.filter((warning) => changed.has(cellKey(warning.staffId, warning.date)));
};

/**
 * 見習いだけの時間帯と人が足りない時間帯のうち、確認事項として出すものを返す。
 * スタッフ別の確認事項と同じく、確定済みのシフトでは、前回の通知（比べられないときは開いた時点）から勤務を変えた日のものだけを出す。
 */
export const visibleStaffingPeriods = <T extends { date: string }>({
  periods,
  ...params
}: ChangeParams & { periods: T[] }): T[] => {
  if (!params.isConfirmed) return periods;

  const changed = resolveChangedCellKeys(params);
  if (changed.size === 0) return [];

  const changedDates = new Set([...changed].map((key) => key.slice(key.indexOf(CELL_KEY_SEPARATOR) + 1)));
  return periods.filter((period) => changedDates.has(period.date));
};
