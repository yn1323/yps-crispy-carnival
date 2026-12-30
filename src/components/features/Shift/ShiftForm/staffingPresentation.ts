import type { ShiftSubmissionPattern } from "@/convex/shop/schemas";
import { getEditableEndMinutes, getEditableStartMinutes } from "@/src/components/shared/ShiftTimeline/timelineGeometry";
import { isPositionsUnsplit, toStaffingDisplayPositions } from "@/src/domains/shift/operations";
import type { NewcomerStaffIdsByPositionId } from "@/src/domains/shift/positionSkills";
import {
  buildPositionStaffingBands,
  countStaffingByDay,
  countStaffingByShiftType,
  type StaffingSlotCount,
} from "@/src/domains/shift/staffing";
import { formatShiftClockTimeRange, timeToMinutes } from "@/src/domains/shift/time";
import type {
  PositionType,
  ShiftData,
  StaffingBar,
  StaffingSlot,
  StaffType,
  TimeRange,
} from "@/src/domains/shift/types";
import type { ShiftFormDayRequirements, ShiftFormStaffing, ShiftFormStaffingDay } from "./types";

// その日の「人数 / 必要」を、画面へ出す形にまとめる。

// ==========================================
// 人数と過不足の1件分
// ==========================================
/** 過不足の状態。未設定（unset）は必要人数がなく、過不足を出さない。 */
export type StaffingTone = "shortage" | "excess" | "even" | "unset";

export type StaffingCountView = {
  count: number;
  required: number | null;
  tone: StaffingTone;
  /** 1人以上いて、全員が見習い。 */
  isNewcomerOnly: boolean;
  /** 「2/3 ▲1」「2/1 ＋1」「3/3」。未設定は人数だけの「2」。 */
  label: string;
  /** 狭い場所に出す。過不足は差だけの「▲1」「＋1」、ちょうどと未設定は人数だけ。 */
  compactLabel: string;
  /** 時間指定のPCの帯に出す、過不足だけの文字。「−1」「+2」。ちょうどは出さず（空文字）、未設定は人数だけ。 */
  diffLabel: string;
};

export const buildStaffingCountView = (input: {
  count: number;
  required: number | null;
  isNewcomerOnly: boolean;
}): StaffingCountView => {
  const { count, required, isNewcomerOnly } = input;
  if (required === null) {
    const label = `${count}`;
    return {
      count,
      required,
      tone: "unset",
      isNewcomerOnly,
      label,
      compactLabel: label,
      diffLabel: label,
    };
  }
  const base = `${count}/${required}`;
  if (count < required) {
    const diff = required - count;
    return {
      count,
      required,
      tone: "shortage",
      isNewcomerOnly,
      label: `${base} ▲${diff}`,
      compactLabel: `▲${diff}`,
      diffLabel: `−${diff}`,
    };
  }
  if (count > required) {
    const diff = count - required;
    return {
      count,
      required,
      tone: "excess",
      isNewcomerOnly,
      label: `${base} ＋${diff}`,
      compactLabel: `＋${diff}`,
      diffLabel: `+${diff}`,
    };
  }
  return {
    count,
    required,
    tone: "even",
    isNewcomerOnly,
    label: base,
    compactLabel: `${count}`,
    diffLabel: "",
  };
};

/** 過不足の色。ポジションの色と混ぜないよう、地色、枠の色、文字色で示す。 */
type StaffingToneStyle = {
  bg?: string;
  borderColor: string;
  borderStyle: "solid" | "dashed";
  color: string;
  fontWeight: number;
};

export const STAFFING_TONE_STYLES: Record<StaffingTone, StaffingToneStyle> = {
  shortage: { bg: "red.50", borderColor: "red.300", borderStyle: "solid", color: "red.700", fontWeight: 700 },
  excess: { bg: "blue.50", borderColor: "blue.300", borderStyle: "solid", color: "blue.700", fontWeight: 600 },
  even: { borderColor: "transparent", borderStyle: "solid", color: "gray.600", fontWeight: 600 },
  unset: { borderColor: "transparent", borderStyle: "solid", color: "gray.600", fontWeight: 600 },
};

// 必要人数のある日に、必要人数を入れていないポジションの区間。過不足ではないため、色を付けずに灰色の枠で囲む。
const UNSET_POSITION_BOX_STYLE: StaffingToneStyle = {
  bg: "white",
  borderColor: "gray.400",
  borderStyle: "solid",
  color: "gray.700",
  fontWeight: 600,
};

// 必要人数どおりの区間。充足の緑の地にチェックの印を載せる。見習いだけの区間も同じ地にし、注意のアイコンを添える。
const EVEN_BOX_STYLE: StaffingToneStyle = {
  bg: "green.50",
  borderColor: "green.500",
  borderStyle: "solid",
  color: "green.700",
  fontWeight: 600,
};

/**
 * 時間指定のPCの帯の、1区間の色。必要人数どおりの区間は、緑の地の箱にする。
 * その日に必要人数が1つもない（テンプレートが未設定の）日は、人数を出す区間をすべて、その帯のポジションの色の箱に入れる。
 * 必要人数のある日に、必要人数を入れていないポジションの区間は、白の地に灰色の枠の箱に人数を出す。
 */
export const getBandSegmentStyle = (
  segment: Pick<StaffingCountView, "tone" | "isNewcomerOnly">,
  context: {
    dayHasRequirements: boolean;
    /** その帯のポジションの色。行の先頭の丸と同じ色。 */
    positionColor: string;
  },
): StaffingToneStyle => {
  if (segment.tone === "unset" && !context.dayHasRequirements) {
    return {
      // 地はポジションの色を白で薄め、文字は色に関わらず読めるよう濃いグレーにする。
      bg: `color-mix(in srgb, ${context.positionColor} 15%, white)`,
      borderColor: context.positionColor,
      borderStyle: "solid",
      color: "gray.800",
      fontWeight: 600,
    };
  }
  if (segment.tone === "unset") return UNSET_POSITION_BOX_STYLE;
  if (segment.tone === "even") return EVEN_BOX_STYLE;
  return STAFFING_TONE_STYLES[segment.tone];
};

/**
 * 押したときの欄に出す、人数の説明。過不足は帯の色と文字で分かるため、担当する人数と必要人数だけを出す。
 * 必要人数がない区間は人数だけ。見習いだけの区間には、そのことを添える。
 */
export const describeStaffingCount = (view: StaffingCountView): { count: string; newcomerNote: string | null } => ({
  count: view.required === null ? `${view.count}人 担当` : `${view.count}/${view.required}人 担当`,
  newcomerNote: view.isNewcomerOnly ? "担当者は全員見習いです" : null,
});

// ==========================================
// パターン選択と日付選択の区切り
// ==========================================
export type StaffingPositionView = StaffingCountView & {
  positionId: string;
  name: string;
  color: string;
};

/** ポジション1つ分の「配置/必要」。必要人数の指定がなく、だれも入っていない場合は、文字を持たない。 */
export type PositionStaffingCountPresentation = {
  positionId: string;
  positionName: string;
  color: string;
  /** 「2/2」「0/1」「1」。出さない場合はnull。 */
  label: string | null;
  tone: StaffingTone;
  /** そのポジションに入っている人が、全員そのポジションで見習いのときtrue。 */
  isNewcomerOnly: boolean;
  /** 読み上げとtitleに使う全文。「ホール 2/2」 */
  description: string;
};

/** パターン選択と日付選択の見出しに出す「配置/必要」。過不足の記号（▲1、＋1）は付けず、色で示す。 */
export const toPositionStaffingCount = (position: StaffingPositionView): PositionStaffingCountPresentation => {
  const label =
    position.required === null
      ? position.count > 0
        ? `${position.count}`
        : null
      : `${position.count}/${position.required}`;
  return {
    positionId: position.positionId,
    positionName: position.name,
    color: position.color,
    label,
    tone: position.tone,
    isNewcomerOnly: position.isNewcomerOnly,
    description: `${position.name} ${label ?? "0"}${position.isNewcomerOnly ? "、見習いだけ" : ""}`,
  };
};

export type StaffingSlotView = {
  id: string;
  label: string;
  total: number;
  positions: StaffingPositionView[];
  hasShortage: boolean;
  hasExcess: boolean;
};

/**
 * パターン選択と日付選択で、人数を出すポジションを決める。
 * 渡した区切りのどれかに必要人数があるか、だれかが入っているポジションを、設定の並び順で出す。
 * 出すポジションは渡した区切りでそろえ、区切りによって並びと数を変えない。状態が変わっても位置を動かさないためである。
 */
export const selectShownStaffingPositions = (slots: ReadonlyArray<Pick<StaffingSlotView, "positions">>) => {
  const shownPositionIds = new Set(
    slots.flatMap((slot) =>
      slot.positions
        .filter((position) => position.required !== null || position.count > 0)
        .map((position) => position.positionId),
    ),
  );
  const isShown = (position: StaffingPositionView): boolean => shownPositionIds.has(position.positionId);
  return {
    positions: (slots[0]?.positions ?? [])
      .filter(isShown)
      .map((position) => ({ positionId: position.positionId, name: position.name, color: position.color })),
    /** 区切り1つ分の「配置/必要」を、positionsと同じ並びで返す。 */
    toCounts: (slot: Pick<StaffingSlotView, "positions">): PositionStaffingCountPresentation[] =>
      slot.positions.filter(isShown).map(toPositionStaffingCount),
  };
};

// ==========================================
// 時間指定の帯
// ==========================================
export type StaffingBandSegmentView = StaffingCountView & {
  key: string;
  startMinutes: number;
  endMinutes: number;
  /** 「11:00–14:00」 */
  timeLabel: string;
  /** titleと読み上げに使う全文。「ホール 11:00–14:00 2/3 ▲1、見習いだけ」 */
  description: string;
};

export type StaffingBandView = {
  positionId: string;
  name: string;
  color: string;
  /** その日にバーが1本でもあるポジション。falseのポジションは人数だけを出す。 */
  isConfigured: boolean;
  /** 足りない時間か、多い時間がある。 */
  hasImbalance: boolean;
  /** 表示する区間。だれもいなくて必要人数もない区間は含めない。 */
  segments: StaffingBandSegmentView[];
};

// ==========================================
// その日のテンプレート
// ==========================================
export type DayTemplateView = {
  /** メニューに出す名前。テンプレートの名前、「（この日だけ変更）」、「未設定」のいずれか。 */
  label: string;
  /** いま当たっているテンプレート。テンプレートの一覧でチェックを付ける。 */
  templateId: string | null;
  /** いま当たっているテンプレートの名前。その日だけの変更の説明に使う。 */
  templateName: string | null;
  /** その日だけ人数を変えている。 */
  isCustom: boolean;
  /** その日だけの指定がある。日付選択の表で、テンプレート名に「（この日だけ）」を添える。 */
  isDateSpecific: boolean;
  /** その日だけ、テンプレートを当てないと指定した日。メニューの「テンプレートなし」にチェックを付ける。 */
  isNone: boolean;
};

const UNSET_TEMPLATE_LABEL = "未設定";
export const NO_TEMPLATE_LABEL = "テンプレートなし";
const CUSTOM_TEMPLATE_LABEL = "この日だけ変更";

/** その日のテンプレートのメニューに出す名前と、選べる操作の元になる状態を返す。 */
export const buildDayTemplateView = (day: ShiftFormStaffingDay | undefined): DayTemplateView => {
  const unset: DayTemplateView = {
    label: UNSET_TEMPLATE_LABEL,
    templateId: null,
    templateName: null,
    isCustom: false,
    isDateSpecific: false,
    isNone: false,
  };
  if (!day) return unset;
  if (day.source === "dateNone") return { ...unset, label: NO_TEMPLATE_LABEL, isDateSpecific: true, isNone: true };

  const isDateSpecific = day.source === "dateCustom" || day.source === "dateTemplate";
  // その日だけ人数を変えた日。確定済みは、テンプレートの名前を持たずに必要人数だけが残っている日がこれにあたる。
  const isCustom = day.source === "dateCustom" || (day.source === "confirmed" && !day.templateName);
  if (day.requirements === null) return { ...unset, isDateSpecific };
  if (isCustom) {
    return {
      label: day.templateName ? `${day.templateName}（${CUSTOM_TEMPLATE_LABEL}）` : CUSTOM_TEMPLATE_LABEL,
      templateId: null,
      templateName: day.templateName,
      isCustom: true,
      isDateSpecific,
      isNone: false,
    };
  }
  return {
    label: day.templateName ?? UNSET_TEMPLATE_LABEL,
    templateId: day.templateId,
    templateName: day.templateName,
    isCustom: false,
    isDateSpecific,
    isNone: false,
  };
};

// ==========================================
// その日の人数
// ==========================================
export type DayStaffingView = {
  date: string;
  template: DayTemplateView;
  /** 必要人数を1つでも持つ日。falseの日は人数だけを出し、未設定と伝える。 */
  hasRequirements: boolean;
  /** パターン選択と日付選択の区切り。時間指定では空。 */
  slots: StaffingSlotView[];
  /** 時間指定の、ポジションごとの帯。パターン選択と日付選択では空。 */
  bands: StaffingBandView[];
  hasShortage: boolean;
  hasExcess: boolean;
  /** 不足している箇所の数。時間指定は区間、パターン選択と日付選択は区切りを数える。 */
  shortageCount: number;
};

type BuildInput = {
  date: string;
  // その日の勤務（シフト対象で在籍しているスタッフ分）
  shifts: readonly ShiftData[];
  positions: readonly PositionType[];
  submissionPattern: ShiftSubmissionPattern;
  timeRange: TimeRange;
  // サーバーが解決した、その日の必要人数。渡さない日は未設定として扱う。
  day: ShiftFormStaffingDay | undefined;
  // ポジションごとの、見習いのstaffId
  newcomerStaffIdsByPositionId?: NewcomerStaffIdsByPositionId;
};

/**
 * その日の人数に数える勤務を返す。
 * 数えるのは、いま在籍しているシフト対象のスタッフの勤務だけである。削除済みのスタッフに残った勤務は数えない。
 */
export const selectStaffingShifts = (
  shifts: readonly ShiftData[],
  staffs: ReadonlyArray<Pick<StaffType, "id" | "isRemoved">>,
  date: string,
): ShiftData[] => {
  const staffIds = new Set(staffs.filter((staff) => !staff.isRemoved).map((staff) => staff.id));
  return shifts.filter((shift) => shift.date === date && staffIds.has(shift.staffId));
};

/** 必要人数のバーを、時間の軸に置く形へ直す。時間指定ではない必要人数と未設定はnullを返す。 */
export const toStaffingBars = (requirements: ShiftFormDayRequirements | null | undefined): StaffingBar[] | null =>
  requirements?.kind === "time"
    ? requirements.bars.map((bar) => ({ positionId: bar.positionId, start: bar.startTime, end: bar.endTime }))
    : null;

const toStaffingSlots = (requirements: ShiftFormDayRequirements | null | undefined): StaffingSlot[] => {
  if (requirements?.kind === "shiftType") {
    return requirements.options.map((option) => ({
      key: { kind: "shiftType" as const, optionId: option.optionId },
      requirements: option.counts,
    }));
  }
  if (requirements?.kind === "dateOnly") return [{ key: { kind: "allDay" }, requirements: requirements.counts }];
  return [];
};

const slotLabel = (count: StaffingSlotCount, pattern: ShiftSubmissionPattern): string => {
  if (count.key.kind === "shiftType") {
    const optionId = count.key.optionId;
    const option = pattern.kind === "shiftType" ? pattern.options.find((item) => item.id === optionId) : undefined;
    return option?.name ?? "勤務パターン";
  }
  return "1日";
};

const slotId = (count: StaffingSlotCount): string =>
  count.key.kind === "shiftType" ? `shiftType:${count.key.optionId}` : "allDay";

const buildSlotViews = (input: BuildInput): StaffingSlotView[] => {
  const base = {
    shifts: input.shifts,
    positionIds: input.positions.map((position) => position.id),
    newcomerStaffIdsByPositionId: input.newcomerStaffIdsByPositionId,
    slots: toStaffingSlots(input.day?.requirements),
  };
  const counts =
    input.submissionPattern.kind === "shiftType"
      ? countStaffingByShiftType({ ...base, optionIds: input.submissionPattern.options.map((option) => option.id) })
      : [countStaffingByDay(base)];

  const positionById = new Map(toStaffingDisplayPositions(input.positions).map((position) => [position.id, position]));
  return counts.map((count) => ({
    id: slotId(count),
    label: slotLabel(count, input.submissionPattern),
    total: count.total,
    positions: count.positions.flatMap((item) => {
      const position = positionById.get(item.positionId);
      return position
        ? [{ ...buildStaffingCountView(item), positionId: position.id, name: position.name, color: position.color }]
        : [];
    }),
    hasShortage: count.hasShortage,
    hasExcess: count.hasExcess,
  }));
};

// ポジションを分けていない店舗で、必要人数がない日の帯の名前。比べる必要人数がないため、時間帯ごとの人数だと分かる名前にする。
const UNSPLIT_UNSET_BAND_LABEL = "時間帯人数";

const buildBandViews = (input: BuildInput): StaffingBandView[] => {
  const bands = buildPositionStaffingBands({
    shifts: input.shifts,
    bars: toStaffingBars(input.day?.requirements),
    positionIds: input.positions.map((position) => position.id),
    newcomerStaffIdsByPositionId: input.newcomerStaffIdsByPositionId,
    startMinutes: getEditableStartMinutes(input.timeRange),
    endMinutes: getEditableEndMinutes(input.timeRange),
  });
  const positionById = new Map(toStaffingDisplayPositions(input.positions).map((position) => [position.id, position]));
  const isUnsplit = isPositionsUnsplit(input.positions);
  return bands.flatMap((band) => {
    const position = positionById.get(band.positionId);
    if (!position) return [];
    const name = isUnsplit && !band.isConfigured ? UNSPLIT_UNSET_BAND_LABEL : position.name;
    const segments = band.segments
      // だれもいなくて必要人数もない区間は、帯に何も出さない。
      .filter((segment) => segment.count > 0 || (segment.required ?? 0) > 0)
      .map((segment): StaffingBandSegmentView => {
        const count = buildStaffingCountView(segment);
        const timeLabel = formatShiftClockTimeRange(segment.start, segment.end);
        return {
          ...count,
          key: segment.start,
          startMinutes: timeToMinutes(segment.start),
          endMinutes: timeToMinutes(segment.end),
          timeLabel,
          description: `${name} ${timeLabel} ${count.label}${count.isNewcomerOnly ? "、見習いだけ" : ""}`,
        };
      });
    return [
      {
        positionId: position.id,
        name,
        color: position.color,
        isConfigured: band.isConfigured,
        hasImbalance: segments.some((segment) => segment.tone === "shortage" || segment.tone === "excess"),
        segments,
      },
    ];
  });
};

export const buildDayStaffingView = (input: BuildInput): DayStaffingView => {
  const template = buildDayTemplateView(input.day);
  if (input.submissionPattern.kind === "time") {
    const bands = buildBandViews(input);
    const segments = bands.flatMap((band) => band.segments);
    const shortageCount = segments.filter((segment) => segment.tone === "shortage").length;
    return {
      date: input.date,
      template,
      hasRequirements: bands.some((band) => band.isConfigured),
      slots: [],
      bands,
      hasShortage: shortageCount > 0,
      hasExcess: segments.some((segment) => segment.tone === "excess"),
      shortageCount,
    };
  }

  const slots = buildSlotViews(input);
  const shortageCount = slots.filter((slot) => slot.hasShortage).length;
  return {
    date: input.date,
    template,
    hasRequirements: slots.some((slot) => slot.positions.some((position) => position.required !== null)),
    slots,
    bands: [],
    hasShortage: shortageCount > 0,
    hasExcess: slots.some((slot) => slot.hasExcess),
    shortageCount,
  };
};

// ==========================================
// 帯の区間に出す文字
// ==========================================
// 帯の文字（xsの太字）の、1文字あたりの幅の目安。数字と記号は狭く、かなと漢字は広い。
const BAND_LABEL_NARROW_CHAR_WIDTH_PX = 7;
const BAND_LABEL_WIDE_CHAR_WIDTH_PX = 12;
// 区間の左右の余白と枠。
const BAND_LABEL_PADDING_PX = 8;
// 見習いだけの印（注意のアイコン）とチェックの印の幅と、文字との間。
const BAND_MARK_WIDTH_PX = 16;

const isNarrowChar = (char: string): boolean => char === "−" || char.charCodeAt(0) < 0x80;

const estimateBandLabelWidth = (label: string): number =>
  [...label].reduce(
    (width, char) => width + (isNarrowChar(char) ? BAND_LABEL_NARROW_CHAR_WIDTH_PX : BAND_LABEL_WIDE_CHAR_WIDTH_PX),
    BAND_LABEL_PADDING_PX,
  );

export type BandSegmentContent = {
  /** 区間に出す文字。ちょうどの区間と、入らない幅ではnull。 */
  text: string | null;
  /** 必要人数どおりの区間に出す、チェックの印。 */
  showsCheckMark: boolean;
  showsNewcomerMark: boolean;
};

/**
 * 区間の幅に入る文字を決める。帯には過不足だけを出し、人数と必要人数は押したときの欄で出す。
 * 過不足は「−1」「+2」で示し、入らない幅では文字を出さない。
 * 見習いだけの区間は、文字と印が並ぶ幅なら両方を出し、並ばない幅では印を省いて文字だけを出す。
 * 必要人数どおりの区間は、文字の代わりにチェックの印を出す。見習いだけで、2つの印が並ばない幅では、注意の印を残す。
 */
export const resolveBandSegmentContent = (
  segment: Pick<StaffingCountView, "diffLabel" | "isNewcomerOnly">,
  widthPx: number,
): BandSegmentContent => {
  const fits = (label: string, markCount: number) =>
    widthPx >= estimateBandLabelWidth(label) + BAND_MARK_WIDTH_PX * markCount;
  const none: BandSegmentContent = { text: null, showsCheckMark: false, showsNewcomerMark: false };
  // ちょうどの区間は文字がないため、印が入るかを見る。
  if (segment.diffLabel === "") {
    if (!segment.isNewcomerOnly) return { ...none, showsCheckMark: fits("", 1) };
    if (fits("", 2)) return { ...none, showsCheckMark: true, showsNewcomerMark: true };
    return { ...none, showsNewcomerMark: fits("", 1) };
  }
  if (segment.isNewcomerOnly && fits(segment.diffLabel, 1))
    return { ...none, text: segment.diffLabel, showsNewcomerMark: true };
  if (fits(segment.diffLabel, 0)) return { ...none, text: segment.diffLabel };
  return none;
};

// ==========================================
// 必要人数だけを見せる帯
// ==========================================
export type RequiredSpanView = {
  key: string;
  startMinutes: number;
  endMinutes: number;
  required: number;
};

/**
 * 帯の区間を、必要人数が変わる時刻だけで区切り直す。「必要人数設定」のテンプレートと同じ区切りで見せるために使う。
 * 人数だけが変わる境目はつなげ、必要人数がない時間は含めない。
 */
export const toRequiredSpans = (
  segments: ReadonlyArray<Pick<StaffingBandSegmentView, "startMinutes" | "endMinutes" | "required">>,
): RequiredSpanView[] => {
  const spans: RequiredSpanView[] = [];
  for (const segment of segments) {
    if (segment.required === null || segment.required <= 0) continue;
    const previous = spans.at(-1);
    if (previous && previous.endMinutes === segment.startMinutes && previous.required === segment.required) {
      previous.endMinutes = segment.endMinutes;
      continue;
    }
    spans.push({
      key: `${segment.startMinutes}`,
      startMinutes: segment.startMinutes,
      endMinutes: segment.endMinutes,
      required: segment.required,
    });
  }
  return spans;
};

// ==========================================
// ポジションが多い店舗の帯
// ==========================================
/** この数以上のポジションがある店舗では、過不足のあるポジションだけを先に出す。 */
export const BAND_COLLAPSE_POSITION_COUNT = 4;

export type StaffingBandSummary = {
  visibleBands: StaffingBandView[];
  /** まとめた行を開閉するボタンの文言。まとめる行がない場合はnull。 */
  toggleLabel: string | null;
};

/**
 * ポジションが多い日の帯を、過不足のあるポジションだけにまとめる。
 * 必要人数が未設定の日は過不足がないため、まとめずに全ポジションの人数を出す。
 */
export const summarizeStaffingBands = (
  view: Pick<DayStaffingView, "bands" | "hasRequirements">,
  isExpanded: boolean,
): StaffingBandSummary => {
  const { bands } = view;
  if (bands.length < BAND_COLLAPSE_POSITION_COUNT || !view.hasRequirements) {
    return { visibleBands: bands, toggleLabel: null };
  }
  // 見習いだけの時間があるポジションも、確かめる対象として先に出す。
  const imbalanced = bands.filter(
    (band) => band.hasImbalance || band.segments.some((segment) => segment.isNewcomerOnly),
  );
  const balancedCount = bands.length - imbalanced.length;
  if (balancedCount === 0) return { visibleBands: bands, toggleLabel: null };
  if (isExpanded) return { visibleBands: bands, toggleLabel: "過不足のあるポジションだけにする" };
  return {
    visibleBands: imbalanced,
    toggleLabel: imbalanced.length === 0 ? `${balancedCount}つとも過不足なし` : `ほか${balancedCount}つは過不足なし`,
  };
};

/** 「くわしく」表示を初期状態にするかどうか。何も設定していない店舗では、従来の画面のままにする。 */
export const shouldDefaultToDetailMode = (input: {
  positionCount: number;
  staffing: ShiftFormStaffing | undefined;
  hasStaffProfiles: boolean;
}): boolean =>
  input.positionCount >= 2 ||
  (input.staffing?.templates.length ?? 0) > 0 ||
  (input.staffing?.days.some((day) => day.requirements !== null) ?? false) ||
  (input.staffing?.breakRule ?? null) !== null ||
  input.hasStaffProfiles;
