import { useBlocker } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { filterDetailPositions } from "@/convex/position/service";
import {
  type AssignmentIssue,
  parseShiftAssignmentValidationError,
  validateShiftAssignments,
} from "@/convex/shiftBoard/validation";
import {
  type ReminderStatus,
  type ShiftDateNote,
  type ShiftFormConfirmationMarks,
  type ShiftFormStaffing,
  shouldDefaultToDetailMode,
} from "@/src/components/features/Shift/ShiftForm";
import { showErrorToast, showSuccessToast } from "@/src/components/shared/feedback";
import type { ConfirmSelectTarget } from "@/src/components/shared/ShiftConfirmationContent";
import { getEditableEndMinutes, getEditableStartMinutes } from "@/src/components/shared/ShiftTimeline/timelineGeometry";
import { useDialog } from "@/src/components/ui/Dialog";
import { toaster } from "@/src/components/ui/toaster";
import { type AssignmentWarning, computeAssignmentWarnings } from "@/src/domains/shift/assignmentWarnings";
import { type BuildAssignmentsOptions, buildAssignments } from "@/src/domains/shift/buildAssignments";
import { DEFAULT_POSITION } from "@/src/domains/shift/constants";
import {
  formatDateTime,
  formatDateTimeWithWeekday,
  formatDateWithWeekday,
  getDateRange,
  isPastShiftPeriod,
} from "@/src/domains/shift/date";
import { isAssignmentsEqual } from "@/src/domains/shift/isAssignmentsEqual";
import { filterActivePositions, toDisplayShifts } from "@/src/domains/shift/operations";
import { collectNewcomerStaffIdsByPositionId } from "@/src/domains/shift/positionSkills";
import {
  listNewcomerOnlyPeriods,
  listShortagePeriods,
  type NewcomerOnlyPeriod,
  type StaffingPeriodPattern,
} from "@/src/domains/shift/staffing";
import type { ShiftData, StaffType } from "@/src/domains/shift/types";
import { useDeadlineActive } from "@/src/hooks/useDeadlineActive";
import { useShopMutation } from "@/src/hooks/useShopMutation";
import { useShopQuery } from "@/src/hooks/useShopQuery";
import { useSingleFlight } from "@/src/hooks/useSingleFlight";
import { getConvexErrorCode } from "@/src/lib/convex/error";
import { trackAppError, trackProductEvent } from "@/src/lib/webMeasurement";
import { useManagerShopScope } from "@/src/providers/ManagerShopScopeProvider";
import type { ShiftBoardData, ShiftBoardStaffingData } from "../types";
import { buildShiftData, toShiftFormPositions } from "./buildShiftData";
import {
  buildBaselineFromSentAssignments,
  buildConfirmationChangeList,
  type ConfirmationBaseline,
  type ConfirmationChanges,
  type ConfirmationLabelContext,
  type CurrentAssignment,
  computeConfirmationChanges,
  EMPTY_CONFIRMATION_CHANGES,
  intersectConfirmationChanges,
} from "./confirmationChanges";
import { buildRequestMismatchList, buildStaffingCheckList } from "./confirmChecks";
import { buildShiftBoardExportData, resolveExportStaffs, type ShiftBoardExportData } from "./exportData";
import { toDayStaffingRequirement, toPositionSkillsByStaffId, toShiftFormStaffing } from "./staffingAdapter";
import type { ShiftBoardPageViewProps } from "./types";
import { useShiftBoardDetailActions } from "./useShiftBoardDetailActions";
import { visibleAssignmentWarnings, visibleStaffingPeriods } from "./warningVisibility";

const PAST_SHIFT_SAVE_ERROR = "過去のシフトは保存できません";
const PAST_SHIFT_NOTIFY_ERROR = "過去のシフトはスタッフに通知できません";

export function getShiftBoardReadOnlyReason(reason: ShiftBoardData["businessWriteBlockReason"]): string {
  switch (reason) {
    case "paymentResultPending":
      return "支払い結果を確認中のため、シフトを変更できません。";
    case "usageLimitExceeded":
      return "現在のプラン上限を超えているため、シフトを変更できません。\n組織設定で利用人数・店舗・管理者を整理するか、プランを変更してください。";
    case "usageLimitEvaluationUnavailable":
      return "現在の利用数を安全に確認できないため、シフトを変更できません。\n組織設定で利用人数・店舗・管理者を確認してください。";
    case null:
      return "現在、このシフトは変更できません。";
  }
}

type ResolveReminderStatusInput = {
  lastReminderSentAt: number | null;
  reminderScheduledAt: number | null;
  isReminderScheduleActive: boolean;
};

export function resolveReminderStatus({
  lastReminderSentAt,
  reminderScheduledAt,
  isReminderScheduleActive,
}: ResolveReminderStatusInput): ReminderStatus {
  if (lastReminderSentAt !== null) {
    return {
      kind: "sent",
      label: `${formatDateTimeWithWeekday(lastReminderSentAt)}に催促通知を送りました`,
    };
  }
  if (reminderScheduledAt === null) {
    return {
      kind: "none",
      label: "自動催促の予定はありません",
    };
  }
  if (isReminderScheduleActive) {
    return {
      kind: "scheduled",
      label: "提出期限の前日17時に催促します",
    };
  }
  return { kind: "unconfirmed" };
}

const generatePeriodLabel = (dates: string[]): string => {
  if (dates.length === 0) return "";
  return `${formatDateWithWeekday(dates[0])}〜${formatDateWithWeekday(dates[dates.length - 1])}のシフト`;
};

/**
 * シフト表を開くときの表示（trueは「くわしく」）を決める。
 * サーバーが募集の記録、保存済みの勤務、店舗が最後に選んだ表示の順で決めた値を使い、決まらなければ店舗の設定から決める。
 * ページが開き直すかを決めるためにも使うので、開いた時点のデータだけから決める。
 */
export function resolveInitialDetailMode(data: ShiftBoardData, staffing: ShiftBoardStaffingData | undefined): boolean {
  if (data.shiftDetailMode !== undefined && data.shiftDetailMode !== null) return data.shiftDetailMode;
  // 休憩を扱うのは時間指定だけである。
  const breakRule = data.submissionPattern.kind === "time" ? (staffing?.breakRule ?? null) : null;
  return shouldDefaultToDetailMode({
    positionCount: filterActivePositions(data.positions).length,
    staffing: staffing ? toShiftFormStaffing(staffing, breakRule) : undefined,
    hasStaffProfiles: (staffing?.staffProfiles ?? []).some((profile) => profile.positionSkills.length > 0),
  });
}

/** 取得中の日付メモ。出力ボタンを押した時点のメモを出力へ渡すため、取得中は出力を止める。 */
export type ShiftBoardDateNotes = readonly ShiftDateNote[] | "loading";
const EMPTY_DATE_NOTES: readonly ShiftDateNote[] = [];

export const useShiftBoardPageController = (
  data: ShiftBoardData,
  recruitmentId: Id<"recruitments">,
  onExport?: (data: ShiftBoardExportData) => void,
  dateNotes: ShiftBoardDateNotes = EMPTY_DATE_NOTES,
  staffing?: ShiftBoardStaffingData,
  /** 前回スタッフに通知した勤務。読み込み中はundefined、確定前の募集ではnull。 */
  confirmationBaseline?: ConfirmationBaseline | null,
  /** 出力画面を同じ画面で開き、シフト表を離れる環境か。 */
  exportLeavesPage = false,
): ShiftBoardPageViewProps => {
  const isDateNotesLoading = dateNotes === "loading";
  const loadedDateNotes = isDateNotesLoading ? EMPTY_DATE_NOTES : dateNotes;
  const managerShopScope = useManagerShopScope();
  const expectedEditVersion = useRef(data.recruitment.editVersion ?? 0).current;
  const [hasStaleError, setHasStaleError] = useState(false);
  const isRecruitmentChanged = hasStaleError || expectedEditVersion !== (data.recruitment.editVersion ?? 0);
  const isReloadingRef = useRef(false);
  // 画面が操作している店舗。店舗を特定できない利用箇所では、出力と「くわしく」表示の操作を出さない。
  const shopScope = managerShopScope?.shopId === data.shopId ? managerShopScope : null;
  const exportOrganizationId = shopScope?.expectedOrganizationId;
  const saveShiftAssignments = useShopMutation(api.shiftBoard.mutations.saveShiftAssignments);
  const confirmRecruitmentMutation = useShopMutation(api.shiftBoard.mutations.confirmRecruitment);

  const confirmedAt = data.recruitment.confirmedAt ? new Date(data.recruitment.confirmedAt) : null;
  const isConfirmed = data.recruitment.status === "confirmed";
  const isReadOnly = !data.canWriteBusinessData || isRecruitmentChanged;
  const readOnlyReason = isReadOnly ? getShiftBoardReadOnlyReason(data.businessWriteBlockReason) : null;
  const isPastShiftNow = useCallback(() => isPastShiftPeriod(data.recruitment.periodEnd), [data.recruitment.periodEnd]);

  const dates = useMemo(
    () => getDateRange(data.recruitment.periodStart, data.recruitment.periodEnd),
    [data.recruitment.periodStart, data.recruitment.periodEnd],
  );
  const periodLabel = useMemo(() => generatePeriodLabel(dates), [dates]);
  const staffProfiles = staffing?.staffProfiles;
  const positionSkillsByStaffId = useMemo(() => toPositionSkillsByStaffId(staffProfiles), [staffProfiles]);
  // スタッフのページで決めた並び順を、シフト表の並びの第2キーにする。並び順に載っていない人は、登録順で末尾に置く。
  const displayOrderByStaffId = useMemo(
    () => new Map((data.exportStaffOrder ?? []).map((staffId, index) => [staffId, index] as const)),
    [data.exportStaffOrder],
  );
  const staffs: StaffType[] = useMemo(() => {
    return (
      data.staffs
        .map((staff): StaffType => {
          const positionSkills = positionSkillsByStaffId.get(staff._id);
          const displayOrder = displayOrderByStaffId.get(staff._id);
          return {
            id: staff._id,
            name: staff.isRemoved ? `${staff.name}（削除済み）` : staff.name,
            isSubmitted: staff.isSubmitted,
            isRemoved: staff.isRemoved,
            createdAt: staff.createdAt,
            ...(displayOrder !== undefined ? { displayOrder } : {}),
            ...(positionSkills ? { positionSkills } : {}),
          };
        })
        // 並び順のない人どうしは、サーバーが返した順（登録順）のままにする。並べ替えは安定である。
        .sort((a, b) => (a.displayOrder ?? Number.POSITIVE_INFINITY) - (b.displayOrder ?? Number.POSITIVE_INFINITY))
    );
  }, [data.staffs, displayOrderByStaffId, positionSkillsByStaffId]);
  // 削除したあとも勤務が使っているポジションは、「洗い場（削除済み）」の形の名前と決まった灰色で、削除済みの印を付けて渡す。
  const positions = useMemo(
    () => (data.positions.length > 0 ? toShiftFormPositions(data.positions) : [DEFAULT_POSITION]),
    [data.positions],
  );
  const assignmentBuildOptions = useMemo<BuildAssignmentsOptions<Id<"positions">>>(() => {
    const defaultPositionId = data.positions.find((position) => position.isDefault)?._id;
    return {
      submissionPatternKind: data.submissionPattern.kind,
      ...(defaultPositionId ? { defaultPositionId } : {}),
    };
  }, [data.positions, data.submissionPattern.kind]);
  const breakRuleMinWorkMinutes = staffing?.breakRule?.minWorkMinutes;
  const breakRuleBreakMinutes = staffing?.breakRule?.breakMinutes;
  // 休憩を扱うのは時間指定だけである。パターン選択と日付選択は、店舗に休憩の決まりが残っていても使わない。
  const usesBreakRule = data.submissionPattern.kind === "time";
  const breakRule = useMemo(
    () =>
      usesBreakRule && breakRuleMinWorkMinutes !== undefined && breakRuleBreakMinutes !== undefined
        ? { minWorkMinutes: breakRuleMinWorkMinutes, breakMinutes: breakRuleBreakMinutes }
        : null,
    [usesBreakRule, breakRuleMinWorkMinutes, breakRuleBreakMinutes],
  );
  const shiftFormStaffing = useMemo<ShiftFormStaffing | undefined>(
    () => (staffing ? toShiftFormStaffing(staffing, breakRule) : undefined),
    [staffing, breakRule],
  );
  // 表示の初期状態は開いた時点で決める。開いたあとで記録や店舗の設定が変わっても、開いている表示は変えない。
  const [initialDetailMode] = useState(() => resolveInitialDetailMode(data, staffing));
  // 「くわしく」は勤務にポジションを持たせるため、希望から勤務の候補を作らず空で開く。
  // 候補に既定のポジションを入れると、全員が同じポジションに見えるためである。
  const initialShifts = useMemo(
    () => buildShiftData(data, staffs, dates, { createsRequestCandidates: !initialDetailMode }),
    [data, staffs, dates, initialDetailMode],
  );

  const shiftsRef = useRef<ShiftData[]>(initialShifts);
  // 最後に保存した（または初期表示した）シフト。dirty判定の基準
  const baselineShiftsRef = useRef<ShiftData[]>(initialShifts);
  // 確定済みの編集では「開いた時点の確定シフト」から変わったセルだけをwarning表示対象にする。
  // 下書き保存でdirty基準が更新されても、再通知までは確認対象を維持する
  const confirmedWarningBaselineRef = useRef<ShiftData[]>(initialShifts);
  const isFormInitializedRef = useRef(false);
  const pendingWriteCountRef = useRef(0);
  // この画面を開いている間に、自動作成で下書きを作ったか。保存では募集へ記録し、確定の計測で、自動作成を経た確定かを分ける。
  const hasAutoCreatedRef = useRef(false);
  const canWriteBusinessDataRef = useRef(data.canWriteBusinessData);
  const shopClosedDateSet = useMemo(
    () => new Set(data.recruitment.shopClosedDates),
    [data.recruitment.shopClosedDates],
  );

  // 確定前バリデーション（エラー=確定不可）とワーニング（確認事項=確定はできる助言）。
  // エラーは確定時に表示する。ワーニングは初期表示と編集後に表内バッジ/アイコンへ反映する
  const [validationIssues, setValidationIssues] = useState<AssignmentIssue[]>([]);
  const [validationWarnings, setValidationWarnings] = useState<AssignmentWarning[]>([]);
  // 見習いだけの時間帯（確認事項）。スタッフ1人に結び付かないため、スタッフ別の確認事項とは別に持つ。
  const [newcomerOnlyPeriods, setNewcomerOnlyPeriods] = useState<NewcomerOnlyPeriod[]>([]);
  // 確認事項を数えたときの勤務。確定の前の確認で、希望と勤務を書き、人が足りない時間帯を数えるのに使う。
  const [checkedShifts, setCheckedShifts] = useState<ShiftData[] | null>(null);
  const hasAttemptedConfirmRef = useRef(false);

  const buildSaveAssignments = useCallback(
    (shifts: ShiftData[]) =>
      buildAssignments<Id<"staffs">, Id<"positions">>(shifts, shopClosedDateSet, assignmentBuildOptions),
    [assignmentBuildOptions, shopClosedDateSet],
  );

  // 確定後の変更。前回スタッフに通知した勤務と、編集中の勤務を比べる。
  // 前回通知した勤務を読み込む前と、記録が1件もない募集では比べず、通知の前の確認はこれまでの表示にする。
  const canCompareWithNotified = isConfirmed && !!confirmationBaseline && confirmationBaseline.staffs.length > 0;
  // 通知の対象は、店舗に在籍しているシフト対象のスタッフである。外した人は、シフト表に残っていても比べない。
  const notifiedStaffIds = useMemo(
    () => data.staffs.filter((staff) => !staff.isRemoved).map((staff) => staff._id),
    [data.staffs],
  );
  // 「シフト」に入っている勤務は、画面ではポジションなしで持ち、保存で既定のポジションへ入る。
  // 「シフト」は画面のポジションの一覧にないため、保存で入れる先は、前回通知した勤務と一緒に受け取る。
  const defaultPositionId = confirmationBaseline?.defaultPositionId ?? undefined;
  // 通知した直後は、前回通知した内容の記録が追いつくまで、送った勤務も比べる相手にする。
  const sentAssignmentsRef = useRef<CurrentAssignment[] | null>(null);
  const computeConfirmationChangesFor = useCallback(
    (shifts: ShiftData[]): ConfirmationChanges => {
      if (!canCompareWithNotified || !confirmationBaseline) return EMPTY_CONFIRMATION_CHANGES;
      const params = {
        staffIds: notifiedStaffIds,
        currentAssignments: buildSaveAssignments(shifts),
        submissionPatternKind: data.submissionPattern.kind,
        defaultPositionId,
      };
      const changes = computeConfirmationChanges({ ...params, baseline: confirmationBaseline });
      const sentAssignments = sentAssignmentsRef.current;
      if (!sentAssignments) return changes;
      const sentBaseline = buildBaselineFromSentAssignments(notifiedStaffIds, sentAssignments, defaultPositionId);
      return intersectConfirmationChanges(changes, computeConfirmationChanges({ ...params, baseline: sentBaseline }));
    },
    [
      buildSaveAssignments,
      canCompareWithNotified,
      confirmationBaseline,
      data.submissionPattern.kind,
      defaultPositionId,
      notifiedStaffIds,
    ],
  );
  const [confirmationChanges, setConfirmationChanges] = useState<ConfirmationChanges>(() =>
    computeConfirmationChangesFor(initialShifts),
  );
  // 前回通知した勤務が届いたり変わったりしたら、編集中の勤務と比べ直す。
  useEffect(() => {
    setConfirmationChanges(computeConfirmationChangesFor(shiftsRef.current));
  }, [computeConfirmationChangesFor]);

  const validateCurrentShifts = useCallback(
    (shifts: ShiftData[]) =>
      validateShiftAssignments({
        assignments: buildSaveAssignments(shifts),
        periodStart: data.recruitment.periodStart,
        periodEnd: data.recruitment.periodEnd,
        closedDates: data.recruitment.shopClosedDates,
        pattern: data.submissionPattern,
      }),
    [
      buildSaveAssignments,
      data.recruitment.periodStart,
      data.recruitment.periodEnd,
      data.recruitment.shopClosedDates,
      data.submissionPattern,
    ],
  );

  const computeCurrentWarnings = useCallback(
    // 担当外の判定では、「シフト」に入っている勤務を1つ目のポジションの勤務として扱う。
    (shifts: ShiftData[]) =>
      computeAssignmentWarnings({
        shifts: toDisplayShifts(shifts, positions),
        staffs,
        pattern: data.submissionPattern,
        positions,
      }),
    [staffs, data.submissionPattern, positions],
  );

  const computeVisibleWarnings = useCallback(
    (shifts: ShiftData[]) =>
      visibleAssignmentWarnings({
        warnings: computeCurrentWarnings(shifts),
        currentShifts: shifts,
        baselineShifts: confirmedWarningBaselineRef.current,
        closedDateSet: shopClosedDateSet,
        buildAssignmentsOptions: assignmentBuildOptions,
        isConfirmed,
        // 前回通知した内容と比べられるときは、開き直しても消えないよう、通知した内容から変わった勤務に出す。
        ...(canCompareWithNotified
          ? { changedStaffIdsByDate: computeConfirmationChangesFor(shifts).changedStaffIdsByDate }
          : {}),
      }),
    [
      assignmentBuildOptions,
      canCompareWithNotified,
      computeConfirmationChangesFor,
      computeCurrentWarnings,
      isConfirmed,
      shopClosedDateSet,
    ],
  );

  // 見習いだけの時間帯と人が足りない時間帯を数える範囲。数えるのは、いま在籍しているシフト対象のスタッフの勤務だけで、定休日は含めない。
  const staffingPeriodPattern = useMemo<StaffingPeriodPattern>(() => {
    const pattern = data.submissionPattern;
    return pattern.kind === "time"
      ? {
          kind: "time",
          startMinutes: getEditableStartMinutes(data.timeRange),
          endMinutes: getEditableEndMinutes(data.timeRange),
        }
      : pattern.kind === "shiftType"
        ? { kind: "shiftType", optionIds: pattern.options.map((option) => option.id) }
        : { kind: "dateOnly" };
  }, [data.submissionPattern, data.timeRange]);
  const buildStaffingPeriodInput = useCallback(
    (shifts: ShiftData[]) => {
      const activeStaffIds = new Set(staffs.filter((staff) => !staff.isRemoved).map((staff) => staff.id));
      return {
        // 「シフト」に入っている勤務は、1つ目のポジションの勤務として数える。
        shifts: toDisplayShifts(shifts, positions).filter((shift) => activeStaffIds.has(shift.staffId)),
        dates: dates.filter((date) => !shopClosedDateSet.has(date)),
        // 削除したあとも勤務が使っているポジションは、人数に数えない。
        positionIds: filterActivePositions(positions).map((position) => position.id),
        pattern: staffingPeriodPattern,
      };
    },
    [dates, positions, shopClosedDateSet, staffingPeriodPattern, staffs],
  );
  // 確定済みのシフトでは、スタッフ別の確認事項と同じく、勤務を変えた日のものだけを出す。
  const visibleOnChangedDates = useCallback(
    <T extends { date: string }>(periods: T[], shifts: ShiftData[]): T[] =>
      visibleStaffingPeriods({
        periods,
        currentShifts: shifts,
        baselineShifts: confirmedWarningBaselineRef.current,
        closedDateSet: shopClosedDateSet,
        buildAssignmentsOptions: assignmentBuildOptions,
        isConfirmed,
        ...(canCompareWithNotified
          ? { changedStaffIdsByDate: computeConfirmationChangesFor(shifts).changedStaffIdsByDate }
          : {}),
      }),
    [assignmentBuildOptions, canCompareWithNotified, computeConfirmationChangesFor, isConfirmed, shopClosedDateSet],
  );

  const computeVisibleNewcomerOnlyPeriods = useCallback(
    (shifts: ShiftData[]) =>
      visibleOnChangedDates(
        listNewcomerOnlyPeriods({
          ...buildStaffingPeriodInput(shifts),
          newcomerStaffIdsByPositionId: collectNewcomerStaffIdsByPositionId(staffs),
        }),
        shifts,
      ),
    [buildStaffingPeriodInput, staffs, visibleOnChangedDates],
  );

  // 人が足りない時間帯は、必要人数を使う「くわしく」でだけ数える。
  const staffingRequirementByDate = useMemo(
    () =>
      new Map(
        (shiftFormStaffing?.days ?? []).flatMap((day) => {
          const requirement = toDayStaffingRequirement(day.requirements);
          return requirement ? [[day.date, requirement] as const] : [];
        }),
      ),
    [shiftFormStaffing],
  );
  const computeVisibleShortagePeriods = useCallback(
    (shifts: ShiftData[]) =>
      initialDetailMode
        ? visibleOnChangedDates(
            listShortagePeriods({ ...buildStaffingPeriodInput(shifts), requirementByDate: staffingRequirementByDate }),
            shifts,
          )
        : [],
    [buildStaffingPeriodInput, initialDetailMode, staffingRequirementByDate, visibleOnChangedDates],
  );

  // 確認事項（スタッフ別と、見習いだけの時間帯）を再評価し、表内のバッジとアイコン、確定の確認へ反映する。
  // 確定の前の確認で使うため、数えたときの勤務も残す。
  const refreshWarnings = useCallback(
    (shifts: ShiftData[]) => {
      setValidationWarnings(computeVisibleWarnings(shifts));
      setNewcomerOnlyPeriods(computeVisibleNewcomerOnlyPeriods(shifts));
      setCheckedShifts(shifts);
    },
    [computeVisibleWarnings, computeVisibleNewcomerOnlyPeriods],
  );

  // 開いたときに確定済みだった募集で、前回通知した勤務があとから届いたときは、確認事項も通知した内容と比べ直す。
  // シフト表は前回通知した勤務を待たずに出すため、届く前に出した確認事項は、開いた時点からの変更しか見ていない。
  // この画面で初めて確定した募集は、確認した確認事項を残すため比べ直さない。
  const wasConfirmedAtOpenRef = useRef(isConfirmed);
  useEffect(() => {
    if (!canCompareWithNotified || !wasConfirmedAtOpenRef.current || !isFormInitializedRef.current) return;
    refreshWarnings(shiftsRef.current);
  }, [canCompareWithNotified, refreshWarnings]);

  const clearWarnings = useCallback(() => {
    setValidationWarnings([]);
    setNewcomerOnlyPeriods([]);
    setCheckedShifts(null);
  }, []);

  // エラー（確定不可）と確認事項（助言）をまとめて再評価し、一覧・バッジ・ハイライトに反映する。
  // 確定可否の判定に使えるよう、評価したエラーを返す
  const revalidate = useCallback(
    (shifts: ShiftData[]) => {
      const issues = validateCurrentShifts(shifts);
      setValidationIssues(issues);
      refreshWarnings(shifts);
      return issues;
    },
    [validateCurrentShifts, refreshWarnings],
  );

  const handleShiftsChange = useCallback(
    (shifts: ShiftData[]) => {
      shiftsRef.current = shifts;
      setConfirmationChanges(computeConfirmationChangesFor(shifts));
      // ShiftFormはマウント時にatom初期値([])→initialShiftsの順で通知してくる。
      // initialShifts（参照一致）を受け取って初めてユーザー編集を検知できる状態になる
      if (shifts === baselineShiftsRef.current) {
        isFormInitializedRef.current = true;
        // 確定シフトを開き直しただけなら、前回の通知（比べられないときは開いた時点）から変わっていない勤務の確認事項は出さない。
        refreshWarnings(shifts);
        if (!hasAttemptedConfirmRef.current) return;
      }
      if (hasAttemptedConfirmRef.current) {
        revalidate(shifts);
        return;
      }
      if (isFormInitializedRef.current) {
        refreshWarnings(shifts);
      }
    },
    [computeConfirmationChangesFor, refreshWarnings, revalidate],
  );

  const dismissValidationIssues = useCallback(() => {
    hasAttemptedConfirmRef.current = false;
    setValidationIssues([]);
  }, []);

  // サーバー側バリデーションエラー（二重防御）をエラー一覧UIへマップする。
  // 構造化エラーでなければ従来通りtoastにフォールバックする
  const handleMutationError = useCallback((error: unknown) => {
    if (getConvexErrorCode(error) === "RECRUITMENT_CHANGED" || parseShiftAssignmentValidationError(error)) {
      trackAppError("section", error);
    }
    if (getConvexErrorCode(error) === "RECRUITMENT_CHANGED") {
      setHasStaleError(true);
      return true;
    }
    const issues = parseShiftAssignmentValidationError(error);
    if (issues) {
      hasAttemptedConfirmRef.current = true;
      setValidationIssues(issues);
      return true;
    }
    showErrorToast(error);
    return false;
  }, []);

  const confirmModal = useDialog();
  const unsubmittedDialog = useDialog();

  // 前回の確定通知が届いていない人。読む件数が多いため、通知の前の確認を開いている間だけ読む。
  const undelivered = useShopQuery(
    api.shiftBoard.queries.getShiftConfirmationUndelivered,
    canCompareWithNotified && confirmModal.isOpen ? { recruitmentId } : "skip",
  );
  const staffNameById = useMemo(
    () => new Map(data.staffs.map((staff) => [staff._id, staff.name] as const)),
    [data.staffs],
  );
  // 変更前と変更後は、スタッフに届く確定通知と同じ書き方にする。保存すると開いている表示が募集に記録されるため、開いた表示で決める。
  const confirmationLabelContext = useMemo<ConfirmationLabelContext>(() => {
    const detailPositions = filterDetailPositions(data.positions);
    const pattern = data.submissionPattern;
    return {
      pattern:
        pattern.kind === "shiftType"
          ? { kind: "shiftType", options: pattern.options }
          : pattern.kind === "dateOnly"
            ? { kind: "dateOnly" }
            : { kind: "time" },
      positionNameById:
        initialDetailMode && detailPositions.length >= 2
          ? new Map(detailPositions.map((position) => [position._id, position.name] as const))
          : null,
      defaultPositionName: detailPositions.find((position) => position.isDefault)?.name,
    };
  }, [data.positions, data.submissionPattern, initialDetailMode]);
  const confirmationChangeList = useMemo(
    () => buildConfirmationChangeList(confirmationChanges, staffNameById, confirmationLabelContext),
    [confirmationChanges, confirmationLabelContext, staffNameById],
  );
  // シフトは変わっていないが、前回の通知が届いていないか記録がないため、もう一度通知が届く人がいるか。
  const hasResendOnlyStaff = useMemo(() => {
    const changedStaffIds = new Set(confirmationChanges.staffChanges.map((change) => change.staffId));
    const resendStaffIds = new Set([...(undelivered?.staffIds ?? []), ...confirmationChanges.unrecordedStaffIds]);
    return notifiedStaffIds.some((staffId) => resendStaffIds.has(staffId) && !changedStaffIds.has(staffId));
  }, [confirmationChanges, notifiedStaffIds, undelivered?.staffIds]);
  // シフトが変わった人がいないときは、届いていない人を読み終えるまで、送るものがあるか分からない。
  const isCheckingResendTargets =
    canCompareWithNotified && undelivered === undefined && confirmationChangeList.length === 0;
  const hasNothingToNotify =
    canCompareWithNotified && undelivered !== undefined && confirmationChangeList.length === 0 && !hasResendOnlyStaff;
  // 初回は対象期間と通知方法を示す。再送だけの場合は、シフトが変わった人への案内を省く。
  const confirmDescription = !isConfirmed
    ? `${periodLabel}を、スタッフにメールまたはLINEでお知らせします。`
    : canCompareWithNotified && confirmationChangeList.length === 0 && hasResendOnlyStaff
      ? "前回の送信が完了していないスタッフや、前回の記録を確認できないスタッフに、確定シフトを再送します。"
      : "勤務日や勤務時間などが変わったスタッフに通知します。\n前回の送信が完了していない人や、前回の記録を確認できない人も対象です。";
  const unsubmittedNames = useMemo(
    () => data.staffs.filter((staff) => !staff.isSubmitted).map((staff) => staff.name),
    [data.staffs],
  );
  // 確定前に確認する希望外の勤務と、時間帯別の人数とポジション。確認を開いている間だけ作る。
  const requestMismatchList = useMemo(
    () =>
      confirmModal.isOpen && checkedShifts
        ? buildRequestMismatchList({
            warnings: validationWarnings,
            shifts: checkedShifts,
            assignments: buildSaveAssignments(checkedShifts),
            staffNameById,
            labelContext: confirmationLabelContext,
            defaultPositionId,
          })
        : [],
    [
      buildSaveAssignments,
      checkedShifts,
      confirmModal.isOpen,
      confirmationLabelContext,
      defaultPositionId,
      staffNameById,
      validationWarnings,
    ],
  );
  const staffingCheckList = useMemo(
    () =>
      confirmModal.isOpen && checkedShifts
        ? buildStaffingCheckList({
            shortagePeriods: computeVisibleShortagePeriods(checkedShifts),
            newcomerOnlyPeriods,
            warnings: validationWarnings,
            positions,
            options: data.submissionPattern.kind === "shiftType" ? data.submissionPattern.options : undefined,
            staffNameById,
          })
        : [],
    [
      checkedShifts,
      computeVisibleShortagePeriods,
      confirmModal.isOpen,
      data.submissionPattern,
      newcomerOnlyPeriods,
      positions,
      staffNameById,
      validationWarnings,
    ],
  );
  // 閉じる動きの間は、開いていたときの内容を出し続ける。通知したあと、閉じきる前に「通知する変更はありません」へ変わって見えないようにする。
  const confirmContent = {
    hasNothingToNotify,
    isCheckingResendTargets,
    description: confirmDescription,
    // 確定したあとは提出の受付が閉じているため、再通知では未提出の人を出さない。
    unsubmittedNames: isConfirmed ? [] : unsubmittedNames,
    changes: confirmationChangeList,
    requestMismatches: requestMismatchList,
    staffingItems: staffingCheckList,
  };
  const confirmContentWhileOpenRef = useRef(confirmContent);
  if (confirmModal.isOpen) confirmContentWhileOpenRef.current = confirmContent;
  const shownConfirmContent = confirmModal.isOpen ? confirmContent : confirmContentWhileOpenRef.current;
  const confirmationMarks = useMemo<ShiftFormConfirmationMarks | null>(
    () =>
      canCompareWithNotified
        ? {
            changedStaffCount: confirmationChanges.staffChanges.length,
            changedStaffIdsByDate: confirmationChanges.changedStaffIdsByDate,
          }
        : null,
    [canCompareWithNotified, confirmationChanges],
  );
  // 確定の前の確認の行から、その日を開き（日付選択のPCはその日を含む週）、人に結び付く行ならその人の行へ移る。
  const focusCellRef = useRef<((date: string, staffId?: string) => void) | null>(null);

  const isReminderScheduleActive = useDeadlineActive(data.recruitment.reminderScheduledAt);
  const reminderStatus = useMemo<ReminderStatus>(
    () =>
      resolveReminderStatus({
        lastReminderSentAt: data.recruitment.lastReminderSentAt,
        reminderScheduledAt: data.recruitment.reminderScheduledAt,
        isReminderScheduleActive,
      }),
    [data.recruitment.lastReminderSentAt, data.recruitment.reminderScheduledAt, isReminderScheduleActive],
  );

  // 現在のシフトを保存し、dirty判定の基準（baseline）を保存時点に更新する
  const persistCurrentShifts = useCallback(async () => {
    if (isReadOnly) {
      toaster.create({ title: readOnlyReason ?? "現在、このシフトは変更できません", type: "info" });
      return false;
    }
    if (isPastShiftNow()) {
      toaster.create({ title: PAST_SHIFT_SAVE_ERROR, type: "error" });
      return false;
    }
    const shiftsAtSave = shiftsRef.current;
    pendingWriteCountRef.current += 1;
    try {
      // 開いている表示を送り、募集に記録させる。次に開くときは、この表示で開く。
      await saveShiftAssignments({
        recruitmentId,
        expectedEditVersion,
        assignments: buildSaveAssignments(shiftsAtSave),
        includesAutoCreated: hasAutoCreatedRef.current,
        isDetailMode: initialDetailMode,
      });
      baselineShiftsRef.current = shiftsAtSave;
      return true;
    } finally {
      pendingWriteCountRef.current -= 1;
    }
  }, [
    buildSaveAssignments,
    expectedEditVersion,
    initialDetailMode,
    isPastShiftNow,
    isReadOnly,
    readOnlyReason,
    recruitmentId,
    saveShiftAssignments,
  ]);

  // 確定ボタン押下時: フロントで全件評価する。
  // エラーがあれば確認ダイアログを開かず一覧表示。ワーニングは確定をブロックせず、ダイアログ内のサマリーで知らせる。
  const handleConfirmRequest = useCallback(() => {
    if (isReadOnly) {
      toaster.create({ title: readOnlyReason ?? "現在、このシフトは変更できません", type: "info" });
      return;
    }
    if (isPastShiftNow()) {
      toaster.create({ title: PAST_SHIFT_NOTIFY_ERROR, type: "error" });
      return;
    }
    hasAttemptedConfirmRef.current = true;
    const issues = revalidate(shiftsRef.current);
    if (issues.length > 0) {
      trackProductEvent({ kind: "shift_confirm_blocked", reason: issues[0]?.code, count: issues.length });
      return;
    }
    confirmModal.open();
  }, [isPastShiftNow, isReadOnly, readOnlyReason, revalidate, confirmModal]);

  const { run: handleConfirm, isRunning: isConfirming } = useSingleFlight(async () => {
    if (isReadOnly) {
      confirmModal.close();
      toaster.create({ title: readOnlyReason ?? "現在、このシフトは変更できません", type: "info" });
      return;
    }
    if (isPastShiftNow()) {
      confirmModal.close();
      toaster.create({ title: PAST_SHIFT_NOTIFY_ERROR, type: "error" });
      return;
    }
    const shiftsAtSave = shiftsRef.current;
    pendingWriteCountRef.current += 1;
    try {
      await saveShiftAssignments({
        recruitmentId,
        expectedEditVersion,
        assignments: buildSaveAssignments(shiftsAtSave),
        includesAutoCreated: hasAutoCreatedRef.current,
        isDetailMode: initialDetailMode,
      });
      // 保存はこの時点で完了している。後続のconfirmが失敗しても未保存扱い（離脱ブロック）にしない
      baselineShiftsRef.current = shiftsAtSave;
      const result = await confirmRecruitmentMutation({
        recruitmentId,
        expectedEditVersion,
        intent: isConfirmed ? "resend" : "confirm",
      });
      // 送った勤務を、前回通知した内容の記録が追いつくまでの比べる相手にする。
      sentAssignmentsRef.current = buildSaveAssignments(shiftsAtSave);
      setConfirmationChanges(computeConfirmationChangesFor(shiftsRef.current));
      // 初回確定では直前に確認したwarningを残す。再通知では通知済みになるため編集面のwarningをリセットする
      dismissValidationIssues();
      if (isConfirmed) {
        confirmedWarningBaselineRef.current = shiftsAtSave;
        clearWarnings();
      }
      confirmModal.close();
      if (result?.status !== "no_changes") {
        trackProductEvent({
          kind: "shift_confirm",
          intent: isConfirmed ? "resend" : "confirm",
          detailMode: initialDetailMode,
          // 確定後は自動作成できないため、再通知は自動作成を経たものとして数えない。
          // 自動作成した下書きを、別の端末や別の管理者が保存していた場合も、募集の記録から数える。
          usedAutoCreate: !isConfirmed && (hasAutoCreatedRef.current || data.recruitment.draftAutoCreated),
        });
      }
      if (result?.status === "no_changes") {
        toaster.create({ title: "前回の通知から変更されたスタッフはいません", type: "info" });
        return;
      }
      showSuccessToast({
        title: isConfirmed ? "確定シフトの通知を受け付けました" : "シフトを確定しました",
      });
    } catch (error) {
      if (handleMutationError(error)) {
        confirmModal.close();
      }
    } finally {
      pendingWriteCountRef.current -= 1;
    }
  });

  const { run: performSaveDraft, isRunning: isSavingDraft } = useSingleFlight(async () => {
    try {
      const saved = await persistCurrentShifts();
      if (!saved) return;
      trackProductEvent({ kind: "manage_action", target: "shift", action: "save" });
      showSuccessToast({ title: "下書きを保存しました" });
    } catch (error) {
      handleMutationError(error);
    }
  });

  // 未保存の変更（ユーザー編集による割り当ての差分）があるか。
  // シフト申請の到着などサーバー由来のデータ変化はatomに反映されないため、ここではdirty扱いにならない
  const hasUnsavedChanges = useCallback(() => {
    if (isReloadingRef.current) return false;
    if (isReadOnly) return false;
    if (!isFormInitializedRef.current) return false;
    if (shiftsRef.current === baselineShiftsRef.current) return false;
    return !isAssignmentsEqual(
      buildSaveAssignments(shiftsRef.current),
      buildSaveAssignments(baselineShiftsRef.current),
    );
  }, [buildSaveAssignments, isReadOnly]);

  // 離脱時（アプリ内の戻る、メニューや設定への移動、ブラウザバック）に未保存の変更があれば確認ダイアログを表示し、
  // 「保存する」「保存しない」を選ばせる。ダイアログを閉じた場合はその場に留まる
  const blocker = useBlocker({
    shouldBlockFn: () => hasUnsavedChanges(),
    enableBeforeUnload: () => hasUnsavedChanges(),
    withResolver: true,
  });

  useEffect(() => {
    if (canWriteBusinessDataRef.current === data.canWriteBusinessData) return;
    canWriteBusinessDataRef.current = data.canWriteBusinessData;

    // 権限変更時はShiftFormも再初期化されるため、controller側の編集基準も同じserver値へ揃える。
    // editable中の通常のquery更新ではここを通らず、ユーザーの未保存draftを維持する。
    shiftsRef.current = initialShifts;
    baselineShiftsRef.current = initialShifts;
    confirmedWarningBaselineRef.current = initialShifts;
    isFormInitializedRef.current = false;
    hasAttemptedConfirmRef.current = false;
    setValidationIssues([]);
    clearWarnings();

    if (!data.canWriteBusinessData) {
      confirmModal.close();
      blocker.reset?.();
    }
  }, [blocker.reset, clearWarnings, confirmModal.close, data.canWriteBusinessData, initialShifts]);

  const { run: handleSaveAndLeave, isRunning: isSavingAndLeaving } = useSingleFlight(async () => {
    if (isReadOnly) {
      blocker.proceed?.();
      return;
    }
    try {
      const saved = await persistCurrentShifts();
      if (!saved) return;
      trackProductEvent({ kind: "manage_action", target: "shift", action: "save" });
      showSuccessToast({ title: "下書きを保存しました" });
      blocker.proceed?.();
    } catch (error) {
      // 保存に失敗した場合はダイアログを開いたまま留まる
      if (handleMutationError(error)) {
        blocker.reset?.();
      }
    }
  });

  // 表示設定と「くわしく」表示の操作（設定ページ、その日の必要人数、自動作成、表示の切り替え、スタッフの並び替え）。
  const {
    detailActions,
    applyShiftsRef,
    canSwitchDetailMode,
    staffSortMode,
    detailModeSwitchDialog,
    handleDetailModeChange,
    confirmDetailModeSwitch,
    cancelDetailModeSwitch,
  } = useShiftBoardDetailActions({
    data,
    recruitmentId,
    expectedEditVersion,
    staffing,
    shopScope,
    staffs,
    positions,
    isReadOnly,
    isConfirmed,
    hasUnsavedChanges,
    hasAutoCreatedRef,
    handleMutationError,
  });

  const handleOpenExport = useCallback(() => {
    if (!exportOrganizationId) return;
    if (!isFormInitializedRef.current || isDateNotesLoading) {
      toaster.create({ title: "シフト表の読み込みが完了してから出力してください", type: "info" });
      return;
    }
    // stateの再描画前に保存や確定が始まっても、保存途中の内容を別タブで読み込ませない。
    if (pendingWriteCountRef.current > 0 || isSavingDraft || isConfirming || isSavingAndLeaving) {
      toaster.create({ title: "保存・確定の処理が完了してから出力してください", type: "info" });
      return;
    }
    if (!onExport) return;
    // シフト表を離れて出力する環境では、戻ったときに未保存の変更が残らないため、先に保存を求める。
    if (exportLeavesPage && hasUnsavedChanges()) {
      toaster.create({ title: "変更を保存してから出力してください", type: "info" });
      return;
    }
    const exportStaffs = resolveExportStaffs(data);
    if (!exportStaffs) {
      toaster.create({ title: "スタッフの並び順を確認できません。シフト表を開き直してください", type: "error" });
      return;
    }
    onExport(
      buildShiftBoardExportData({
        data,
        staffs: exportStaffs,
        assignments: buildSaveAssignments(shiftsRef.current),
        dateNotes: loadedDateNotes,
        isDetailMode: initialDetailMode,
        staffSortMode,
      }),
    );
  }, [
    exportOrganizationId,
    isConfirming,
    isSavingAndLeaving,
    isSavingDraft,
    isDateNotesLoading,
    loadedDateNotes,
    onExport,
    exportLeavesPage,
    hasUnsavedChanges,
    data,
    buildSaveAssignments,
    initialDetailMode,
    staffSortMode,
  ]);

  return {
    viewModel: {
      isRecruitmentChanged,
      periodLabel,
      confirmedAtLabel: isConfirmed && confirmedAt ? formatDateTime(confirmedAt) : null,
      isConfirmed,
      isReadOnly,
      readOnlyReason,
      exportAction:
        exportOrganizationId && onExport
          ? {
              isDisabled: isSavingDraft || isConfirming || isSavingAndLeaving || isDateNotesLoading,
              opensInNewTab: !exportLeavesPage,
            }
          : null,
      showTimeInputGuide: data.submissionPattern.kind === "time",
      shiftForm: {
        shopId: data.shopId,
        staffs,
        positions,
        initialShifts,
        dates,
        timeRange: data.timeRange,
        holidays: data.recruitment.shopClosedDates,
        submissionPattern: data.submissionPattern,
        isSavingDraft,
        isConfirming,
        reminderStatus,
        validationIssues,
        validationWarnings,
        newcomerOnlyPeriods,
        dateNotes: loadedDateNotes,
        staffing: shiftFormStaffing,
        initialDetailMode,
        staffSortMode,
        canSwitchDetailMode,
        detailActions,
        applyShiftsRef,
        confirmationMarks,
        focusCellRef,
      },
      detailModeSwitchDialog,
      confirmDialog: {
        isOpen: confirmModal.isOpen,
        title: isConfirmed
          ? shownConfirmContent.hasNothingToNotify
            ? "通知する変更はありません"
            : "確定してスタッフに通知しますか？"
          : "シフトを確定しますか？",
        submitLabel: "確定する",
        hasSubmit: !shownConfirmContent.hasNothingToNotify,
        noChangesMessage: shownConfirmContent.hasNothingToNotify
          ? "前回の通知からシフトが変わったスタッフはいません"
          : null,
        isCheckingResendTargets: shownConfirmContent.isCheckingResendTargets,
        description: shownConfirmContent.description,
        unsubmittedNames: shownConfirmContent.unsubmittedNames,
        changes: shownConfirmContent.changes,
        requestMismatches: shownConfirmContent.requestMismatches,
        staffingItems: shownConfirmContent.staffingItems,
      },
      unsubmittedDialog: {
        isOpen: unsubmittedDialog.isOpen,
        names: unsubmittedNames,
        deadline: `${formatDateWithWeekday(data.recruitment.deadline)} 23:59`,
      },
      unsavedChangesDialog: {
        isOpen: blocker.status === "blocked",
        isSaving: isSavingAndLeaving,
      },
    },
    intents: {
      onReload: () => {
        isReloadingRef.current = true;
        window.location.reload();
      },
      onOpenExport: handleOpenExport,
      onShiftsChange: handleShiftsChange,
      onDetailModeChange: handleDetailModeChange,
      onConfirmDetailModeSwitch: confirmDetailModeSwitch,
      onCancelDetailModeSwitch: cancelDetailModeSwitch,
      onSaveDraft: performSaveDraft,
      onConfirmRequest: handleConfirmRequest,
      onOpenUnsubmittedDetails: unsubmittedDialog.open,
      onDismissValidationIssues: dismissValidationIssues,
      onConfirmDialogOpenChange: confirmModal.onOpenChange,
      onConfirmDialogSubmit: handleConfirm,
      onCloseConfirmDialog: confirmModal.close,
      onSelectConfirmationItem: ({ date, staffId }: ConfirmSelectTarget) => {
        confirmModal.close();
        focusCellRef.current?.(date, staffId);
      },
      onUnsubmittedDialogOpenChange: unsubmittedDialog.onOpenChange,
      onCloseUnsubmittedDialog: unsubmittedDialog.close,
      onStay: () => blocker.reset?.(),
      onLeaveWithoutSaving: () => blocker.proceed?.(),
      onSaveAndLeave: handleSaveAndLeave,
    },
  };
};
