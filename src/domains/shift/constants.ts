import type { StaffSortMode } from "./types";

export const DEFAULT_POSITION = {
  id: "default",
  name: "シフト",
  color: "#60a5fa", // blue-400
  isDefault: true,
} as const;

/**
 * スタッフ向けの確定シフトで、ポジションを決めていない勤務（「シンプル」で入れた「シフト」の勤務）の区間に使うID。
 * 「くわしく」で使うポジションが2つ以上の店舗で出る。名前を出さず、「シンプル」と同じ色で示す。
 */
export const UNASSIGNED_POSITION_ID = "unassigned";

export const BREAK_POSITION = {
  id: "break",
  name: "休憩",
  color: "#6b7280", // gray-500
  isDefault: false,
} as const;

/**
 * 削除したあとも勤務が使っているポジションを、管理者のシフト表で塗る色。店舗が選んだ色の代わりに使う。
 * 値は次の2つで決めた。
 * - 勤務のバーには白い文字（時刻）を載せる。白い文字が読める濃さにする（白との対比は約4.8:1）。
 * - 決めた時点では、店舗が「グレー」（#94a3b8）を選べた。それより濃くし、有効なポジションと見分けられるようにした。
 * それでもこの色と取り違えやすいため、「グレー」は選べる色から外した。
 */
export const DELETED_POSITION_COLOR = "#6b7280"; // gray-500

/**
 * 店舗がまだスタッフの並び替えを選んでいない場合の並べ方。並べ方を受け取らない画面と出力にも使う。
 * Convexの`DEFAULT_SHIFT_STAFF_SORT_MODE`と同じ値にする。
 */
export const DEFAULT_STAFF_SORT_MODE: StaffSortMode = "workTime";

// アラート閾値
export const WEEK_HOURS_LIMIT = 40 * 60; // 週40時間（分）
export const CONSECUTIVE_DAYS_LIMIT = 6; // 連勤アラート閾値（日）

// 充足率 → 段階的6色（赤→オレンジ→黄→黄緑→緑→青）
export const FILL_RATE_COLORS = [
  { bg: "hsl(0, 85%, 70%)", text: "hsl(0, 90%, 45%)" }, // 0-20%: 赤（濃い）
  { bg: "hsl(30, 80%, 75%)", text: "hsl(30, 85%, 40%)" }, // 21-40%: オレンジ
  { bg: "hsl(50, 80%, 75%)", text: "hsl(50, 85%, 40%)" }, // 41-60%: 黄
  { bg: "hsl(80, 80%, 75%)", text: "hsl(80, 85%, 40%)" }, // 61-80%: 黄緑
  { bg: "hsl(120, 80%, 75%)", text: "hsl(120, 85%, 40%)" }, // 81-100%: 緑
  { bg: "hsl(210, 80%, 75%)", text: "hsl(210, 85%, 40%)" }, // 101%+: 青（超過）
] as const;
