import { Box, Flex } from "@chakra-ui/react";
import { useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { compareDefaultStaffOrder } from "@/src/domains/shift/sortStaffs";
import { ShiftFormScrollEnd } from "../../components";
import { useAllShiftDateNotes, useShiftDateNotes } from "../../dateNotes";
import { buildDateOnlyStaffingPresentation, buildDateOnlyWeekPresentation } from "../../dateOnlyPresentation";
import { toFoldedStaffIds, useFoldedStaffIdsWhileOpen } from "../../hooks/useFoldedStaffIdsWhileOpen";
import { useRestoreRememberedWorkPosition } from "../../hooks/useRestoreRememberedWorkPosition";
import {
  activePositionsAtom,
  assignDateOnlyAtom,
  changeDateOnlyPositionAtom,
  confirmationMarksAtom,
  dateFocusRequestAtom,
  dayStaffingViewByDateAtom,
  isPositionSelectableAtom,
  issueCountByDateAtom,
  removeDateOnlyAssignmentAtom,
  selectedDateAtom,
  shiftConfigAtom,
  shiftsAtom,
  usesPositionColorsAtom,
  warningCountByDateAtom,
} from "../../stores";
import { DateOnlyTable } from "./DateOnlyTable";
import { buildDateOnlyWeeks } from "./script";
import { WeekPeriodBar } from "./WeekPeriodBar";
import { WeekRail } from "./WeekRail";

const findWeekIndexOfDate = (weeks: ReturnType<typeof buildDateOnlyWeeks>, iso: string) =>
  weeks.findIndex((week) => week.dates.some((date) => date.inRange && date.iso === iso));

export const DateOnlyView = () => {
  const config = useAtomValue(shiftConfigAtom);
  const shifts = useAtomValue(shiftsAtom);
  const issueCounts = useAtomValue(issueCountByDateAtom);
  const warningCounts = useAtomValue(warningCountByDateAtom);
  const assign = useSetAtom(assignDateOnlyAtom);
  const changePosition = useSetAtom(changeDateOnlyPositionAtom);
  const removeAssignment = useSetAtom(removeDateOnlyAssignmentAtom);
  // 連絡事項の列と角の印は、表示設定に従う。たたむ人の判定は、表示設定で変わらないよう、すべての連絡事項で行う。
  const dateNotes = useShiftDateNotes();
  const allDateNotes = useAllShiftDateNotes();
  const usesPositionColors = useAtomValue(usesPositionColorsAtom);
  const isPositionSelectable = useAtomValue(isPositionSelectableAtom);
  // くわしく表示のときだけ値を持つ。スタッフ向けの確定シフトでは空になる。
  const staffingViews = useAtomValue(dayStaffingViewByDateAtom);

  const { dates, holidays, isReadOnly, staffs } = config;
  // 割り当て済みのピルのメニューには、有効なポジションだけを出す。削除したあとも勤務が使っているポジションは選べない。
  const positions = useAtomValue(activePositionsAtom);
  // 日付選択は、勤務や希望があってもなくても、スタッフのページで決めた並び順のままにする。
  const sortedStaffs = useMemo(() => [...staffs].sort(compareDefaultStaffOrder), [staffs]);
  const isConfirmedDisplay = config.displayMode === "confirmed";
  const weeks = useMemo(() => buildDateOnlyWeeks(dates), [dates]);
  const [selectedWeekIndex, setSelectedWeekIndex] = useState(0);
  const selectedWeek = weeks[selectedWeekIndex] ?? weeks[0];
  const visibleDates = selectedWeek?.dates ?? [];
  const selectedDate = useAtomValue(selectedDateAtom);
  const didInitWeek = useRef(false);
  const dateFocusRequest = useAtomValue(dateFocusRequestAtom);
  // 開く前に頼まれていた日は、開いたときの週を決めるのに使わない。
  const handledDateFocusRequestRef = useRef(dateFocusRequest);

  useRestoreRememberedWorkPosition();

  useEffect(() => {
    if (didInitWeek.current || !selectedDate || weeks.length === 0) return;
    didInitWeek.current = true;
    const index = findWeekIndexOfDate(weeks, selectedDate);
    if (index > 0) setSelectedWeekIndex(index);
  }, [selectedDate, weeks]);

  // 確認事項の一覧や通知の前の確認からある日を開いたときは、その日を含む週を出す。
  // 週の一覧でほかの週へ移ったあとに、選んでいる日と同じ日を開いたときも、その日の週へ戻す。
  useEffect(() => {
    if (!dateFocusRequest || handledDateFocusRequestRef.current === dateFocusRequest) return;
    handledDateFocusRequestRef.current = dateFocusRequest;
    const index = findWeekIndexOfDate(weeks, dateFocusRequest.date);
    if (index >= 0) setSelectedWeekIndex(index);
  }, [dateFocusRequest, weeks]);

  // 確定後に、表示中の週でシフトを前回の通知から変えた人。休み希望でもたたまず、頭文字の丸に点を出す。
  const changedStaffIdsByDate = useAtomValue(confirmationMarksAtom)?.changedStaffIdsByDate;
  const changedStaffIdsInWeek = useMemo(
    () => new Set(visibleDates.flatMap((date) => [...(changedStaffIdsByDate?.get(date.iso) ?? [])])),
    [changedStaffIdsByDate, visibleDates],
  );

  const buildPresentation = useCallback(
    (foldedStaffIds?: ReadonlySet<string>) =>
      buildDateOnlyWeekPresentation({
        staffs: sortedStaffs,
        shifts,
        dates: visibleDates,
        holidays,
        isConfirmedDisplay,
        usesPositionColors,
        // ピルの中身には、削除したあとも勤務が使っているポジションも引く。打ち消し線で出すためである。
        positions: config.positions,
        getNote: allDateNotes.getNote,
        changedStaffIds: changedStaffIdsInWeek,
        foldedStaffIds,
      }),
    [
      allDateNotes.getNote,
      changedStaffIdsInWeek,
      config.positions,
      holidays,
      isConfirmedDisplay,
      shifts,
      sortedStaffs,
      usesPositionColors,
      visibleDates,
    ],
  );
  // 「休み希望」にまとめる人は、週を開いたときに決め、開いている間は勤務を入れても外しても動かさない。
  const foldedStaffIds = useFoldedStaffIdsWhileOpen([visibleDates[0]?.iso, isConfirmedDisplay], () =>
    toFoldedStaffIds(buildPresentation().foldedGroup?.rows),
  );
  const presentation = useMemo(() => buildPresentation(foldedStaffIds), [buildPresentation, foldedStaffIds]);
  // 表示中の週の営業日の人数。くわしく表示でない場合と、スタッフ向けの確定シフトではnullにする。
  const staffing = useMemo(() => {
    const views = visibleDates.flatMap((date) => {
      const view = date.inRange ? staffingViews.get(date.iso) : undefined;
      return view ? [view] : [];
    });
    return views.length > 0 ? buildDateOnlyStaffingPresentation(views) : null;
  }, [staffingViews, visibleDates]);
  // 充足率は、必要人数が1つでもある週にだけ出す。
  const fulfillment =
    staffing && staffing.percent !== null ? { percent: staffing.percent, isFulfilled: staffing.isFulfilled } : null;

  useEffect(() => {
    if (selectedWeekIndex >= weeks.length) setSelectedWeekIndex(0);
  }, [selectedWeekIndex, weeks.length]);

  return (
    <Flex flex={1} minH={0} overflow="hidden" bg="gray.50">
      <WeekRail
        weeks={weeks}
        selectedIndex={selectedWeekIndex}
        issueCounts={issueCounts}
        warningCounts={warningCounts}
        onSelect={setSelectedWeekIndex}
      />
      <Flex direction="column" flex={1} minW={0} minH={0}>
        <WeekPeriodBar periodLabel={selectedWeek?.label ?? ""} fulfillment={fulfillment} />
        <Box flex={1} minH={0} overflow="auto" bg="gray.50" display="flex" flexDirection="column">
          <DateOnlyTable
            // 「休み希望」のまとまりは、週を変えるたびに閉じた状態へ戻す。
            key={selectedWeek?.key}
            presentation={presentation}
            changedStaffIdsInWeek={changedStaffIdsInWeek}
            staffing={staffing}
            staffingViews={staffingViews}
            isReadOnly={isReadOnly}
            usesPositionColors={usesPositionColors}
            isPositionSelectable={isPositionSelectable}
            positions={positions}
            showsNoteColumn={dateNotes.hasNotes}
            noteCountByDate={dateNotes.countByDate}
            onAssign={(staff, date) => assign({ staff, date })}
            onChangePosition={(staff, date, positionId) => changePosition({ staff, date, positionId })}
            onRemove={(staff, date) => removeAssignment({ staffId: staff.id, date })}
          />
          <ShiftFormScrollEnd />
        </Box>
      </Flex>
    </Flex>
  );
};
