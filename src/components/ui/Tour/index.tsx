import { type ElementType, forwardRef, useImperativeHandle } from "react";
import type { TooltipRenderProps } from "react-joyride";
import { type EventData, type Options, PORTAL_ELEMENT_ID, type Step, useJoyride } from "react-joyride";
import { TourTooltip } from "./TourTooltip";

export type { EventData };
/** 暗くした面と吹き出しを描く入れ物のid。その中で押した操作を見分けるときに使う。 */
export const TOUR_PORTAL_ELEMENT_ID = PORTAL_ELEMENT_ID;
export type TourStep = Step;
export type TourTooltipComponent = ElementType<TooltipRenderProps>;

/** ref で公開する imperative API */
export type TourHandle = {
  /** ツアー全体を終了して overlay / portal を片付ける（公式: controls.skip）*/
  skip: () => void;
};

type Props = {
  run: boolean;
  steps: TourStep[];
  /** 外部からステップ進行を制御したいとき（controlled モード）に指定 */
  stepIndex?: number;
  onEvent?: (data: EventData) => void;
  /** 既定のオプション（skipBeacon 等）を個別に上書きしたいときに使う */
  options?: Partial<Options>;
  /** 画面ごとの終了ボタンやCTAが必要なときに、既定Tooltipだけ差し替える */
  tooltipComponent?: TourTooltipComponent;
  /**
   * 暗くした面を押しても、下の画面に届かないようにする。照らした場所だけを操作できる。
   * 省略すると、spotlightの外から始めるドラッグ&ドロップのため、暗くした面の下も操作できる。
   */
  blocksOverlayClicks?: boolean;
};

const DEFAULT_OPTIONS: Partial<Options> = {
  skipBeacon: true,
  skipScroll: true,
  overlayClickAction: false,
  overlayColor: "rgba(0, 0, 0, 0.45)",
  zIndex: 10000,
  arrowColor: "#ffffff",
  spotlightRadius: 8,
};

/**
 * spotlight 外のエリアで mousedown が overlay SVG に食われると、
 * ドラッグ&ドロップ系 UI の操作開始が成立しない。
 * overlay の視覚は保ったまま pointer-events だけ殺して、ツアー中も
 * 通常どおり触れる状態にする。Path1 の onClickOverlay は
 * `overlayClickAction: false` 前提で no-op のため無力化して問題なし。
 * `blocksOverlayClicks` を渡したときは入れず、react-joyride の既定どおり spotlight の外を押せなくする。
 */
const CLICK_THROUGH_CSS = `
.react-joyride__spotlight path {
  pointer-events: none !important;
}
`;

/**
 * react-joyride v3 の `useJoyride` hook ベース実装。
 *
 * run=false や unmount に任せると `#react-joyride-portal` の DIV が body に
 * 残存する既知の挙動があるため、呼び出し側が ref.skip() で明示的に終了を
 * 宣言できるようにしている（公式推奨の `controls.skip()` を ref で露出）。
 */
export const Tour = forwardRef<TourHandle, Props>(
  ({ run, steps, stepIndex, onEvent, options, tooltipComponent, blocksOverlayClicks = false }, ref) => {
    const { controls, Tour: JoyrideTour } = useJoyride({
      steps,
      run,
      stepIndex,
      continuous: true,
      tooltipComponent: tooltipComponent ?? TourTooltip,
      onEvent,
      options: { ...DEFAULT_OPTIONS, ...options },
    });

    useImperativeHandle(ref, () => ({ skip: controls.skip }), [controls]);

    return (
      <>
        {run && !blocksOverlayClicks && <style>{CLICK_THROUGH_CSS}</style>}
        {JoyrideTour}
      </>
    );
  },
);

Tour.displayName = "Tour";
