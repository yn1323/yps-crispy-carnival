import type { Id } from "@/convex/_generated/dataModel";
import { type LEGACY_POSITION_COLOR_PALETTE, POSITION_ACTIVE_LIMIT, POSITION_COLOR_PALETTE } from "@/convex/constants";
import type { ShiftSetupWeekday } from "@/convex/shiftSetup/dayTemplates";
import { savePositionsSchema } from "@/convex/shiftSetup/schemas";
import type { PendingSection, PositionInput, ShiftSetupData, ShiftSetupPosition } from "./types";

// ポジションを編集するための純粋処理と、ページ全体で使う表示の変換。

/** 画面に並べる曜日。店舗詳細の定休日と同じく月曜から始める。 */
export const WEEKDAY_OPTIONS: ReadonlyArray<{ value: ShiftSetupWeekday; label: string }> = [
  { value: "mon", label: "月" },
  { value: "tue", label: "火" },
  { value: "wed", label: "水" },
  { value: "thu", label: "木" },
  { value: "fri", label: "金" },
  { value: "sat", label: "土" },
  { value: "sun", label: "日" },
];

const PENDING_SECTION_LABELS: Record<PendingSection, string> = {
  positions: "ポジション",
  dayTemplates: "必要人数",
  staffs: "スタッフ",
};

/** 保存していない変更を持つセクションの名前を「ポジションと必要人数とスタッフ」の形でつなぐ。 */
export function formatPendingSections(sections: readonly PendingSection[]): string {
  return sections.map((section) => PENDING_SECTION_LABELS[section]).join("と");
}

export function getShiftSetupReadOnlyReason(reason: ShiftSetupData["businessWriteBlockReason"]): string {
  switch (reason) {
    case "paymentResultPending":
      return "支払い結果を確認中のため、設定を変更できません。";
    case "usageLimitExceeded":
      return "現在のプラン上限を超えているため、設定を変更できません。\n組織設定で利用人数・店舗・管理者を整理するか、プランを変更してください。";
    case "usageLimitEvaluationUnavailable":
      return "利用状況を確認できないため、設定を変更できません。\n管理画面で利用状況を確認してください。";
    default:
      return "現在、この店舗の設定を変更できません。";
  }
}

// ---- ポジション ----

/** 色の読み上げ名。色の見分けに頼らず選べるよう、選択肢のラベルに使う。 */
const POSITION_COLOR_LABELS: Record<string, string> = {
  "#60a5fa": "青",
  "#fb923c": "オレンジ",
  "#a78bfa": "紫",
  "#f472b6": "ピンク",
  "#eda40a": "黄",
  "#14b8a6": "青緑",
  "#f87171": "赤",
  "#78bd14": "黄緑",
  "#06b6d4": "水色",
};

export const POSITION_COLOR_OPTIONS: ReadonlyArray<{ value: string; label: string }> = POSITION_COLOR_PALETTE.map(
  (color, index) => ({ value: color, label: POSITION_COLOR_LABELS[color] ?? `色${index + 1}` }),
);

export type PositionDraft = {
  rowKey: string;
  id?: Id<"positions">;
  name: string;
  color: string;
  isDefault: boolean;
};

export function toPositionDrafts(positions: readonly ShiftSetupPosition[]): PositionDraft[] {
  return positions.map((position) => ({
    rowKey: position._id,
    id: position._id,
    name: position.name,
    color: position.color,
    isDefault: position.isDefault,
  }));
}

export function canAddPosition(drafts: readonly PositionDraft[]): boolean {
  return drafts.length < POSITION_ACTIVE_LIMIT;
}

// 以前の色と、同じ色みの今の色の組。
// 以前のグレー（#475569）は、今の色に同じ色みがないため入れない。
const CURRENT_COLOR_BY_LEGACY_COLOR = new Map<string, string>([
  ["#3b82f6", "#60a5fa"],
  ["#c2410c", "#fb923c"],
  ["#7c3aed", "#a78bfa"],
  ["#db2777", "#f472b6"],
  ["#b45309", "#eda40a"],
  ["#0f766e", "#14b8a6"],
  ["#dc2626", "#f87171"],
  ["#4d7c0f", "#78bd14"],
  ["#0e7490", "#06b6d4"],
] satisfies ReadonlyArray<
  readonly [(typeof LEGACY_POSITION_COLOR_PALETTE)[number], (typeof POSITION_COLOR_PALETTE)[number]]
>);

/**
 * 新しく足すポジションの色。まだ使っていない色を先に選ぶ。
 * 以前の色は、同じ色みの今の色を使っているものとして数える。以前の青の隣へ、よく似た今の青を足さないためである。
 */
export function pickUnusedPositionColor(drafts: readonly PositionDraft[]): string {
  const used = new Set(drafts.map((draft) => CURRENT_COLOR_BY_LEGACY_COLOR.get(draft.color) ?? draft.color));
  return (
    POSITION_COLOR_PALETTE.find((color) => !used.has(color)) ??
    POSITION_COLOR_PALETTE[drafts.length % POSITION_COLOR_PALETTE.length]
  );
}

export function addPositionDraft(drafts: readonly PositionDraft[], rowKey: string): PositionDraft[] {
  if (!canAddPosition(drafts)) return [...drafts];
  return [...drafts, { rowKey, name: "", color: pickUnusedPositionColor(drafts), isDefault: false }];
}

/**
 * つかんだ行を、重ねた行の位置へ動かす。どちらかが一覧になければ、そのまま返す。
 * ポジションの一覧とテンプレートの一覧の並べ替えで使う。
 */
export function moveRowByKey<Row extends { rowKey: string }>(
  rows: readonly Row[],
  activeRowKey: string,
  overRowKey: string,
): Row[] {
  const from = rows.findIndex((row) => row.rowKey === activeRowKey);
  const to = rows.findIndex((row) => row.rowKey === overRowKey);
  if (from < 0 || to < 0 || from === to) return [...rows];
  const next = [...rows];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** つかんだ行を、重ねた行の位置へ動かす。どちらかが一覧になければ、そのまま返す。 */
export function reorderPositionDrafts(
  drafts: readonly PositionDraft[],
  activeRowKey: string,
  overRowKey: string,
): PositionDraft[] {
  return moveRowByKey(drafts, activeRowKey, overRowKey);
}

/**
 * Dialogの行を、入力の形へ直す。入力の検証と、Dialogで決めた一覧をページへ渡すために使う。
 * 前に足してまだ保存していないポジションは仮のIDを持つため、保存の引数は`toPositionSaveInputs`で作る。
 */
export function toPositionInputs(drafts: readonly PositionDraft[]): PositionInput[] {
  return drafts.map((draft) => ({
    ...(draft.id ? { id: draft.id } : {}),
    name: draft.name.trim(),
    color: draft.color,
  }));
}

export type PositionDraftErrors = {
  /** 行ごとの誤り。キーは行の`rowKey`。 */
  rows: Record<string, string>;
  /** 行に結び付かない誤り。 */
  form?: string;
};

/** 共有schemaで検証し、誤りを行ごとに振り分ける。誤りがなければnullを返す。 */
export function findPositionDraftErrors(drafts: readonly PositionDraft[]): PositionDraftErrors | null {
  const parsed = savePositionsSchema.safeParse({ positions: toPositionInputs(drafts) });
  if (parsed.success) return null;

  const errors: PositionDraftErrors = { rows: {} };
  for (const issue of parsed.error.issues) {
    const [root, index] = issue.path;
    const draft = root === "positions" && typeof index === "number" ? drafts[index] : undefined;
    if (draft) errors.rows[draft.rowKey] ??= issue.message;
    else errors.form ??= issue.message;
  }
  return errors;
}

/** 保存済みのポジションのうち、名前を変えたものがあるか。 */
export function hasRenamedPosition(
  positions: readonly ShiftSetupPosition[],
  drafts: readonly PositionDraft[],
): boolean {
  const draftById = new Map(drafts.flatMap((draft) => (draft.id ? [[draft.id, draft] as const] : [])));
  return positions.some((position) => {
    const name = draftById.get(position._id)?.name.trim();
    return name !== undefined && name !== "" && name !== position.name;
  });
}
