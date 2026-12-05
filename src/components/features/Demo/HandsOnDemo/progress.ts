// シフト表の案内を、利用者の操作の結果から進める。手順の番号は、そのときの下書きから決める。
import { formatDateWithWeekday } from "@/src/domains/shift/date";
import { isLegacyCompatibleWorkPosition } from "@/src/domains/shift/positions";
import { formatShiftClockTime, timeToMinutes } from "@/src/domains/shift/time";
import type { ShiftData } from "@/src/domains/shift/types";
import {
  BREAK_STAFF_ID,
  BREAK_TIME,
  buildSatoMixedWork,
  HANDS_ON_KITCHEN_ID,
  HANDS_ON_POSITIONS,
  type HandsOnScenario,
  runHandsOnAutoCreate,
  SATO_REQUEST_TIME,
  SATO_STAFF_ID,
} from "./scenario";

export type HandsOnVariant = "simple" | "detail";

type StepInput = {
  variant: HandsOnVariant;
  shifts: ShiftData[];
  /** シフト表で最初に見せる日。手順はこの日の操作だけで判定する。 */
  day1: string;
  /** 「点線が希望シフトです」を読み、「次へ」を押した。 */
  acknowledged: boolean;
  /** くわしく表示で、自動作成を終えた。 */
  autoCreated: boolean;
  /** くわしく表示で、佐藤さんにホールを任せる話を読み、「次へ」を押した。 */
  hallStoryRead: boolean;
  /** くわしく表示で、右上の「ホール」を押した。 */
  hallPicked: boolean;
  /** くわしく表示で、18時〜20時をキッチンに変える話を読み、「次へ」を押した。 */
  kitchenStoryRead: boolean;
  /** 勤務の範囲をドラッグして開くメニューに、次に選ぶ項目（シンプル表示は「休憩」、くわしく表示は「キッチン」）が出ている。 */
  rangeMenuOpen: boolean;
  /** くわしく表示で、ホールとキッチンを分けた佐藤さんの勤務の説明を読み、「次へ」を押した。 */
  mixedWorkRead: boolean;
  /** くわしく表示で、自動作成の画面が開いている。 */
  autoCreateOpen: boolean;
  /** くわしく表示で、自動作成のあとに人数の帯の説明を読み、「次へ」を押した。 */
  staffingRead: boolean;
};

const findShift = (shifts: ShiftData[], staffId: string, date: string) =>
  shifts.find((shift) => shift.staffId === staffId && shift.date === date);

const workSegments = (shift: ShiftData | undefined) => shift?.positions.filter(isLegacyCompatibleWorkPosition) ?? [];

/**
 * いま案内する手順の番号を返す。
 * シンプル：0 希望を確かめる、1 勤務時間を設定する、2 渡辺さんの12時〜13時をドラッグする、3 開いたメニューで「休憩」を選ぶ、
 * 4 確定する。
 * くわしく：0 希望を確かめる、1 ホールを任せる話、2 右上のホールを押す、3 17時〜22時をドラッグする、
 * 4 キッチンに変える話、5 18時〜20時をドラッグする、6 キッチンを選ぶ、7 分けた勤務の色の説明を読む、
 * 8 「自動作成」を押す、9 開いた画面の「作成する」を押す、10 人数の帯の説明を読む、11 確定する。
 * くわしく表示は話の順に進めるが、先に勤務やキッチンを入れたときは、その先の手順へ進める。
 */
export const getHandsOnStepIndex = ({
  variant,
  shifts,
  day1,
  acknowledged,
  autoCreated,
  hallStoryRead,
  hallPicked,
  kitchenStoryRead,
  rangeMenuOpen,
  mixedWorkRead,
  autoCreateOpen,
  staffingRead,
}: StepInput): number => {
  if (!acknowledged) return 0;

  if (variant === "detail") {
    // 自動作成を終えたら、そのあとの下書きによらず、人数の帯の説明を経て確定へ進める。
    if (autoCreated) return staffingRead ? 11 : 10;
    const satoWork = workSegments(findShift(shifts, SATO_STAFF_ID, day1));
    if (satoWork.length === 0) {
      if (!hallStoryRead) return 1;
      return hallPicked ? 3 : 2;
    }
    if (satoWork.some((segment) => segment.positionId === HANDS_ON_KITCHEN_ID)) {
      if (!mixedWorkRead) return 7;
      return autoCreateOpen ? 9 : 8;
    }
    if (!kitchenStoryRead) return 4;
    return rangeMenuOpen ? 6 : 5;
  }

  if (workSegments(findShift(shifts, SATO_STAFF_ID, day1)).length === 0) return 1;
  const breaks = findShift(shifts, BREAK_STAFF_ID, day1)?.breaks ?? [];
  if (breaks.length === 0) return rangeMenuOpen ? 3 : 2;
  return 4;
};

type SpStepInput = Pick<StepInput, "variant" | "shifts" | "day1" | "acknowledged" | "autoCreated"> & {
  /** 佐藤さんの勤務を編集する画面が開いている。 */
  editingSato: boolean;
  /** 佐藤さんの勤務を編集する画面で、開始と終了の両方を選んでいる。 */
  timesChosen: boolean;
  /** 「保存・確定」のメニューが開いている。 */
  actionsMenuOpen: boolean;
  /** くわしく表示で、自動作成の画面が開いている。 */
  autoCreateOpen: boolean;
};

/**
 * スマートフォンで、いま案内する手順の番号を返す。勤務はカードをタップして開く画面で入れ、確定はメニューから行う。
 * スマートフォンでは範囲をドラッグできないため、休憩とキッチンに変える手順は案内しない。
 * どちらも：0 希望を確かめる、1 佐藤さんのカードをタップする、2 開始と終了を選ぶ、3 「変更する」を押す。
 * シンプル：4 「保存・確定」を押す、5 「シフトを確定」を押す。
 * くわしく：4 「保存・確定」を押す、5 「シフトを自動作成」を押す、6 「作成する」を押す、
 * 7 「保存・確定」を押す、8 「シフトを確定」を押す。
 */
export const getHandsOnSpStepIndex = ({
  variant,
  shifts,
  day1,
  acknowledged,
  autoCreated,
  editingSato,
  timesChosen,
  actionsMenuOpen,
  autoCreateOpen,
}: SpStepInput): number => {
  if (!acknowledged) return 0;
  // 自動作成を終えたら、そのあとの下書きによらず確定へ進める。
  if (variant === "detail" && autoCreated) return actionsMenuOpen ? 8 : 7;
  if (workSegments(findShift(shifts, SATO_STAFF_ID, day1)).length === 0) {
    if (!editingSato) return 1;
    return timesChosen ? 3 : 2;
  }
  if (variant === "detail" && autoCreateOpen) return 6;
  return actionsMenuOpen ? 5 : 4;
};

/**
 * シフト表の手順を終えたときの下書き。シフト表を通らずに、上の段から「確定シフトを送る」へ移ったときに送る。
 * シンプル：佐藤さんの初日に希望どおりの勤務を入れ、渡辺さんの初日に休憩を入れる。
 * くわしく：佐藤さんの初日に、ホールとキッチンを分けた勤務を入れてから自動作成した下書きにする。
 * 自動作成は佐藤さんの初日の勤務を残す。休憩は、自動作成の既定どおり入れる。
 */
export const buildHandsOnCompletedShifts = (variant: HandsOnVariant, scenario: HandsOnScenario): ShiftData[] => {
  const day1 = scenario.dates[0];
  if (variant === "detail") {
    const handMade = scenario.requests.map((shift) =>
      shift.staffId === SATO_STAFF_ID && shift.date === day1
        ? { ...shift, positions: buildSatoMixedWork(day1) }
        : shift,
    );
    return runHandsOnAutoCreate(scenario, handMade, true);
  }

  const hall = HANDS_ON_POSITIONS[0];
  return scenario.simpleInitialShifts.map((shift) => {
    if (shift.date !== day1) return shift;
    if (shift.staffId === SATO_STAFF_ID) {
      return {
        ...shift,
        positions: [
          {
            id: `seg-${shift.staffId}-${day1}`,
            positionId: hall.id,
            positionName: hall.name,
            color: hall.color,
            start: SATO_REQUEST_TIME.start,
            end: SATO_REQUEST_TIME.end,
          },
        ],
      };
    }
    if (shift.staffId === BREAK_STAFF_ID) return { ...shift, breaks: [{ ...BREAK_TIME }] };
    return shift;
  });
};

/**
 * PCで、開いたメニューや画面の中を照らす手順の番号。シンプル表示はメニューの「休憩」、
 * くわしく表示はメニューの「キッチン」と、自動作成の画面の「作成する」。
 */
export const HANDS_ON_LAYER_STEPS: Record<HandsOnVariant, readonly number[]> = { simple: [3], detail: [6, 9] };
/** スマートフォンで、佐藤さんの勤務を入れる最後の手順（「変更する」を押す）の番号。この手順を終えたときに褒める。 */
export const HANDS_ON_SP_WORK_SET_STEP: Record<HandsOnVariant, number> = { simple: 3, detail: 3 };

export type ConfirmRow = {
  /** 「11/30(月)」の形。 */
  dateLabel: string;
  /** 「17:00-22:00」の形。勤務がない日はnull。 */
  timeLabel: string | null;
};

/** 確定したシフトのお知らせに並べる、その人の日ごとの勤務。製品のLINEと同じく、最初の開始から最後の終了までを出す。 */
export const buildConfirmRows = (shifts: ShiftData[], staffId: string, dates: string[]): ConfirmRow[] =>
  dates.map((date) => {
    const work = workSegments(findShift(shifts, staffId, date));
    if (work.length === 0) return { dateLabel: formatDateWithWeekday(date), timeLabel: null };
    const start = work.reduce(
      (min, segment) => (timeToMinutes(segment.start) < timeToMinutes(min) ? segment.start : min),
      work[0].start,
    );
    const end = work.reduce(
      (max, segment) => (timeToMinutes(segment.end) > timeToMinutes(max) ? segment.end : max),
      work[0].end,
    );
    return {
      dateLabel: formatDateWithWeekday(date),
      timeLabel: `${formatShiftClockTime(start)}-${formatShiftClockTime(end)}`,
    };
  });
