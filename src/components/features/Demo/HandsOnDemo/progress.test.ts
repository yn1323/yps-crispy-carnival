import { describe, expect, it } from "vitest";
import type { PositionSegment, ShiftData } from "@/src/domains/shift/types";
import { buildConfirmRows, buildHandsOnCompletedShifts, getHandsOnSpStepIndex, getHandsOnStepIndex } from "./progress";
import {
  BREAK_STAFF_ID,
  buildHandsOnScenario,
  HANDS_ON_KITCHEN_ID,
  HANDS_ON_POSITIONS,
  SATO_STAFF_ID,
} from "./scenario";

const DAY1 = "2026-11-30";
const HALL = HANDS_ON_POSITIONS[0];

const segment = (start: string, end: string, positionId = HALL.id, positionName = HALL.name): PositionSegment => ({
  id: `${positionId}-${start}`,
  positionId,
  positionName,
  color: "#000000",
  start,
  end,
});

const shift = (
  staffId: string,
  date: string,
  positions: PositionSegment[],
  breaks: ShiftData["breaks"] = [],
): ShiftData => ({
  id: `shift-${staffId}-${date}`,
  staffId,
  staffName: staffId,
  date,
  requestedTime: null,
  positions,
  breaks,
});

type StepFlags = {
  acknowledged?: boolean;
  autoCreated?: boolean;
  hallStoryRead?: boolean;
  hallPicked?: boolean;
  kitchenStoryRead?: boolean;
  rangeMenuOpen?: boolean;
  mixedWorkRead?: boolean;
  autoCreateOpen?: boolean;
  staffingRead?: boolean;
};

const step = (variant: "simple" | "detail", shifts: ShiftData[], flags: StepFlags = {}) =>
  getHandsOnStepIndex({
    variant,
    shifts,
    day1: DAY1,
    acknowledged: flags.acknowledged ?? true,
    autoCreated: flags.autoCreated ?? false,
    hallStoryRead: flags.hallStoryRead ?? false,
    hallPicked: flags.hallPicked ?? false,
    kitchenStoryRead: flags.kitchenStoryRead ?? false,
    rangeMenuOpen: flags.rangeMenuOpen ?? false,
    mixedWorkRead: flags.mixedWorkRead ?? false,
    autoCreateOpen: flags.autoCreateOpen ?? false,
    staffingRead: flags.staffingRead ?? false,
  });

describe("シンプル表示の案内の手順", () => {
  it("「次へ」を押すまでは、希望を確かめる手順にとどまる", () => {
    expect(step("simple", [shift(SATO_STAFF_ID, DAY1, [segment("17:00", "22:00")])], { acknowledged: false })).toBe(0);
  });

  it("佐藤さんの初日に勤務がなければ、勤務時間を設定する手順にする", () => {
    expect(step("simple", [shift(SATO_STAFF_ID, DAY1, [])])).toBe(1);
  });

  it("佐藤さんのほかの日に勤務があっても、初日になければ勤務時間を設定する手順にする", () => {
    expect(step("simple", [shift(SATO_STAFF_ID, "2026-12-02", [segment("17:00", "22:00")])])).toBe(1);
  });

  it("佐藤さんに勤務を入れ、渡辺さんに休憩がなければ、渡辺さんの勤務をドラッグする手順にし、範囲のメニューが開いたら「休憩」を選ぶ手順にする", () => {
    const shifts = [
      shift(SATO_STAFF_ID, DAY1, [segment("17:00", "22:00")]),
      shift(BREAK_STAFF_ID, DAY1, [segment("10:00", "17:00")]),
    ];
    expect(step("simple", shifts)).toBe(2);
    expect(step("simple", shifts, { rangeMenuOpen: true })).toBe(3);
  });

  it("渡辺さんに休憩を入れたら、範囲のメニューが開いていても確定する手順にする", () => {
    const shifts = [
      shift(SATO_STAFF_ID, DAY1, [segment("17:00", "22:00")]),
      shift(BREAK_STAFF_ID, DAY1, [segment("10:00", "17:00")], [{ start: "12:00", end: "13:00" }]),
    ];
    expect(step("simple", shifts)).toBe(4);
    expect(step("simple", shifts, { rangeMenuOpen: true })).toBe(4);
  });
});

describe("くわしく表示の案内の手順", () => {
  const hallWork = [shift(SATO_STAFF_ID, DAY1, [segment("17:00", "22:00")])];
  const kitchenWork = [
    shift(SATO_STAFF_ID, DAY1, [
      segment("17:00", "18:00"),
      segment("18:00", "20:00", HANDS_ON_KITCHEN_ID, "キッチン"),
      segment("20:00", "22:00"),
    ]),
  ];

  it("佐藤さんの初日に勤務がなければ、まずホールを任せる話を読む手順にする", () => {
    expect(step("detail", [])).toBe(1);
  });

  it("話を読んだら、右上のホールを押す手順にする", () => {
    expect(step("detail", [], { hallStoryRead: true })).toBe(2);
  });

  it("ホールを押したら、17時〜22時をドラッグする手順にする", () => {
    expect(step("detail", [], { hallStoryRead: true, hallPicked: true })).toBe(3);
  });

  it("佐藤さんの勤務がホールだけなら、キッチンに変える話を読む手順にする。ホールを押す前に勤務を入れても進める", () => {
    expect(step("detail", hallWork)).toBe(4);
    expect(step("detail", hallWork, { hallStoryRead: true, hallPicked: true })).toBe(4);
  });

  it("キッチンの話を読んだら、18時〜20時をドラッグする手順にし、範囲のメニューが開いたらキッチンを選ぶ手順にする", () => {
    expect(step("detail", hallWork, { kitchenStoryRead: true })).toBe(5);
    expect(step("detail", hallWork, { kitchenStoryRead: true, rangeMenuOpen: true })).toBe(6);
  });

  it("佐藤さんの勤務にキッチンがあれば、話を読む前でも、分けた勤務の色の説明を読む手順にする", () => {
    expect(step("detail", kitchenWork)).toBe(7);
    expect(step("detail", kitchenWork, { kitchenStoryRead: true, rangeMenuOpen: true })).toBe(7);
  });

  it("色の説明を読むまでは、自動作成の画面が開いていても、説明を読む手順にとどまる", () => {
    expect(step("detail", kitchenWork, { autoCreateOpen: true })).toBe(7);
  });

  it("色の説明を読んだら、自動で作る手順にし、自動作成の画面が開いたら「作成する」を押す手順にする", () => {
    expect(step("detail", kitchenWork, { mixedWorkRead: true })).toBe(8);
    expect(step("detail", kitchenWork, { mixedWorkRead: true, autoCreateOpen: true })).toBe(9);
  });

  it("自動作成を終えたら、そのあとの下書きによらず、人数の帯の説明を読む手順にする", () => {
    expect(step("detail", [], { autoCreated: true })).toBe(10);
    expect(step("detail", kitchenWork, { autoCreated: true, autoCreateOpen: true })).toBe(10);
  });

  it("人数の帯の説明を読んだら、確定する手順にする", () => {
    expect(step("detail", kitchenWork, { autoCreated: true, staffingRead: true })).toBe(11);
  });

  it("「次へ」を押すまでは、自動作成を終えていても希望を確かめる手順にとどまる", () => {
    expect(step("detail", [], { acknowledged: false, autoCreated: true })).toBe(0);
  });
});

type SpStepFlags = {
  acknowledged?: boolean;
  autoCreated?: boolean;
  editingSato?: boolean;
  timesChosen?: boolean;
  actionsMenuOpen?: boolean;
  autoCreateOpen?: boolean;
};

const spStep = (variant: "simple" | "detail", shifts: ShiftData[], flags: SpStepFlags = {}) =>
  getHandsOnSpStepIndex({
    variant,
    shifts,
    day1: DAY1,
    acknowledged: flags.acknowledged ?? true,
    autoCreated: flags.autoCreated ?? false,
    editingSato: flags.editingSato ?? false,
    timesChosen: flags.timesChosen ?? false,
    actionsMenuOpen: flags.actionsMenuOpen ?? false,
    autoCreateOpen: flags.autoCreateOpen ?? false,
  });

describe("スマートフォンの案内の手順", () => {
  const satoWork = [shift(SATO_STAFF_ID, DAY1, [segment("17:00", "22:00")])];

  it("「次へ」を押すまでは、勤務を入れていても希望を確かめる手順にとどまる", () => {
    expect(spStep("simple", satoWork, { acknowledged: false })).toBe(0);
    expect(spStep("detail", [], { acknowledged: false, autoCreated: true })).toBe(0);
  });

  it("佐藤さんの初日に勤務がなければ、カードをタップし、開始と終了を選び、「変更する」を押す順に進める", () => {
    for (const variant of ["simple", "detail"] as const) {
      expect(spStep(variant, [])).toBe(1);
      expect(spStep(variant, [], { editingSato: true })).toBe(2);
      expect(spStep(variant, [], { editingSato: true, timesChosen: true })).toBe(3);
    }
  });

  it("開始と終了を選んでも、編集する画面を閉じたら、カードをタップする手順へ戻す", () => {
    expect(spStep("simple", [], { timesChosen: true })).toBe(1);
  });

  it("佐藤さんのほかの日に勤務があっても、初日になければカードをタップする手順にする", () => {
    expect(spStep("simple", [shift(SATO_STAFF_ID, "2026-12-02", [segment("17:00", "22:00")])])).toBe(1);
  });

  it("シンプル表示では、佐藤さんの初日に勤務を入れたら、「保存・確定」から確定する手順にする", () => {
    expect(spStep("simple", satoWork)).toBe(4);
    expect(spStep("simple", satoWork, { actionsMenuOpen: true })).toBe(5);
  });

  it("くわしく表示では、佐藤さんの初日に勤務を入れたら、「保存・確定」から自動作成する手順にする", () => {
    expect(spStep("detail", satoWork)).toBe(4);
    expect(spStep("detail", satoWork, { actionsMenuOpen: true })).toBe(5);
    expect(spStep("detail", satoWork, { autoCreateOpen: true })).toBe(6);
  });

  it("くわしく表示で自動作成を終えたら、そのあとの下書きによらず「保存・確定」から確定する手順にする", () => {
    expect(spStep("detail", [], { autoCreated: true })).toBe(7);
    expect(spStep("detail", satoWork, { autoCreated: true, actionsMenuOpen: true })).toBe(8);
  });
});

describe("確定のお知らせに並べる勤務", () => {
  it("日ごとに最初の開始から最後の終了までを出し、勤務がない日は休みにする", () => {
    const shifts = [
      shift(SATO_STAFF_ID, DAY1, [
        segment("19:00", "22:00", HANDS_ON_KITCHEN_ID, "キッチン"),
        segment("17:00", "19:00"),
      ]),
      shift(SATO_STAFF_ID, "2026-12-01", []),
      shift("s2", "2026-12-02", [segment("11:00", "22:00")]),
    ];

    expect(buildConfirmRows(shifts, SATO_STAFF_ID, [DAY1, "2026-12-01", "2026-12-02"])).toEqual([
      { dateLabel: "11/30(月)", timeLabel: "17:00-22:00" },
      { dateLabel: "12/1(火)", timeLabel: null },
      { dateLabel: "12/2(水)", timeLabel: null },
    ]);
  });

  it("休憩の区間は勤務に数えない", () => {
    const shifts = [
      shift(SATO_STAFF_ID, DAY1, [segment("17:00", "22:00"), segment("22:00", "23:00", "break", "休憩")]),
    ];

    expect(buildConfirmRows(shifts, SATO_STAFF_ID, [DAY1])).toEqual([
      { dateLabel: "11/30(月)", timeLabel: "17:00-22:00" },
    ]);
  });
});

describe("手順を終えたときの下書き", () => {
  const scenario = buildHandsOnScenario(DAY1);

  it("シンプル表示では、始まりの下書きに、佐藤さんの初日の勤務と渡辺さんの初日の休憩だけを足す", () => {
    const completed = buildHandsOnCompletedShifts("simple", scenario);

    expect(completed).toHaveLength(scenario.simpleInitialShifts.length);
    const changed = completed.filter((shift, index) => shift !== scenario.simpleInitialShifts[index]);
    expect(changed.map(({ staffId, date, positions, breaks }) => ({ staffId, date, positions, breaks }))).toEqual([
      {
        staffId: BREAK_STAFF_ID,
        date: DAY1,
        positions: [expect.objectContaining({ start: "10:00", end: "17:00" })],
        breaks: [{ start: "12:00", end: "13:00" }],
      },
      {
        staffId: SATO_STAFF_ID,
        date: DAY1,
        positions: [expect.objectContaining({ positionId: HALL.id, start: "17:00", end: "22:00" })],
        breaks: undefined,
      },
    ]);
  });

  it("シンプル表示の下書きでは、案内は確定する手順になる", () => {
    expect(step("simple", buildHandsOnCompletedShifts("simple", scenario))).toBe(4);
  });

  it("くわしく表示では、佐藤さんの初日にホールとキッチンを分けた勤務を入れ、ほかを自動作成した下書きにする", () => {
    const completed = buildHandsOnCompletedShifts("detail", scenario);

    const satoFirstDay = completed.find((shift) => shift.staffId === SATO_STAFF_ID && shift.date === DAY1);
    expect(satoFirstDay?.positions.map(({ positionId, start, end }) => ({ positionId, start, end }))).toEqual([
      { positionId: HALL.id, start: "17:00", end: "18:00" },
      { positionId: HANDS_ON_KITCHEN_ID, start: "18:00", end: "20:00" },
      { positionId: HALL.id, start: "20:00", end: "22:00" },
    ]);

    // 佐藤さんの初日のほかは、希望だけの下書きから自動作成した結果と同じ人に勤務が入る。
    const others = completed.filter((shift) => shift !== satoFirstDay && shift.positions.length > 0);
    expect(others.length).toBeGreaterThan(0);
    expect(others.some((shift) => shift.staffId === SATO_STAFF_ID)).toBe(true);
  });

  it("くわしく表示の下書きでは、案内は確定する手順になる", () => {
    const completed = buildHandsOnCompletedShifts("detail", scenario);
    expect(step("detail", completed, { autoCreated: true, staffingRead: true })).toBe(11);
  });
});
