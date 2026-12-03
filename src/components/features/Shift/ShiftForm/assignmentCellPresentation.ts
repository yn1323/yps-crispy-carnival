import type { AssignmentCellNotice } from "@/src/domains/shift/cellNotices";
import { isUnassignedPositionSegment } from "@/src/domains/shift/operations";
import type { PositionSegment, PositionType } from "@/src/domains/shift/types";
import type { AssignmentPillCell } from "./assignmentCellParts";

// パターン選択の日別の表と、日付選択の表が共通に使う、セルの表示内容の決まり。
// 「人×勤務パターン」と「人×日」のどちらの1マスも、同じ決まりで輪、ピル、点を出す。

/** 割り当ての判定結果。 */
type AssignmentCellSource = {
  /** 提出済みで、このマスを希望しているか。 */
  isRequested: boolean;
  /** このマスに入っている勤務。入っていなければnull。 */
  segment: PositionSegment | null;
  notices: readonly AssignmentCellNotice[];
  dot: "orange" | null;
};

/** ピルの中身を決めるために引く、シフト表へ渡したポジション。 */
export type AssignmentPillPosition = Pick<PositionType, "id" | "isDeleted" | "originalName">;

const formatAssignmentCellNotice = (notice: AssignmentCellNotice): string => {
  if (notice.kind === "unrequested") return "希望時間外に勤務あり";
  if (notice.kind === "notSubmitted") return "未提出";
  return "担当外のポジション";
};

/**
 * 輪、ピル、点の表示内容を決める。
 * ボタンの名前と説明（ariaLabel、ariaDescription）は表ごとに形が違うため、呼ぶ側で作る。
 */
export const buildAssignmentPillFields = (
  cell: AssignmentCellSource,
  {
    isConfirmedDisplay,
    usesPositionColors,
    positions,
  }: {
    /** スタッフ向けの確定シフトの表示。希望の輪、点、点の理由を出さない。 */
    isConfirmedDisplay: boolean;
    /** ポジションを塗り分ける表示（くわしく表示で、ポジションが2つ以上）かどうか。 */
    usesPositionColors: boolean;
    /** シフト表へ渡したポジションの一覧。削除済みのポジションを含む。 */
    positions: readonly AssignmentPillPosition[];
  },
): Pick<
  AssignmentPillCell,
  | "showsRequestRing"
  | "assigned"
  | "pillLabel"
  | "strikesThroughLabel"
  | "pillTitle"
  | "positionId"
  | "positionColor"
  | "dot"
  | "noticeTexts"
> => {
  const assigned = cell.segment !== null;
  // ポジションを決めていない勤務は、名前と色を出さず、「シンプル」と同じピルにする。
  const showsPositionName = assigned && usesPositionColors && !isUnassignedPositionSegment(cell.segment ?? {});
  // 削除済みのポジションは、名前の文字列ではなく、一覧の削除済みの印で見分ける。「（削除済み）」で終わる名前の、有効なポジションと取り違えないためである。
  // ピルは幅が狭く「（削除済み）」が途中で切れるため、元の名前に打ち消し線を引き、「洗い場（削除済み）」はマウスを乗せると出す。
  const deletedPosition = showsPositionName
    ? positions.find((position) => position.id === cell.segment?.positionId && position.isDeleted)
    : undefined;
  return {
    showsRequestRing: !isConfirmedDisplay && cell.isRequested,
    assigned,
    pillLabel: assigned
      ? showsPositionName
        ? (deletedPosition?.originalName ?? cell.segment?.positionName ?? "○")
        : "○"
      : null,
    strikesThroughLabel: deletedPosition !== undefined,
    pillTitle: deletedPosition ? (cell.segment?.positionName ?? null) : null,
    positionId: cell.segment?.positionId ?? null,
    positionColor: showsPositionName ? (cell.segment?.color ?? null) : null,
    dot: isConfirmedDisplay ? null : cell.dot,
    noticeTexts: isConfirmedDisplay ? [] : cell.notices.map(formatAssignmentCellNotice),
  };
};
