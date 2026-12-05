import { describe, expect, it } from "vitest";
import type { ShiftData } from "@/src/domains/shift/types";
import {
  getHandsOnChapter,
  type HandsOnFlowEvent,
  type HandsOnFlowState,
  type HandsOnScene,
  initialHandsOnFlowState,
  reduceHandsOnFlow,
} from "./flow";

const at = (scene: HandsOnScene, extra: Partial<HandsOnFlowState> = {}): HandsOnFlowState => ({
  ...initialHandsOnFlowState,
  scene,
  ...extra,
});

const run = (state: HandsOnFlowState, ...events: HandsOnFlowEvent[]) => events.reduce(reduceHandsOnFlow, state);

const confirmedShifts: ShiftData[] = [
  {
    id: "shift-s9-2026-11-30",
    staffId: "s9",
    staffName: "佐藤 大輔",
    date: "2026-11-30",
    requestedTime: null,
    positions: [],
  },
];

describe("体験デモの場面の流れ", () => {
  it("募集を開始すると、送る場面、お知らせ、スタッフの提出、希望が届く場面を、場面の中の操作で1つずつ進み、シフト表へ移る", () => {
    const scenes = [initialHandsOnFlowState];
    for (const event of [
      { type: "start" },
      { type: "advance", from: "sent" },
      { type: "advance", from: "staffMessage" },
      { type: "advance", from: "staffAnswer" },
      { type: "advance", from: "collected" },
    ] as const) {
      scenes.push(reduceHandsOnFlow(scenes[scenes.length - 1], event));
    }
    expect(scenes.map((state) => state.scene)).toEqual([
      "start",
      "sent",
      "staffMessage",
      "staffAnswer",
      "collected",
      "board",
    ]);
  });

  it("同じ場面のボタンを続けて押しても、1つだけ進む", () => {
    expect(run(at("sent"), { type: "advance", from: "sent" }, { type: "advance", from: "sent" })).toEqual(
      at("staffMessage"),
    );
  });

  it("場面が変わったあとに届いた、前の場面の操作は無視する", () => {
    expect(run(at("staffMessage"), { type: "advance", from: "sent" })).toEqual(at("staffMessage"));
  });

  it("シフト表で確定すると、その時の下書きを持って送る場面へ進み、お知らせと閲覧だけのシフト画面を経て完成の画面で止まる", () => {
    const sent = run(at("board"), { type: "confirm", shifts: confirmedShifts });
    expect(sent).toEqual(at("confirmSent", { confirmedShifts }));

    const praise = run(
      sent,
      { type: "advance", from: "confirmSent" },
      { type: "advance", from: "confirmMessage" },
      { type: "advance", from: "confirmView" },
    );
    expect(run(sent, { type: "advance", from: "confirmSent" }, { type: "advance", from: "confirmMessage" })).toEqual(
      at("confirmView", { confirmedShifts }),
    );
    expect(praise).toEqual(at("praise", { confirmedShifts }));
    expect(run(praise, { type: "advance", from: "praise" })).toBe(praise);
  });

  it("シフト表のほかの場面では、確定を受け付けない", () => {
    expect(run(at("collected"), { type: "confirm", shifts: confirmedShifts })).toEqual(at("collected"));
  });

  it("最初からやり直すと、確定した下書きを捨てて始まりへ戻り、作り直しの番号を増やす", () => {
    expect(run(at("praise", { confirmedShifts, runId: 2 }), { type: "reset" })).toEqual({
      scene: "start",
      confirmedShifts: null,
      runId: 3,
    });
  });

  it.each(["start", "board"] as const)("%sは、場面の中の「次へ」では進めず、それぞれの操作を待つ", (scene) => {
    const state = at(scene);
    expect(run(state, { type: "advance", from: scene })).toBe(state);
  });
});

describe("上の段の手順を押したとき", () => {
  it.each(["start", "sent", "staffMessage", "staffAnswer", "collected"] as const)(
    "1章の%sから2を押すと、シフト表へ移る",
    (scene) => {
      expect(run(at(scene, { runId: 2 }), { type: "jump", chapter: 2 })).toEqual(at("board", { runId: 2 }));
    },
  );

  it.each(["confirmSent", "confirmMessage", "confirmView", "praise"] as const)(
    "%sから2を押すと、確定した下書きと作り直しの番号を残したまま、シフト表へ戻る",
    (scene) => {
      expect(run(at(scene, { confirmedShifts, runId: 2 }), { type: "jump", chapter: 2 })).toEqual(
        at("board", { confirmedShifts, runId: 2 }),
      );
    },
  );

  it.each(["start", "sent", "staffMessage", "staffAnswer", "collected"] as const)(
    "1章の%sから3を押すと、確定した下書きを持たずに、確定したシフトを送る場面へ移る",
    (scene) => {
      expect(run(at(scene, { runId: 2 }), { type: "jump", chapter: 3 })).toEqual(at("confirmSent", { runId: 2 }));
    },
  );

  it.each(["confirmMessage", "confirmView", "praise"] as const)(
    "%sから3を押すと、確定した下書きを残したまま、確定したシフトを送る場面からやり直す",
    (scene) => {
      expect(run(at(scene, { confirmedShifts, runId: 2 }), { type: "jump", chapter: 3 })).toEqual(
        at("confirmSent", { confirmedShifts, runId: 2 }),
      );
    },
  );

  it("シフト表で3を押しても変えない。下書きを持って進める確定で移るため", () => {
    const board = at("board");
    expect(run(board, { type: "jump", chapter: 3 })).toBe(board);
  });

  it.each([
    ["board", 2],
    ["confirmSent", 3],
  ] as const)("すでに押した手順の始めの%sにいるときは、%iを押しても変えない", (scene, chapter) => {
    const state = at(scene, { confirmedShifts });
    expect(run(state, { type: "jump", chapter })).toBe(state);
  });
});

describe("上の段の手順", () => {
  it.each([
    ["start", 1],
    ["sent", 1],
    ["staffMessage", 1],
    ["staffAnswer", 1],
    ["collected", 1],
    ["board", 2],
    ["confirmSent", 3],
    ["confirmMessage", 3],
    ["confirmView", 3],
    ["praise", 4],
  ] as const)("%sは%iにする", (scene, chapter) => {
    expect(getHandsOnChapter(scene)).toBe(chapter);
  });
});
