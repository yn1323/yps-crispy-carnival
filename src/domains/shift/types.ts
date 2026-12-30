// ==========================================
// ドメイン型定義（ShiftForm 統合）
// ==========================================

export type ShiftTimeRange = {
  start: string; // "10:00"
  end: string; // "18:00"
};

// シフトデータ
export type ShiftData = {
  id: string;
  staffId: string;
  staffName: string;
  date: string;
  // 希望シフト時間（スタッフ提出、読み取り専用）
  requestedTime: ShiftTimeRange | null; // null = 未提出
  requestedTimes?: ShiftTimeRange[]; // パターン選択では同じ日に複数の希望時間帯を持てる
  requestedShiftTypeOptionIds?: string[]; // パターン選択で希望されたパターンID
  positions: PositionSegment[];
  // その日の休憩。勤務区間とは独立に持ち、保存と集計のときに勤務時間の内側へ切り詰める。
  breaks?: ShiftTimeRange[];
};

// ポジション色セグメント
export type PositionSegment = {
  id: string;
  positionId: string;
  positionName: string;
  color: string; // "#60a5fa"
  start: string; // "10:00"
  end: string; // "14:00"
  shiftTypeOptionId?: string; // パターン選択の募集で選択されたパターンID
};

// ポジション定義
export type PositionType = {
  id: string;
  name: string;
  color: string;
  isDefault: boolean;
  /**
   * 削除したあとも勤務が使っているポジション。すでにある勤務の表示にだけ使い、新しい勤務の選択肢と人数には使わない。
   * 管理者のシフト表だけが渡す。省略は有効なポジション。
   */
  isDeleted?: boolean;
  /**
   * 削除済みのポジションの、「（削除済み）」を付ける前の名前。nameは「洗い場（削除済み）」の形で持つ。
   * 日付選択とパターン選択のピルは、幅が狭く「（削除済み）」が途中で切れるため、この名前に打ち消し線を引いて出す。
   * 管理者のシフト表が、削除済みのポジションにだけ渡す。
   */
  originalName?: string;
};

/**
 * シフト表のスタッフの並び替え。店舗ごとに保存する。
 * - fixed（固定）: 勤務や希望があってもなくても、スタッフのページで決めた並び順のままにする。
 * - workTime（勤務時間順）: その日の状態のまとまりで分け、勤務と希望の時刻が早い順にする。同じ時刻と、時刻のないまとまりは、決めた並び順にする。
 */
export type StaffSortMode = "fixed" | "workTime";

// スタッフ定義
export type StaffType = {
  id: string;
  name: string;
  isSubmitted: boolean;
  isRemoved?: boolean;
  /** スタッフのページで決めた並び順（小さいほど上）。並び順が有効でない組織では、管理者を先にした登録順。 */
  displayOrder?: number;
  createdAt?: number;
  // ポジションごとの値（担当外、見習い、リーダー）。ここにないポジションは一人前。
  positionSkills?: StaffPositionSkill[];
};

// そのポジションが担当外（unavailable）か、担当できる場合の熟練度（newcomer、lead）。一人前は持たない。
export type PositionSkillLevel = "unavailable" | "newcomer" | "lead";

export type StaffPositionSkill = {
  positionId: string;
  level: PositionSkillLevel;
};

// 店舗の休憩の決まり（何分以上の勤務に何分）
export type ShiftBreakRule = {
  minWorkMinutes: number;
  breakMinutes: number;
};

// 時間範囲
export type TimeRange = {
  start: number; // 開始時 (9)
  end: number; // 終了時 (22)
  unit: number; // 分単位 (30)
  editableStartMinutes?: number; // 編集可能開始分 (例: 05:30 = 330)
  editableEndMinutes?: number; // 編集可能終了分 (例: 22:30 = 1350)
};

// ==========================================
// モード型
// ==========================================

// ビューモード
export type ViewMode = "daily" | "overview";

// ドラッグモード（希望シフトバーは編集不可のため、ポジション関連のみ）
// select は、勤務のバーの上で範囲を選ぶ操作。break は、休憩を選んでいる間に、なぞった範囲を休憩にする操作。
// break-resize-* は、休憩の開始か終了をつまんで動かす操作。
export type DragMode =
  | "position-resize-start"
  | "position-resize-end"
  | "paint"
  | "select"
  | "break"
  | "break-resize-start"
  | "break-resize-end"
  | null;

// スタッフソートモード
export type SortMode = "default" | "request" | "startTime";

// ==========================================
// 構造型
// ==========================================

// 連結リサイズ対象（隣接バーの境界ドラッグ用）
export type LinkedResizeTarget = {
  // 前のポジション（end側をリサイズ）
  prevPosition: { positionId: string; positionColor: string } | null;
  // 後のポジション（start側をリサイズ）
  nextPosition: { positionId: string; positionColor: string } | null;
  // 境界の分（例: 840 = 14:00）
  boundaryMinutes: number;
};

// ==========================================
// 必要人数
// ==========================================

// 人数を数える区切り。パターン選択は勤務パターン、日付選択は終日になる。
// 時間指定は区切りを持たず、バー（StaffingBar）から人数が変わる時刻で区切る。
export type StaffingSlotKey = { kind: "shiftType"; optionId: string } | { kind: "allDay" };

export type StaffingRequirement = {
  positionId: string;
  count: number;
};

// その日の区切りと必要人数
export type StaffingSlot = {
  key: StaffingSlotKey;
  requirements: StaffingRequirement[];
};

// 時間指定の必要人数のバー。1本が1人分で、ある時刻の必要人数は、その時刻に重なるバーの本数になる。
export type StaffingBar = {
  positionId: string;
  start: string; // "11:00"
  end: string; // "14:00"
};
