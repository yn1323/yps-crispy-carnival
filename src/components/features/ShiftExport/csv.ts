import { getEffectiveBreaks } from "@/src/domains/shift/breaks";
import { minutesToTime, timeToMinutes } from "@/src/domains/shift/time";
import { getExportStaffName } from "./daily";
import type { ShiftExportData } from "./types";

// CSVの行とファイルを作る純粋処理。プレビューの表とファイルは、ここで作った同じ行から作る。
// 列は日付、スタッフ名、開始、終了、休憩の5つに限る。メールアドレス、ポジション、パターンの名前、下書きか確定済みかは出さない。

export const SHIFT_CSV_HEADER = ["日付", "スタッフ名", "開始", "終了", "休憩"] as const;

/** CSVの1行。値は、SHIFT_CSV_HEADERの順に並べる。 */
export type ShiftCsvRow = readonly [date: string, staffName: string, start: string, end: string, breaks: string];

type Assignment = ShiftExportData["assignments"][number];
type Range = { start: number; end: number };

// 表計算ソフトで数式として読まれる先頭の文字。全角の記号も、Excelが数式として読む場合があるため含める。
const FORMULA_PREFIX = /^[=+\-@＝＋－＠\t\r\n]/;

/**
 * CSVに書くスタッフ名。数式として読まれる文字で始まる名前だけ、先頭に「'」を付ける。
 * スタッフ名は、スタッフ本人が登録の申請で入れる場合があるためである（OWASPのCSV Injection）。
 */
const toCsvStaffName = (staff: ShiftExportData["staffs"][number]): string => {
  const name = getExportStaffName(staff);
  return FORMULA_PREFIX.test(name) ? `'${name}` : name;
};

/** 重なる勤務と接する勤務をつなぎ、ひと続きの勤務にする。ポジションの境目では分けない。 */
const toWorkBlocks = (assignments: readonly Assignment[]): Range[] => {
  const blocks: Range[] = [];
  const ranges = assignments
    .map(({ startTime, endTime }) => ({ start: timeToMinutes(startTime), end: timeToMinutes(endTime) }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  for (const range of ranges) {
    const previous = blocks.at(-1);
    if (previous && range.start <= previous.end) previous.end = Math.max(previous.end, range.end);
    else blocks.push({ ...range });
  }
  return blocks;
};

/** その日の休憩のうち、実際に効く部分。シフト表と同じ処理で求める。 */
const toEffectiveBreaks = (assignments: readonly Assignment[]): Range[] =>
  getEffectiveBreaks(
    {
      positions: assignments.map(({ startTime, endTime, positionId }, index) => ({
        id: String(index),
        positionId: positionId ?? "",
        positionName: "",
        color: "",
        start: startTime,
        end: endTime,
      })),
      breaks: assignments.flatMap(({ breaks }) =>
        (breaks ?? []).map(({ startTime, endTime }) => ({ start: startTime, end: endTime })),
      ),
    },
    { clipToWork: true },
  ).map(({ start, end }) => ({ start: timeToMinutes(start), end: timeToMinutes(end) }));

const formatRange = ({ start, end }: Range): string => `${minutesToTime(start)}-${minutesToTime(end)}`;

/** 1人1日ぶんの勤務を行にする。時刻は開始の早い順に並べる。 */
const toDayRows = (
  pattern: ShiftExportData["recruitment"]["submissionPattern"],
  assignments: readonly Assignment[],
): { start: string; end: string; breaks: string }[] => {
  if (pattern.kind === "dateOnly") return [{ start: "", end: "", breaks: "" }];
  if (pattern.kind === "shiftType") {
    // 入ったパターンごとに1行にする。時刻が続いていても、重なっていてもまとめない。
    const byOption = new Map<string, Assignment>();
    for (const assignment of assignments) {
      const key = assignment.optionId ?? `${assignment.startTime}-${assignment.endTime}`;
      if (!byOption.has(key)) byOption.set(key, assignment);
    }
    return [...byOption.values()]
      .map(({ startTime, endTime }) => ({ start: timeToMinutes(startTime), end: timeToMinutes(endTime) }))
      .sort((a, b) => a.start - b.start || a.end - b.end)
      .map(({ start, end }) => ({ start: minutesToTime(start), end: minutesToTime(end), breaks: "" }));
  }
  const breaks = toEffectiveBreaks(assignments);
  return toWorkBlocks(assignments).map((block) => ({
    start: minutesToTime(block.start),
    end: minutesToTime(block.end),
    breaks: breaks
      .filter((range) => range.start >= block.start && range.end <= block.end)
      .map(formatRange)
      .join(";"),
  }));
};

/**
 * CSVの行を作る。日付、スタッフの並び順（「固定」の並び）、開始の順に並べる。定休日の勤務は書かない。
 * 時刻と休憩の確かめは、帳票と同じく buildExportSchedule で済ませた内容を受け取る前提にする。
 */
export function buildShiftCsvRows(data: ShiftExportData): ShiftCsvRow[] {
  const { recruitment } = data;
  const closedDates = new Set(recruitment.shopClosedDates);
  const byDateStaff = new Map<string, Assignment[]>();
  for (const assignment of data.assignments) {
    if (closedDates.has(assignment.date)) continue;
    const key = `${assignment.date}:${assignment.staffId}`;
    const current = byDateStaff.get(key);
    if (current) current.push(assignment);
    else byDateStaff.set(key, [assignment]);
  }
  const dates = [...new Set(data.assignments.map(({ date }) => date))].sort();
  const rows: ShiftCsvRow[] = [];
  for (const date of dates) {
    for (const staff of data.staffs) {
      const assignments = byDateStaff.get(`${date}:${staff.id}`);
      if (!assignments) continue;
      const staffName = toCsvStaffName(staff);
      for (const { start, end, breaks } of toDayRows(recruitment.submissionPattern, assignments)) {
        rows.push([date.replaceAll("-", "/"), staffName, start, end, breaks]);
      }
    }
  }
  return rows;
}

/** RFC 4180の引用符。カンマ、「"」、改行を含む値と、数式を避けるために「'」を付けた名前を「"」で囲む。 */
const escapeCsvValue = (value: string): string =>
  /[",\r\n]/.test(value) || /^'[=+\-@＝＋－＠\t\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

/** CSVの本文。1行目は項目名、改行はCRLFにする。BOMは付けない。 */
export const toShiftCsvText = (rows: readonly ShiftCsvRow[]): string =>
  [SHIFT_CSV_HEADER, ...rows]
    .map((row) => row.map(escapeCsvValue).join(","))
    .join("\r\n")
    .concat("\r\n");

/** CSVのファイル。Excelで文字化けしないよう、BOM付きのUTF-8にする。 */
export const createShiftCsv = (rows: readonly ShiftCsvRow[]): Blob =>
  new Blob([`﻿${toShiftCsvText(rows)}`], { type: "text/csv;charset=utf-8" });
