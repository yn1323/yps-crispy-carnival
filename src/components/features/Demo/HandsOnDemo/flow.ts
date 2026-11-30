// 体験デモの場面の流れ。どの場面も時間では進めず、利用者の操作を待って次へ進む。
import type { ShiftData } from "@/src/domains/shift/types";

export type HandsOnScene =
  | "start"
  | "sent"
  | "staffMessage"
  | "staffAnswer"
  | "collected"
  | "board"
  | "confirmSent"
  | "confirmMessage"
  | "confirmView"
  | "praise";

export type HandsOnFlowState = {
  scene: HandsOnScene;
  /** 確定したときの下書き。届いたお知らせに並べる。 */
  confirmedShifts: ShiftData[] | null;
  /** 最初からやり直すたびに増やし、シフト表を作り直す。 */
  runId: number;
};

export type HandsOnFlowEvent =
  | { type: "start" }
  /**
   * 場面の中で、次へ進む操作をした。送る場面とお知らせのボタン、スタッフの提出、閲覧だけのシフト画面の「終了する」である。
   * `from`の場面のままのときだけ進め、続けて押しても1つだけ進める。
   */
  | { type: "advance"; from: HandsOnScene }
  | { type: "confirm"; shifts: ShiftData[] }
  /** 上の段の手順で、2か3を押した。1は「最初からやり直す」と同じく`reset`で戻す。 */
  | { type: "jump"; chapter: 2 | 3 }
  | { type: "reset" };

const NEXT_SCENE: Partial<Record<HandsOnScene, HandsOnScene>> = {
  sent: "staffMessage",
  staffMessage: "staffAnswer",
  staffAnswer: "collected",
  collected: "board",
  confirmSent: "confirmMessage",
  confirmMessage: "confirmView",
  confirmView: "praise",
};

export const initialHandsOnFlowState: HandsOnFlowState = { scene: "start", confirmedShifts: null, runId: 0 };

export const reduceHandsOnFlow = (state: HandsOnFlowState, event: HandsOnFlowEvent): HandsOnFlowState => {
  switch (event.type) {
    case "start":
      return state.scene === "start" ? { ...state, scene: "sent" } : state;
    case "advance": {
      if (state.scene !== event.from) return state;
      const next = NEXT_SCENE[state.scene];
      return next ? { ...state, scene: next } : state;
    }
    case "confirm":
      return state.scene === "board" ? { ...state, scene: "confirmSent", confirmedShifts: event.shifts } : state;
    case "jump": {
      // 押した手順の始めの場面へ移る。作り直しの番号は変えず、作ったシフト表を残す。
      const scene: HandsOnScene = event.chapter === 2 ? "board" : "confirmSent";
      if (state.scene === scene) return state;
      // シフト表からは、確定と同じくその時の下書きを持って進めるため、`confirm`で移る。
      if (event.chapter === 3 && state.scene === "board") return state;
      return { ...state, scene };
    }
    case "reset":
      return { ...initialHandsOnFlowState, runId: state.runId + 1 };
  }
};

/** 上の段の手順で、いま進めている番号。完成の画面では、すべてを終えた4を返す。 */
export const getHandsOnChapter = (scene: HandsOnScene): 1 | 2 | 3 | 4 => {
  switch (scene) {
    case "start":
    case "sent":
    case "staffMessage":
    case "staffAnswer":
    case "collected":
      return 1;
    case "board":
      return 2;
    case "confirmSent":
    case "confirmMessage":
    case "confirmView":
      return 3;
    case "praise":
      return 4;
  }
};
