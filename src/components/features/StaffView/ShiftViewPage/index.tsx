import { Box, Flex, Text } from "@chakra-ui/react";
import { useMemo } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import type { ShiftSubmissionPattern } from "@/convex/shop/schemas";
import { ShiftForm } from "@/src/components/features/Shift/ShiftForm";
import { DEFAULT_POSITION, DEFAULT_STAFF_SORT_MODE, UNASSIGNED_POSITION_ID } from "@/src/domains/shift/constants";
import { getDateRange } from "@/src/domains/shift/date";
import type { ShiftData, StaffSortMode, StaffType, TimeRange } from "@/src/domains/shift/types";

const POSITIONS = [DEFAULT_POSITION];

type Assignment = {
  staffId: Id<"staffs">;
  date: string;
  startTime: string;
  endTime: string;
  positionId: Id<"positions">;
  optionId?: string | null;
  breaks?: Array<{ startTime: string; endTime: string }>;
};

type Props = {
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  shopClosedDates: string[];
  submissionPattern: ShiftSubmissionPattern;
  /** スタッフのページで決めた並び順で受け取る。 */
  staffs: { _id: Id<"staffs">; name: string }[];
  positions: { _id: Id<"positions">; name: string; color: string; isDefault: boolean }[];
  assignments: Assignment[];
  timeRange: TimeRange;
  /**
   * ポジションと休憩を見せるか。サーバーが、「くわしく」で作ったシフトで、ポジションが2つ以上あるか休憩がある場合だけtrueにする。
   * falseでは従来の表示のままにする。
   */
  showsShiftDetails: boolean;
  /** 店舗が選んだスタッフの並び替え。管理者の画面と同じ並びで出す。スタッフは変えられない。 */
  staffSortMode?: StaffSortMode;
};

function getShiftTypeOptionIdForAssignment(assignment: Assignment, pattern: ShiftSubmissionPattern) {
  if (pattern.kind !== "shiftType") return undefined;
  if (assignment.optionId) return assignment.optionId;
  return pattern.options.find(
    (option) => option.startTime === assignment.startTime && option.endTime === assignment.endTime,
  )?.id;
}

function buildShiftData(
  staffs: StaffType[],
  dates: string[],
  assignments: Assignment[],
  positions: { _id: Id<"positions">; name: string; color: string; isDefault: boolean }[],
  submissionPattern: ShiftSubmissionPattern,
): ShiftData[] {
  const fallbackPosition = positions.find((position) => position.isDefault);
  // 一覧にないポジションの勤務は、「シンプル」で入れた「シフト」の勤務である。名前を付けたポジションが既定の店舗では、その既定として示す。
  // それ以外で、ポジションを分けた店舗では、ポジションを決めていない勤務として、名前を出さずに示す。
  const marksUnassigned = !fallbackPosition && positions.length > 0;
  const positionById = new Map(
    positions.map((position) => [position._id, { name: position.name, color: position.color }]),
  );
  const assignmentMap = new Map<string, Assignment[]>();
  for (const a of assignments) {
    const key = `${a.staffId}-${a.date}`;
    const items = assignmentMap.get(key) ?? [];
    items.push(a);
    assignmentMap.set(key, items);
  }

  const shifts: ShiftData[] = [];
  for (const staff of staffs) {
    for (const date of dates) {
      const assignment = (assignmentMap.get(`${staff.id}-${date}`) ?? []).sort((a, b) =>
        a.startTime.localeCompare(b.startTime),
      );
      const positionSegments = assignment.map((item, index) => {
        const shiftTypeOptionId = getShiftTypeOptionIdForAssignment(item, submissionPattern);
        const knownPosition = positionById.get(item.positionId);
        if (!knownPosition && marksUnassigned) {
          return {
            id: `seg-${staff.id}-${date}-${index}`,
            positionId: UNASSIGNED_POSITION_ID,
            positionName: "",
            color: DEFAULT_POSITION.color,
            start: item.startTime,
            end: item.endTime,
            ...(shiftTypeOptionId ? { shiftTypeOptionId } : {}),
          };
        }
        return {
          id: `seg-${staff.id}-${date}-${index}`,
          positionId: item.positionId,
          positionName: knownPosition?.name ?? fallbackPosition?.name ?? DEFAULT_POSITION.name,
          color: knownPosition?.color ?? fallbackPosition?.color ?? DEFAULT_POSITION.color,
          start: item.startTime,
          end: item.endTime,
          ...(shiftTypeOptionId ? { shiftTypeOptionId } : {}),
        };
      });
      const requestedTimes = assignment.map((item) => ({ start: item.startTime, end: item.endTime }));
      const breaks = assignment.flatMap((item) =>
        (item.breaks ?? []).map((range) => ({ start: range.startTime, end: range.endTime })),
      );
      const requestedShiftTypeOptionIds =
        submissionPattern.kind === "shiftType"
          ? positionSegments
              .map((position) => position.shiftTypeOptionId)
              .filter((optionId): optionId is string => !!optionId)
          : undefined;
      const mirrorsAssignmentAsRequest =
        submissionPattern.kind === "dateOnly" || submissionPattern.kind === "shiftType";
      shifts.push({
        id: `shift-${staff.id}-${date}`,
        staffId: staff.id,
        staffName: staff.name,
        date,
        requestedTime: mirrorsAssignmentAsRequest ? (requestedTimes[0] ?? null) : null,
        requestedTimes: mirrorsAssignmentAsRequest ? requestedTimes : undefined,
        requestedShiftTypeOptionIds,
        positions: positionSegments,
        ...(breaks.length > 0 ? { breaks } : {}),
      });
    }
  }
  return shifts;
}

export function ShiftViewPage({
  periodLabel,
  periodStart,
  periodEnd,
  shopClosedDates,
  submissionPattern,
  staffs,
  positions,
  assignments,
  timeRange,
  showsShiftDetails,
  staffSortMode = DEFAULT_STAFF_SORT_MODE,
}: Props) {
  const dates = useMemo(() => getDateRange(periodStart, periodEnd), [periodStart, periodEnd]);

  const staffTypes: StaffType[] = useMemo(
    // 受け取った順を、並びの第2キー（スタッフのページで決めた並び順）にする。
    () => staffs.map((s, index) => ({ id: s._id, name: s.name, isSubmitted: true, displayOrder: index })),
    [staffs],
  );

  const displayPositions = useMemo(
    () =>
      positions.length > 0
        ? positions.map((position) => ({
            id: position._id,
            name: position.name,
            color: position.color,
            isDefault: position.isDefault,
          }))
        : POSITIONS,
    [positions],
  );

  const initialShifts = useMemo(
    () => buildShiftData(staffTypes, dates, assignments, positions, submissionPattern),
    [staffTypes, dates, assignments, positions, submissionPattern],
  );

  return (
    <Flex direction="column" h="full" minH={0}>
      <Box px={4} py={3}>
        <Text fontSize="sm" fontWeight="semibold">
          {periodLabel}のシフト
        </Text>
      </Box>

      <Box flex={1} minH={0} px={{ base: 0, lg: 4 }}>
        <ShiftForm
          shopId=""
          staffs={staffTypes}
          positions={displayPositions}
          initialShifts={initialShifts}
          dates={dates}
          timeRange={timeRange}
          holidays={shopClosedDates}
          submissionPattern={submissionPattern}
          displayMode="confirmed"
          defaultToToday
          isReadOnly
          initialDetailMode={showsShiftDetails}
          staffSortMode={staffSortMode}
        />
      </Box>
    </Flex>
  );
}
