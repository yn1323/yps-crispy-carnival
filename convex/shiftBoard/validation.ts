import { getSubmissionPatternTimeRange, type ShiftSubmissionPattern } from "../_lib/submissionPattern";
import { isSupportedShiftTime, timeToMinutes } from "../_lib/time";
import { isValidIsoDateString } from "../_lib/validation";
import { SHIFT_ASSIGNMENT_BREAK_LIMIT } from "../constants";

// シフト割当バリデーションの構造化エラー。
// サーバー（mutations.ts）とフロント（確定前チェック・エラー一覧UI）で共有する純粋モジュール。
// DBアクセス・Convex APIのインポート禁止（schemas.tsと同じ共有規約）。

export const SHIFT_ASSIGNMENT_VALIDATION = "SHIFT_ASSIGNMENT_VALIDATION" as const;

export type AssignmentIssueCode =
  | "INVALID_DATE_FORMAT"
  | "INVALID_TIME_FORMAT"
  | "OUT_OF_PERIOD"
  | "CLOSED_DAY"
  | "INVALID_TIME_ORDER"
  | "SHIFT_TYPE_REQUIRED"
  | "SHIFT_TYPE_NOT_FOUND"
  | "SHIFT_TYPE_TIME_MISMATCH"
  | "SHIFT_TYPE_NOT_ALLOWED"
  | "OUT_OF_BOARD_RANGE"
  | "OVERLAP"
  | "BREAK_LIMIT"
  | "BREAK_INVALID_TIME"
  | "BREAK_OUT_OF_SHIFT"
  | "BREAK_OVERLAP";

export type AssignmentIssue = {
  code: AssignmentIssueCode;
  date: string; // "YYYY-MM-DD"
  staffId: string;
  message: string;
};

export type ShiftAssignmentValidationErrorData = {
  code: typeof SHIFT_ASSIGNMENT_VALIDATION;
  issues: AssignmentIssue[];
};

const ISSUE_MESSAGES: Record<AssignmentIssueCode, string> = {
  INVALID_DATE_FORMAT: "日付の形式が正しくありません",
  INVALID_TIME_FORMAT: "時間の形式が正しくありません",
  OUT_OF_PERIOD: "募集期間内の日付を選んでください",
  CLOSED_DAY: "定休日にはシフトを登録できません",
  INVALID_TIME_ORDER: "終了時間は開始時間より後にしてください",
  SHIFT_TYPE_REQUIRED: "パターンを選択してください",
  SHIFT_TYPE_NOT_FOUND: "勤務パターンが見つかりません",
  SHIFT_TYPE_TIME_MISMATCH: "勤務パターンの時間と一致しません",
  SHIFT_TYPE_NOT_ALLOWED: "パターン選択の募集ではありません",
  OUT_OF_BOARD_RANGE: "設定したシフト時間内にしてください",
  OVERLAP: "同じスタッフの同じ日で、シフトの時間帯が重なっています。",
  BREAK_LIMIT: `休憩は1つの勤務に${SHIFT_ASSIGNMENT_BREAK_LIMIT}件まで入れられます`,
  BREAK_INVALID_TIME: "休憩の終了時間は開始時間より後にしてください",
  BREAK_OUT_OF_SHIFT: "休憩の開始は勤務開始より後、休憩の終了は勤務終了より前に設定してください。",
  BREAK_OVERLAP: "休憩の時間帯が重なっています",
};

export function buildAssignmentIssue(code: AssignmentIssueCode, date: string, staffId: string): AssignmentIssue {
  return { code, date, staffId, message: ISSUE_MESSAGES[code] };
}

export type ShiftAssignmentBreakInput = { startTime: string; endTime: string };

export type ShiftAssignmentValidationInput = {
  assignments: Array<{
    staffId: string;
    date: string;
    startTime: string;
    endTime: string;
    optionId?: string;
    breaks?: ReadonlyArray<ShiftAssignmentBreakInput>;
  }>;
  periodStart: string;
  periodEnd: string;
  closedDates: string[];
  pattern: ShiftSubmissionPattern;
};

// 全assignmentを検証し、違反を全件収集して返す（最初のエラーでthrowしない）。
// 1つのassignmentに複数の違反がある場合はチェック順で最初の1件のみ報告する
// （例: 時間順序が不正なら、ボード時間外チェックの誤検知を重ねて出さない）。
export function validateShiftAssignments(input: ShiftAssignmentValidationInput): AssignmentIssue[] {
  const { startTime, endTime } = getSubmissionPatternTimeRange(input.pattern);
  const boardStartMinutes = timeToMinutes(startTime);
  const boardEndMinutes = timeToMinutes(endTime);
  const closedDateSet = new Set(input.closedDates);
  const shiftTypeOptionById =
    input.pattern.kind === "shiftType"
      ? new Map(input.pattern.options.map((option) => [option.id, option]))
      : new Map<string, never>();

  const issues: AssignmentIssue[] = [];
  const rangesByStaffDate = new Map<string, Array<{ start: number; end: number; optionId?: string }>>();
  const workBlocksByStaffDate = buildWorkBlocksByStaffDate(input.assignments);

  for (const a of input.assignments) {
    const pushIssue = (code: AssignmentIssueCode) => issues.push(buildAssignmentIssue(code, a.date, a.staffId));

    if (!isValidIsoDateString(a.date)) {
      pushIssue("INVALID_DATE_FORMAT");
      continue;
    }
    if (a.date < input.periodStart || a.date > input.periodEnd) {
      pushIssue("OUT_OF_PERIOD");
      continue;
    }
    if (closedDateSet.has(a.date)) {
      pushIssue("CLOSED_DAY");
      continue;
    }

    if (!isSupportedShiftTime(a.startTime) || !isSupportedShiftTime(a.endTime)) {
      pushIssue("INVALID_TIME_FORMAT");
      continue;
    }

    const startMinutes = timeToMinutes(a.startTime);
    const endMinutes = timeToMinutes(a.endTime);

    if (startMinutes >= endMinutes) {
      pushIssue("INVALID_TIME_ORDER");
      continue;
    }

    if (input.pattern.kind === "shiftType") {
      if (a.optionId === undefined) {
        pushIssue("SHIFT_TYPE_REQUIRED");
        continue;
      }
      const option = shiftTypeOptionById.get(a.optionId);
      if (!option) {
        pushIssue("SHIFT_TYPE_NOT_FOUND");
        continue;
      }
      if (a.startTime !== option.startTime || a.endTime !== option.endTime) {
        pushIssue("SHIFT_TYPE_TIME_MISMATCH");
        continue;
      }
    } else if (a.optionId !== undefined) {
      pushIssue("SHIFT_TYPE_NOT_ALLOWED");
      continue;
    }

    if (startMinutes < boardStartMinutes || endMinutes > boardEndMinutes) {
      pushIssue("OUT_OF_BOARD_RANGE");
      continue;
    }

    const key = staffDateKey(a);
    const ranges = rangesByStaffDate.get(key) ?? [];
    const overlapsExisting = ranges.some(
      (range) =>
        startMinutes < range.end &&
        endMinutes > range.start &&
        (input.pattern.kind !== "shiftType" || range.optionId === a.optionId),
    );
    if (overlapsExisting) {
      pushIssue("OVERLAP");
      continue;
    }
    ranges.push({ start: startMinutes, end: endMinutes, ...(a.optionId ? { optionId: a.optionId } : {}) });
    rangesByStaffDate.set(key, ranges);

    const workBlock = (workBlocksByStaffDate.get(key) ?? []).find(
      (block) => block.start <= startMinutes && endMinutes <= block.end,
    ) ?? { start: startMinutes, end: endMinutes };
    const breakIssue = findBreakIssue(a.breaks ?? [], {
      startMinutes,
      endMinutes,
      workBlock,
      // 日付選択の勤務は時刻を持たないため、休憩を勤務時間の内側に限らない。
      requireInsideShift: input.pattern.kind !== "dateOnly",
    });
    if (breakIssue) pushIssue(breakIssue);
  }

  return issues;
}

const staffDateKey = (assignment: { staffId: string; date: string }): string =>
  `${assignment.staffId}-${assignment.date}`;

// 同じスタッフの同じ日で、隣り合う勤務と重なる勤務をまとめた、ひと続きの勤務。
// ポジションの違う勤務が隣り合う日は、境目に接する休憩を勤務の途中として受け付けるために使う。
function buildWorkBlocksByStaffDate(
  assignments: ShiftAssignmentValidationInput["assignments"],
): Map<string, Array<{ start: number; end: number }>> {
  const rangesByStaffDate = new Map<string, Array<{ start: number; end: number }>>();
  for (const a of assignments) {
    if (!isSupportedShiftTime(a.startTime) || !isSupportedShiftTime(a.endTime)) continue;
    const range = { start: timeToMinutes(a.startTime), end: timeToMinutes(a.endTime) };
    if (range.start >= range.end) continue;
    const key = staffDateKey(a);
    rangesByStaffDate.set(key, [...(rangesByStaffDate.get(key) ?? []), range]);
  }

  const blocksByStaffDate = new Map<string, Array<{ start: number; end: number }>>();
  for (const [key, ranges] of rangesByStaffDate) {
    const blocks: Array<{ start: number; end: number }> = [];
    for (const current of ranges.sort((a, b) => a.start - b.start || a.end - b.end)) {
      const previous = blocks.at(-1);
      if (previous && current.start <= previous.end) {
        previous.end = Math.max(previous.end, current.end);
        continue;
      }
      blocks.push({ ...current });
    }
    blocksByStaffDate.set(key, blocks);
  }
  return blocksByStaffDate;
}

// 休憩の違反を、件数、時刻、勤務時間の内側、重なりの順に確かめ、最初の1件を返す。
function findBreakIssue(
  breaks: ReadonlyArray<ShiftAssignmentBreakInput>,
  shift: {
    startMinutes: number;
    endMinutes: number;
    workBlock: { start: number; end: number };
    requireInsideShift: boolean;
  },
): AssignmentIssueCode | null {
  if (breaks.length > SHIFT_ASSIGNMENT_BREAK_LIMIT) return "BREAK_LIMIT";

  const ranges: Array<{ start: number; end: number }> = [];
  for (const item of breaks) {
    if (!isSupportedShiftTime(item.startTime) || !isSupportedShiftTime(item.endTime)) return "BREAK_INVALID_TIME";
    const start = timeToMinutes(item.startTime);
    const end = timeToMinutes(item.endTime);
    if (start >= end) return "BREAK_INVALID_TIME";
    if (shift.requireInsideShift) {
      const coversWholeShift = start === shift.startMinutes && end === shift.endMinutes;
      if (start < shift.startMinutes || end > shift.endMinutes || coversWholeShift) return "BREAK_OUT_OF_SHIFT";
      // 勤務の頭かお尻にある休憩は勤務ではないため、ひと続きの勤務の開始より後、終了より前だけを受け付ける。
      if (start <= shift.workBlock.start || end >= shift.workBlock.end) return "BREAK_OUT_OF_SHIFT";
    }
    if (ranges.some((range) => start < range.end && end > range.start)) return "BREAK_OVERLAP";
    ranges.push({ start, end });
  }
  return null;
}

// ConvexErrorのdataはサーバー境界を越える際にJSON文字列へシリアライズされることがある
// （convex-test等）。文字列ならパースを試み、構造化データに揃える。
function normalizeErrorData(data: unknown): unknown {
  if (typeof data !== "string") return data;
  try {
    return JSON.parse(data);
  } catch {
    return data;
  }
}

// ConvexErrorのdataからバリデーションissuesを取り出す（フロントのcatch用）。
// 構造化エラーでなければnullを返し、呼び出し元は従来のtoast表示にフォールバックする。
export function parseShiftAssignmentValidationError(error: unknown): AssignmentIssue[] | null {
  if (typeof error !== "object" || error === null || !("data" in error)) return null;
  const data = normalizeErrorData((error as { data: unknown }).data);
  if (typeof data !== "object" || data === null) return null;
  const { code, issues } = data as { code?: unknown; issues?: unknown };
  if (code !== SHIFT_ASSIGNMENT_VALIDATION || !Array.isArray(issues)) return null;
  const validIssues = issues.filter(
    (issue): issue is AssignmentIssue =>
      typeof issue === "object" &&
      issue !== null &&
      typeof issue.code === "string" &&
      typeof issue.date === "string" &&
      typeof issue.staffId === "string" &&
      typeof issue.message === "string",
  );
  // サーバーはissuesが1件以上のときしかthrowしない。フィルタ後に空＝形が壊れたエラーなので、
  // 一覧UIに空表示するのではなくtoastフォールバックへ回す
  return validIssues.length > 0 ? validIssues : null;
}
