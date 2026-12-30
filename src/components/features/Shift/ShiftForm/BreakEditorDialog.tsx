import { Field, Flex, HStack, Text, VisuallyHidden, VStack } from "@chakra-ui/react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useEffect, useMemo, useState } from "react";
import { LuPlus, LuTrash2 } from "react-icons/lu";
import { Button, IconButton } from "@/src/components/ui/Button";
import { Dialog } from "@/src/components/ui/Dialog";
import { Select, type SelectItemType } from "@/src/components/ui/Select";
import { BREAK_TIME_UNIT_MINUTES, getEffectiveBreaks, getWorkBlocks, mergeBreaks } from "@/src/domains/shift/breaks";
import { formatDateWithWeekday } from "@/src/domains/shift/date";
import { isCanonicalWorkPosition } from "@/src/domains/shift/positions";
import {
  formatShiftClockTimeRange,
  generateShiftTimeOptions,
  minutesToTime,
  timeToMinutes,
} from "@/src/domains/shift/time";
import type { ShiftData, ShiftTimeRange } from "@/src/domains/shift/types";
import { breakEditorTargetAtom, setShiftBreaksAtom, shiftConfigAtom, shiftsAtom } from "./stores";

const DAY_START_MINUTES = 0;
const DAY_END_MINUTES = 24 * 60;
const DEFAULT_BREAK_MINUTES = 60;

type BreakRow = { key: number; start: string; end: string };

/** 開始と終了の両方が入った行か。どちらかが空欄の行は、入力の途中として扱う。 */
const isFilledBreakRow = (row: Pick<BreakRow, "start" | "end">) => row.start !== "" && row.end !== "";

/**
 * 休憩を入れられる時刻の範囲。日付選択は1日のどこでも入れられる。
 * 時刻を持つ勤務は、勤務の開始より後、終了より前に入れるため、最初の開始と最後の終了の1刻み内側を範囲にする。
 * 勤務が短く、内側に1刻みも残らない場合は、勤務の開始から終了までを返す（入力は検証で止める）。
 */
export const getBreakEditorRange = (
  shift: Pick<ShiftData, "positions">,
  isDateOnly: boolean,
): { startMinutes: number; endMinutes: number } | null => {
  const work = shift.positions.filter(isCanonicalWorkPosition);
  if (work.length === 0) return null;
  if (isDateOnly) return { startMinutes: DAY_START_MINUTES, endMinutes: DAY_END_MINUTES };
  const workStart = Math.min(...work.map((position) => timeToMinutes(position.start)));
  const workEnd = Math.max(...work.map((position) => timeToMinutes(position.end)));
  const innerStart = (Math.floor(workStart / BREAK_TIME_UNIT_MINUTES) + 1) * BREAK_TIME_UNIT_MINUTES;
  const innerEnd = (Math.ceil(workEnd / BREAK_TIME_UNIT_MINUTES) - 1) * BREAK_TIME_UNIT_MINUTES;
  return innerEnd - innerStart >= BREAK_TIME_UNIT_MINUTES
    ? { startMinutes: innerStart, endMinutes: innerEnd }
    : { startMinutes: workStart, endMinutes: workEnd };
};

/**
 * 休憩の入力を検証し、最初に見つけた違反の文言を返す。違反がなければnullを返す。
 * 重なる休憩と隣り合う休憩は、保存のときに1つにまとめるため、まとめた結果を検証する。
 */
export const findBreakEditorError = (
  rows: ReadonlyArray<Pick<BreakRow, "start" | "end">>,
  shift: Pick<ShiftData, "positions">,
  isDateOnly: boolean,
): string | null => {
  const ranges = rows.map((row) => ({ start: timeToMinutes(row.start), end: timeToMinutes(row.end) }));
  if (
    ranges.some((range) => !Number.isFinite(range.start) || !Number.isFinite(range.end) || range.start >= range.end)
  ) {
    return "休憩の終了時間は開始時間より後にしてください";
  }
  if (isDateOnly) return null;
  const merged = mergeBreaks(rows).map((row) => ({ start: timeToMinutes(row.start), end: timeToMinutes(row.end) }));
  const segments = shift.positions
    .filter(isCanonicalWorkPosition)
    .map((position) => ({ start: timeToMinutes(position.start), end: timeToMinutes(position.end) }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  // 勤務区間をまるごと覆う休憩は、その勤務がないのと同じになるため受け付けない。
  const coversWholeSegment = merged.some((range) =>
    segments.some((segment) => range.start <= segment.start && range.end >= segment.end),
  );
  if (coversWholeSegment) return "1つの勤務時間帯をすべて休憩にすることはできません。";
  // ポジションの違う勤務が隣り合う日は、境目をまたぐ休憩も入れられる。隣り合う勤務をひと続きとして確かめる。
  const work: Array<{ start: number; end: number }> = [];
  for (const segment of segments) {
    const previous = work.at(-1);
    if (previous && segment.start <= previous.end) {
      previous.end = Math.max(previous.end, segment.end);
      continue;
    }
    work.push({ ...segment });
  }
  // 勤務の頭かお尻にある休憩は勤務ではないため、ひと続きの勤務の開始より後、終了より前だけを受け付ける。
  const isInsideWork = merged.every((range) =>
    work.some((segment) => range.start > segment.start && range.end < segment.end),
  );
  return isInsideWork ? null : "休憩の開始は勤務開始より後、休憩の終了は勤務終了より前に設定してください。";
};

/** スマートフォンの編集シートで休憩を足したときの初期値。入れられる範囲の真ん中に、1時間（範囲が短ければその長さ）で入れる。 */
export const buildNewBreak = (range: { startMinutes: number; endMinutes: number }): ShiftTimeRange => {
  const length = Math.min(
    DEFAULT_BREAK_MINUTES,
    Math.max(BREAK_TIME_UNIT_MINUTES, range.endMinutes - range.startMinutes),
  );
  const centered = range.startMinutes + (range.endMinutes - range.startMinutes - length) / 2;
  const start = Math.round(centered / BREAK_TIME_UNIT_MINUTES) * BREAK_TIME_UNIT_MINUTES;
  return { start: minutesToTime(start), end: minutesToTime(start + length) };
};

/**
 * 選んだ日の休憩を編集するDialog。
 * 時間指定のPCの日別表示で、勤務のバーの範囲を選んで開くメニューの「休憩を追加」（休憩を選んでいる間は「休憩を変更」）から開く。
 * 時間指定のスマートフォンでは開かず、勤務の編集シートの中で休憩も編集する。パターン選択と日付選択は休憩を扱わないため、開かない。
 */
export const BreakEditorDialog = () => {
  const [target, setTarget] = useAtom(breakEditorTargetAtom);
  const config = useAtomValue(shiftConfigAtom);
  const shifts = useAtomValue(shiftsAtom);
  const setShiftBreaks = useSetAtom(setShiftBreaksAtom);
  const [rows, setRows] = useState<BreakRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const shift = useMemo(
    () => (target ? shifts.find((item) => item.staffId === target.staffId && item.date === target.date) : undefined),
    [shifts, target],
  );
  const staff = target ? config.staffs.find((item) => item.id === target.staffId) : undefined;
  const isDateOnly = config.submissionPattern.kind === "dateOnly";
  const range = useMemo(() => (shift ? getBreakEditorRange(shift, isDateOnly) : null), [shift, isDateOnly]);

  // 開くたびに、その日の休憩から入力を作り直す。勤務の長さを変えて勤務の頭かお尻にかかった休憩は、休憩として扱わないため出さない。
  // 休憩のない日は、すぐ入力できるよう、開始と終了が空欄の行を1つ出す。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 編集中に勤務が再描画されても入力を保つため、対象の日が変わったときだけ初期化する。
  useEffect(() => {
    const breaks = shift ? getEffectiveBreaks(shift, { clipToWork: !isDateOnly }) : [];
    setRows(
      breaks.length > 0
        ? breaks.map((item, index) => ({ key: index, start: item.start, end: item.end }))
        : [{ key: 0, start: "", end: "" }],
    );
    setError(null);
  }, [target]);

  const timeOptions = useMemo<SelectItemType[]>(
    () =>
      range
        ? generateShiftTimeOptions({
            startMinutes: range.startMinutes,
            endMinutes: range.endMinutes,
            stepMinutes: BREAK_TIME_UNIT_MINUTES,
          })
        : [],
    [range],
  );

  const close = () => setTarget(null);
  const isOpen = target !== null && shift !== undefined && staff !== undefined && range !== null;
  if (!isOpen || !target || !shift || !staff || !range) return null;

  // 勤務は、バーの見た目と同じく、ひと続きの勤務ごとに出す。ポジションの境目では区切らない。
  const workLabel = isDateOnly
    ? "出勤"
    : getWorkBlocks(shift)
        .map((block) => formatShiftClockTimeRange(minutesToTime(block.start), minutesToTime(block.end)))
        .join(" / ");

  const updateRow = (key: number, patch: Partial<Pick<BreakRow, "start" | "end">>) => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
    setError(null);
  };

  // 空欄の行と、開始か終了の片方だけが入った行は、保存のときに無視する。
  const filledRows = rows.filter(isFilledBreakRow);
  const hasIncompleteRow = filledRows.length < rows.length;

  const handleSubmit = () => {
    const nextError = findBreakEditorError(filledRows, shift, isDateOnly);
    if (nextError) {
      setError(nextError);
      return;
    }
    setShiftBreaks({
      staffId: target.staffId,
      date: target.date,
      // 重なる休憩と隣り合う休憩は、いちばん早い開始からいちばん遅い終了までの1つにまとめて入れる。
      breaks: mergeBreaks(filledRows.map((row) => ({ start: row.start, end: row.end }))),
    });
    close();
  };

  return (
    <Dialog
      title={`${staff.name}の休憩  ${formatDateWithWeekday(target.date)}`}
      isOpen
      onOpenChange={(details) => {
        if (!details.open) close();
      }}
      onClose={close}
      onSubmit={handleSubmit}
      submitLabel="変更する"
    >
      <VStack gap={4} align="stretch">
        <Text fontSize="sm" color="gray.600">
          勤務：{workLabel}
        </Text>
        {rows.length === 0 ? (
          <Text fontSize="sm" color="gray.600">
            休憩は入っていません。
          </Text>
        ) : (
          <VStack gap={3} align="stretch">
            {rows.map((row, index) => (
              <HStack key={row.key} gap={2} align="center" role="group" aria-label={`休憩${index + 1}`}>
                <Field.Root flex={1}>
                  <Field.Label>
                    <VisuallyHidden>休憩{index + 1}の開始時間</VisuallyHidden>
                  </Field.Label>
                  <Select
                    items={timeOptions}
                    value={row.start}
                    onChange={(value) => updateRow(row.key, { start: value })}
                    placeholder=""
                    size="sm"
                    usePortal={false}
                  />
                </Field.Root>
                <Text fontSize="sm" color="gray.400">
                  ~
                </Text>
                <Field.Root flex={1}>
                  <Field.Label>
                    <VisuallyHidden>休憩{index + 1}の終了時間</VisuallyHidden>
                  </Field.Label>
                  <Select
                    items={timeOptions}
                    value={row.end}
                    onChange={(value) => updateRow(row.key, { end: value })}
                    placeholder=""
                    size="sm"
                    usePortal={false}
                  />
                </Field.Root>
                <IconButton
                  aria-label={`休憩${index + 1}を削除`}
                  size="sm"
                  variant="ghost"
                  colorPalette="red"
                  minW="44px"
                  h="44px"
                  onClick={() => {
                    setRows((current) => current.filter((item) => item.key !== row.key));
                    setError(null);
                  }}
                >
                  <LuTrash2 />
                </IconButton>
              </HStack>
            ))}
          </VStack>
        )}
        {error && (
          <Text role="alert" fontSize="sm" color="red.600">
            {error}
          </Text>
        )}
        {/* 足した行は開始と終了を空欄で出す。入力の途中の行がある間は、次の行を足せない。 */}
        <Flex justify="flex-end">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={hasIncompleteRow}
            onClick={() => {
              setRows((current) => [
                ...current,
                { key: Math.max(-1, ...current.map((row) => row.key)) + 1, start: "", end: "" },
              ]);
              setError(null);
            }}
          >
            <LuPlus aria-hidden />
            休憩を追加
          </Button>
        </Flex>
      </VStack>
    </Dialog>
  );
};
