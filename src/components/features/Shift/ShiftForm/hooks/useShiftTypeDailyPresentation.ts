import { useAtomValue } from "jotai";
import { useCallback, useMemo } from "react";
import { indexShiftsByStaffId } from "@/src/domains/shift/shiftLookup";
import { buildShiftTypeDailyPresentation, buildShiftTypeStaffingPresentation } from "../shiftTypeDailyPresentation";
import { useDayStaffingView } from "../staffingParts";
import {
  confirmationChangedStaffIdsForSelectedDateAtom,
  dailySortedStaffsAtom,
  selectedDateAtom,
  shiftConfigAtom,
  shiftsForSelectedDateAtom,
  usesPositionColorsAtom,
} from "../stores";
import { toFoldedStaffIds, useFoldedStaffIdsWhileOpen } from "./useFoldedStaffIdsWhileOpen";

/** パターン選択の日別の表（PCとスマートフォン）に出す、選んでいる日の内容。 */
export const useShiftTypeDailyPresentation = () => {
  const config = useAtomValue(shiftConfigAtom);
  const shiftsForDate = useAtomValue(shiftsForSelectedDateAtom);
  const sortedStaffs = useAtomValue(dailySortedStaffsAtom);
  const selectedDate = useAtomValue(selectedDateAtom);
  const usesPositionColors = useAtomValue(usesPositionColorsAtom);
  // 人数と過不足を出す日（くわしく表示の営業日）だけ値が入る。シンプル表示、定休日、スタッフ向けの確定シフトではnullになる。
  const staffingView = useDayStaffingView(selectedDate);
  // 前回の通知からシフトが変わった人は、休み希望でもまとめない。
  const changedStaffIds = useAtomValue(confirmationChangedStaffIdsForSelectedDateAtom);

  const { submissionPattern, positions } = config;
  const isConfirmedDisplay = config.displayMode === "confirmed";

  const buildPresentation = useCallback(
    (foldedStaffIds?: ReadonlySet<string>) =>
      buildShiftTypeDailyPresentation({
        submissionPattern,
        shifts: shiftsForDate,
        staffs: sortedStaffs,
        shiftByStaffId: indexShiftsByStaffId(shiftsForDate),
        isConfirmedDisplay,
        usesPositionColors,
        positions,
        changedStaffIds,
        foldedStaffIds,
      }),
    [
      changedStaffIds,
      isConfirmedDisplay,
      positions,
      shiftsForDate,
      sortedStaffs,
      submissionPattern,
      usesPositionColors,
    ],
  );
  // 「休み希望」にまとめる人は、その日を開いたときに決め、開いている間は勤務を入れても外しても動かさない。
  const foldedStaffIds = useFoldedStaffIdsWhileOpen([selectedDate, isConfirmedDisplay], () =>
    toFoldedStaffIds(buildPresentation().restGroup?.rows),
  );
  const presentation = useMemo(() => buildPresentation(foldedStaffIds), [buildPresentation, foldedStaffIds]);
  const staffing = useMemo(
    () =>
      staffingView
        ? buildShiftTypeStaffingPresentation(
            staffingView,
            presentation.options.map(({ option }) => option),
          )
        : null,
    [presentation.options, staffingView],
  );
  // テンプレートの選択は、必要人数のない日でも、店舗にテンプレートがあれば出す。その日にテンプレートを当てられるようにするためである。
  const showsTemplate =
    staffingView !== null && (staffingView.hasRequirements || (config.staffing?.templates.length ?? 0) > 0);

  return { presentation, staffing, staffingView, showsTemplate };
};
