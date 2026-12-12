import { applyBreakRange, getEffectiveBreaks, getWorkBlocks, type MinuteRange } from "@/src/domains/shift/breaks";
import { DEFAULT_POSITION } from "@/src/domains/shift/constants";
import { resolveUnassignedTargetPosition } from "@/src/domains/shift/operations";
import { isLegacyCompatibleWorkPosition } from "@/src/domains/shift/positions";
import { listWorkSections, type RangeAssignment, resolveRangeAssignment } from "@/src/domains/shift/rangeAssignment";
import { formatShiftClockTimeRange, minutesToTime, timeToMinutes } from "@/src/domains/shift/time";
import type { PositionType, ShiftData } from "@/src/domains/shift/types";

export type ShiftPopoverViewModel = {
  segments: Array<{
    id: string;
    positionId: string;
    timeLabel: string;
    positionName: string;
    color: string;
  }>;
  // 時刻で入れた休憩の表示
  breakLabels: string[];
};

/** 閲覧専用の表示で、勤務のバーを押して開く欄の内容。編集できる表示では、代わりに範囲を選ぶメニューを開く。 */
export const buildShiftPopoverViewModel = ({
  shift,
  mergesAcrossPositions = false,
}: {
  shift: ShiftData;
  /** ポジションを見せない表示（シンプル表示）ではtrue。ポジションだけが違う隣り合う区間を、続いた1つの勤務時間として出す。 */
  mergesAcrossPositions?: boolean;
}): ShiftPopoverViewModel => {
  const workPositions = [...shift.positions]
    .filter(isLegacyCompatibleWorkPosition)
    .sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
  const groups: Array<{ first: (typeof workPositions)[number]; end: string }> = [];
  for (const position of workPositions) {
    const last = groups[groups.length - 1];
    if (mergesAcrossPositions && last && timeToMinutes(last.end) >= timeToMinutes(position.start)) {
      if (timeToMinutes(position.end) > timeToMinutes(last.end)) last.end = position.end;
    } else {
      groups.push({ first: position, end: position.end });
    }
  }
  const segments = groups.map(({ first, end }) => ({
    id: first.id,
    positionId: first.positionId,
    timeLabel: formatShiftClockTimeRange(first.start, end),
    positionName: first.positionName,
    color: first.color,
  }));
  const breakLabels = getEffectiveBreaks(shift, { clipToWork: true }).map((range) =>
    formatShiftClockTimeRange(range.start, range.end),
  );

  return { segments, breakLabels };
};

// ==========================================
// 勤務の範囲を選んで開くメニュー
// ==========================================
export type RangeAssignMenuViewModel = {
  /** 選んだ範囲。「12:00〜14:00」 */
  timeLabel: string;
  /** いま範囲に入っているものの値。ポジションが混ざる範囲と、勤務と休憩が混ざる範囲ではnull。 */
  checkedValue: string | null;
  /**
   * 勤務の選択肢。ポジションを塗り分ける表示ではポジション、塗り分けない表示（シンプル表示、ポジションが1つの店舗）では1つだけ。
   * 1つだけの選択肢は、選んだ範囲にかかる休憩を外して勤務へ戻すために選ぶ。名前は「勤務」で、くわしく表示のポジションが1つの店舗では、そのポジションの名前と色にする。
   */
  positions: Array<{
    value: string;
    name: string;
    /** 色の丸。名前が「勤務」の選択肢には出さない（null）。 */
    color: string | null;
    /** この選択肢を選ぶ数字のキー。10番目以降はnull。 */
    shortcut: string | null;
  }>;
  /** ひと続きの勤務やポジションの区間の全体など、休憩にできない範囲ではtrue。項目の下に理由を出す。 */
  isBreakDisabled: boolean;
  /**
   * 休憩の編集を開く項目の名前。勤務を選んでいる間は「休憩を追加」、休憩だけを選んでいる間は「休憩を変更」。
   * どちらも同じ編集を開き、その日の休憩をすべて足し引きできる。
   * 押して選べる区間の全体、休憩の全体、バーの全体のどれとも違う範囲（ドラッグで一部だけを選んだ範囲）ではnullにし、項目を出さない。
   */
  breakEditorLabel: string | null;
  /**
   * 選んだ範囲だけを削除する項目の、「を削除」の前に出す名前。範囲のポジション、「勤務」、「休憩」のどれか。
   * 範囲がバーの端から端までのときと、ポジションの境目も休憩もないバーの一部を選んだときはnullにし、この項目を出さない。
   */
  rangeDeleteName: string | null;
  /**
   * その日の勤務をすべて削除する項目の名前。選んだ範囲だけを削除する項目と並べるときは「全削除」、範囲がバーの端から端までのときは「削除」。
   * ポジションの境目も休憩もないバーの一部を選んだときはnullにし、削除の項目を1つも出さない。
   */
  allDeleteLabel: "削除" | "全削除" | null;
};

export const RANGE_BREAK_VALUE = "break";
/** ポジションを塗り分けない表示の「勤務」。選んだ範囲にかかる休憩を外す。 */
export const RANGE_WORK_VALUE = "work";
const POSITION_VALUE_PREFIX = "position:";

/** メニューで選んだ値を、範囲へ入れるものへ直す。 */
export const toRangeAssignment = (value: string): RangeAssignment | { kind: "removeBreak" } => {
  if (value === RANGE_BREAK_VALUE) return { kind: "break" };
  if (value === RANGE_WORK_VALUE) return { kind: "removeBreak" };
  return { kind: "position", positionId: value.slice(POSITION_VALUE_PREFIX.length) };
};

const toPositionValue = (positionId: string): string => `${POSITION_VALUE_PREFIX}${positionId}`;

// 「シフト」に入っている勤務は、1つ目のポジションの勤務として選ばれているように示す。
const toCheckedPositionId = (positionId: string, positions: readonly PositionType[]): string =>
  positionId === DEFAULT_POSITION.id ? (resolveUnassignedTargetPosition(positions)?.id ?? positionId) : positionId;

const WORK_LABEL = "勤務";
const BREAK_LABEL = "休憩";
const SHORTCUT_LIMIT = 9;

/** 範囲がすべて勤務か、すべて休憩かを返す。混ざる範囲と、勤務の外を含む範囲はnull。ポジションの違いは見ない。 */
const resolveWorkOrBreak = (shift: ShiftData, range: MinuteRange): "work" | "break" | null => {
  const sections = listWorkSections(shift)
    .map((section) => ({
      kind: section.kind,
      minutes: Math.min(section.end, range.end) - Math.max(section.start, range.start),
    }))
    .filter((section) => section.minutes > 0);
  const covered = sections.reduce((total, section) => total + section.minutes, 0);
  if (covered !== range.end - range.start) return null;
  const kinds = new Set(sections.map((section) => section.kind));
  return kinds.size === 1 ? (sections[0]?.kind ?? null) : null;
};

/** 選んだ範囲が、バーのどこにあたるか。休憩の編集と削除の項目を、この値で出し分ける。 */
const resolveRangeCoverage = (shift: ShiftData, range: MinuteRange, showsPositions: boolean) => {
  const blocks = getWorkBlocks(shift);
  const first = blocks[0];
  const last = blocks.at(-1);
  // 押して選べる区間。ポジションを塗り分けない表示では、ポジションの境目で区切らない。
  const sections = listWorkSections(shift, { mergesAcrossPositions: !showsPositions });
  const coversWholeBar =
    first !== undefined && last !== undefined && range.start <= first.start && range.end >= last.end;
  return {
    hasWork: first !== undefined,
    coversWholeBar,
    /** 押して選べる区間（勤務か休憩）の全体か、バーの全体を選んでいるか。ドラッグで一部だけを選んだときはfalse。 */
    selectsWhole:
      coversWholeBar || sections.some((section) => section.start === range.start && section.end === range.end),
    /** 区間が1つだけのバー（休憩がなく、ポジションの境目でも区切らないバー）か。 */
    isSingleSection: sections.length === 1 && sections[0]?.kind === "work",
  };
};

/** 削除の項目。範囲がバーの端から端までなら「削除」だけ、区間が1つだけのバーの一部なら出さない。 */
const resolveDeleteItems = (
  coverage: ReturnType<typeof resolveRangeCoverage>,
  rangeName: string,
): Pick<RangeAssignMenuViewModel, "rangeDeleteName" | "allDeleteLabel"> => {
  if (!coverage.hasWork) return { rangeDeleteName: null, allDeleteLabel: null };
  // 範囲だけを削除しても、すべてを削除しても同じになるため、「削除」だけを出す。
  if (coverage.coversWholeBar) return { rangeDeleteName: null, allDeleteLabel: "削除" };
  if (coverage.isSingleSection) return { rangeDeleteName: null, allDeleteLabel: null };
  return { rangeDeleteName: rangeName, allDeleteLabel: "全削除" };
};

export const buildRangeAssignMenuViewModel = ({
  shift,
  range,
  positions,
  allPositions = positions,
  showsPositions,
  solePosition = null,
}: {
  shift: ShiftData;
  range: MinuteRange;
  positions: readonly PositionType[];
  /** 削除済みのポジションを含む、店舗のポジション。選んだ範囲を削除する項目に、ポジションの名前を出すために使う。 */
  allPositions?: readonly Pick<PositionType, "id" | "name">[];
  /** ポジションを塗り分ける表示（くわしく表示で、ポジションが2つ以上）ではtrue。 */
  showsPositions: boolean;
  /**
   * 塗り分けない表示で、「勤務」の代わりに名前と色を出すポジション。くわしく表示の、ポジションが1つの店舗で渡す。
   * 選んだときの動きは「勤務」と同じで、選んだ範囲にかかる休憩を外す。
   */
  solePosition?: Pick<PositionType, "name" | "color"> | null;
}): RangeAssignMenuViewModel => {
  const timeRange = { start: minutesToTime(range.start), end: minutesToTime(range.end) };
  const current = resolveRangeAssignment(shift, range);
  const workOrBreak = resolveWorkOrBreak(shift, range);
  // 選んだ範囲だけを削除する項目の名前。メニューの選択肢と同じ名前を使い、ポジションが混ざる範囲は「勤務」にする。
  const positionName =
    showsPositions && current?.kind === "position"
      ? allPositions.find((position) => position.id === toCheckedPositionId(current.positionId, positions))?.name
      : solePosition?.name;
  const rangeName = workOrBreak === "break" ? BREAK_LABEL : (positionName ?? WORK_LABEL);
  const coverage = resolveRangeCoverage(shift, range, showsPositions);

  const checkedValue = showsPositions
    ? current?.kind === "break"
      ? RANGE_BREAK_VALUE
      : current
        ? toPositionValue(toCheckedPositionId(current.positionId, positions))
        : null
    : workOrBreak === "break"
      ? RANGE_BREAK_VALUE
      : workOrBreak === "work"
        ? RANGE_WORK_VALUE
        : null;
  const choices = showsPositions
    ? positions.map((position) => ({ value: toPositionValue(position.id), name: position.name, color: position.color }))
    : [{ value: RANGE_WORK_VALUE, name: solePosition?.name ?? WORK_LABEL, color: solePosition?.color ?? null }];

  return {
    timeLabel: formatShiftClockTimeRange(timeRange.start, timeRange.end),
    checkedValue,
    positions: choices.map((choice, index) => ({
      ...choice,
      shortcut: index < SHORTCUT_LIMIT ? String(index + 1) : null,
    })),
    isBreakDisabled: workOrBreak !== "break" && applyBreakRange(shift, timeRange) === null,
    breakEditorLabel: coverage.selectsWhole ? (workOrBreak === "break" ? "休憩を変更" : "休憩を追加") : null,
    ...resolveDeleteItems(coverage, rangeName),
  };
};
