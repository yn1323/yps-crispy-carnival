import type { Id } from "@/convex/_generated/dataModel";
import { mergeBreaks } from "@/src/domains/shift/breaks";
import { canonicalizeTimeAssignments } from "@/src/domains/shift/buildAssignments";
import { DELETED_POSITION_COLOR } from "@/src/domains/shift/constants";
import { resolveDefaultPosition } from "@/src/domains/shift/operations";
import { resolveDisplayShiftLine } from "@/src/domains/shift/resolveDisplayShiftLine";
import { minutesToTime } from "@/src/domains/shift/time";
import type { PositionType, ShiftData, ShiftTimeRange, StaffType } from "@/src/domains/shift/types";
import type { ShiftBoardData } from "../types";

type ShiftRequestRange = { startTime: string; endTime: string; optionId: string | null };

const compareRequestRanges = (a: ShiftRequestRange, b: ShiftRequestRange): number =>
  a.startTime.localeCompare(b.startTime) ||
  a.endTime.localeCompare(b.endTime) ||
  (a.optionId ?? "").localeCompare(b.optionId ?? "");

const compareAssignments = (
  a: { startTime: string; endTime: string; positionId: Id<"positions">; optionId: string | null },
  b: { startTime: string; endTime: string; positionId: Id<"positions">; optionId: string | null },
): number =>
  a.startTime.localeCompare(b.startTime) ||
  a.endTime.localeCompare(b.endTime) ||
  String(a.positionId).localeCompare(String(b.positionId)) ||
  (a.optionId ?? "").localeCompare(b.optionId ?? "");

const getRequestSpan = (requests: ShiftRequestRange[]): ShiftRequestRange | undefined => {
  if (requests.length === 0) return undefined;
  const sorted = [...requests].sort(compareRequestRanges);
  return {
    startTime: sorted[0].startTime,
    endTime: sorted.reduce(
      (latest, request) => (request.endTime > latest ? request.endTime : latest),
      sorted[0].endTime,
    ),
    optionId: sorted.length === 1 ? sorted[0].optionId : null,
  };
};

const toShiftTimeRange = (request: ShiftRequestRange): ShiftTimeRange => ({
  start: request.startTime,
  end: request.endTime,
});

const getShiftTypeOptionIdForRange = (
  request: ShiftRequestRange,
  options: Array<{ id: string; startTime: string; endTime: string }>,
): string | undefined => {
  if (request.optionId) return request.optionId;
  return options.find((option) => option.startTime === request.startTime && option.endTime === request.endTime)?.id;
};

/**
 * シフト表のポジションを、ShiftFormへ渡す形にする。
 * 削除したあとも勤務が使っているポジションは、名前を「洗い場（削除済み）」の形にし、色を決まった灰色にして、削除済みの印を残す。
 * 名前は、削除したスタッフの名前（「名前（削除済み）」）と同じ形にする。
 * 灰色にするのは、店舗が選んだ色のままだと、有効なポジションと見分けにくいためである。
 * 元の名前も持たせる。日付選択とパターン選択のピルが、「（削除済み）」の代わりに打ち消し線を引いて出すためである。
 * 出力は元の名前と色を使い、通知は元の名前を使う。
 */
export const toShiftFormPositions = (positions: ShiftBoardData["positions"]): PositionType[] =>
  positions.map((position) => ({
    id: position._id,
    name: position.isDeleted ? `${position.name}（削除済み）` : position.name,
    color: position.isDeleted ? DELETED_POSITION_COLOR : position.color,
    isDefault: position.isDefault,
    ...(position.isDeleted ? { isDeleted: true, originalName: position.name } : {}),
  }));

/**
 * ConvexデータをShiftForm用の表示データへ決定的に変換する。
 * `createsRequestCandidates`がfalseのときは、希望から勤務の候補を作らず、希望は点線の枠だけで示す。
 * 一覧にあるポジションの勤務は、削除済みのものもIDを保ち、toShiftFormPositionsの名前と色で表示する。一覧にないポジションの勤務は、既定のポジションへ寄せる。
 */
export const buildShiftData = (
  data: ShiftBoardData,
  staffs: StaffType[],
  dates: string[],
  options: { createsRequestCandidates?: boolean } = {},
): ShiftData[] => {
  const createsRequestCandidates = options.createsRequestCandidates ?? true;
  const shopClosedDateSet = new Set(data.recruitment.shopClosedDates);
  const positions = toShiftFormPositions(data.positions);
  // 名前を付けたポジションが既定の店舗だけが、一覧に既定を持つ。それ以外では、仮のポジションへ寄せる。
  const defaultPosition = positions.find((position) => position.isDefault);
  const fallbackPosition = resolveDefaultPosition(positions);
  const positionById = new Map(
    positions.map((position) => [position.id, { id: position.id, name: position.name, color: position.color }]),
  );

  const requestMap = new Map<string, ShiftRequestRange[]>();
  for (const request of data.requestedSlots) {
    const key = `${request.staffId}-${request.date}`;
    const requests = requestMap.get(key) ?? [];
    requests.push({
      startTime: request.startTime,
      endTime: request.endTime,
      optionId: request.optionId ?? null,
    });
    requestMap.set(key, requests);
  }
  const requestedDateSet = new Set(data.requestedDates.map((request) => `${request.staffId}-${request.date}`));
  const fullDayRequest: ShiftRequestRange = {
    startTime: minutesToTime(data.timeRange.editableStartMinutes ?? data.timeRange.start * 60),
    endTime: minutesToTime(data.timeRange.editableEndMinutes ?? data.timeRange.end * 60),
    optionId: null,
  };

  const assignmentMap = new Map<
    string,
    Array<{
      startTime: string;
      endTime: string;
      positionId: Id<"positions">;
      optionId: string | null;
      breaks: ShiftTimeRange[];
    }>
  >();
  const displayAssignments =
    data.submissionPattern.kind === "time"
      ? canonicalizeTimeAssignments(data.shiftAssignments, defaultPosition?.id)
      : data.shiftAssignments;
  for (const assignment of displayAssignments) {
    const key = `${assignment.staffId}-${assignment.date}`;
    const assignments = assignmentMap.get(key) ?? [];
    assignments.push({
      startTime: assignment.startTime,
      endTime: assignment.endTime,
      positionId: assignment.positionId,
      optionId: assignment.optionId ?? null,
      // 休憩を扱うのは時間指定だけである。パターン選択と日付選択は、保存済みの休憩が残っていても、画面へ読み込まない。
      breaks:
        data.submissionPattern.kind === "time"
          ? (assignment.breaks ?? []).map((item) => ({ start: item.startTime, end: item.endTime }))
          : [],
    });
    assignmentMap.set(key, assignments);
  }
  const wasSubmittedAtDraftMap = new Map(data.staffs.map((staff) => [staff._id, staff.wasSubmittedAtDraft]));

  const shifts: ShiftData[] = [];

  for (const staff of staffs) {
    for (const date of dates) {
      if (shopClosedDateSet.has(date)) {
        shifts.push({
          id: `shift-${staff.id}-${date}`,
          staffId: staff.id,
          staffName: staff.name,
          date,
          requestedTime: null,
          positions: [],
        });
        continue;
      }

      const key = `${staff.id}-${date}`;
      const assignments = [...(assignmentMap.get(key) ?? [])].sort(compareAssignments);
      const requests = [...(requestMap.get(key) ?? [])].sort(compareRequestRanges);
      const shiftTypeOptions = data.submissionPattern.kind === "shiftType" ? data.submissionPattern.options : [];
      const requestedShiftTypeOptionIds =
        data.submissionPattern.kind === "shiftType"
          ? requests
              .map((request) => getShiftTypeOptionIdForRange(request, shiftTypeOptions))
              .filter((optionId): optionId is string => !!optionId)
          : undefined;
      const request = getRequestSpan(requests) ?? (requestedDateSet.has(key) ? fullDayRequest : undefined);
      const requestedTimes =
        requests.length > 0
          ? requests.map(toShiftTimeRange)
          : requestedDateSet.has(key)
            ? [toShiftTimeRange(fullDayRequest)]
            : undefined;
      const savedAssignment =
        assignments.length > 0
          ? {
              startTime: assignments[0].startTime,
              endTime: assignments.reduce(
                (latest, assignment) => (assignment.endTime > latest ? assignment.endTime : latest),
                assignments[0].endTime,
              ),
            }
          : undefined;
      const isShiftTypePattern = data.submissionPattern.kind === "shiftType";
      const displayLine = resolveDisplayShiftLine({
        hasDraftSaved: data.recruitment.draftSavedAt !== null,
        savedAssignment,
        wasSubmittedAtDraft: wasSubmittedAtDraftMap.get(staff.id as Id<"staffs">) ?? false,
        currentRequest: request,
      });
      const positionSegments =
        assignments.length > 0
          ? assignments.map((assignment, index) => {
              const position = positionById.get(assignment.positionId) ?? fallbackPosition;
              const shiftTypeOptionId = isShiftTypePattern
                ? getShiftTypeOptionIdForRange(assignment, shiftTypeOptions)
                : undefined;
              return {
                id: `seg-${staff.id}-${date}-${index}`,
                positionId: position.id,
                positionName: position.name,
                color: position.color,
                start: assignment.startTime,
                end: assignment.endTime,
                shiftTypeOptionId,
              };
            })
          : !createsRequestCandidates
            ? []
            : isShiftTypePattern && displayLine.type === "request" && requests.length > 0
              ? requests.flatMap((request, index) => {
                  const shiftTypeOptionId = getShiftTypeOptionIdForRange(request, shiftTypeOptions);
                  if (!shiftTypeOptionId) return [];
                  return [
                    {
                      id: `seg-${staff.id}-${date}-${index}`,
                      positionId: fallbackPosition.id,
                      positionName: fallbackPosition.name,
                      color: fallbackPosition.color,
                      start: request.startTime,
                      end: request.endTime,
                      shiftTypeOptionId,
                    },
                  ];
                })
              : !isShiftTypePattern && displayLine.type === "request" && requests.length > 0
                ? requests.map((request, index) => ({
                    id: `seg-${staff.id}-${date}-${index}`,
                    positionId: fallbackPosition.id,
                    positionName: fallbackPosition.name,
                    color: fallbackPosition.color,
                    start: request.startTime,
                    end: request.endTime,
                  }))
                : !isShiftTypePattern && displayLine.type !== "none"
                  ? [
                      {
                        id: `seg-${staff.id}-${date}`,
                        positionId: fallbackPosition.id,
                        positionName: fallbackPosition.name,
                        color: fallbackPosition.color,
                        start: displayLine.start,
                        end: displayLine.end,
                      },
                    ]
                  : [];

      const savedBreaks = mergeBreaks(assignments.flatMap((assignment) => assignment.breaks));
      const shift: ShiftData = {
        id: `shift-${staff.id}-${date}`,
        staffId: staff.id,
        staffName: staff.name,
        date,
        requestedTime: request ? { start: request.startTime, end: request.endTime } : null,
        requestedTimes,
        requestedShiftTypeOptionIds,
        positions: positionSegments,
        ...(savedBreaks.length > 0 ? { breaks: savedBreaks } : {}),
      };
      shifts.push(shift);
    }
  }

  return shifts;
};
