// シフト表の吹き出しと、右下の「やること」の文言。手順の番号はprogress.tsの判定と同じ並びにする。
import type { TourStep } from "@/src/components/ui/Tour";
import type { HandsOnVariant } from "./progress";
import { BREAK_STAFF_ID, HANDS_ON_KITCHEN_ID, HANDS_ON_POSITIONS, SATO_STAFF_ID } from "./scenario";

/**
 * showsNext：吹き出しに「次へ」を出す。読むだけで、進める操作がない手順に付ける。
 * story：人のアイコンを添えて、話の流れとして見せる。
 * note：本文の下に、小さめの灰色の文字で添える注記。
 */
export type HandsOnTourStepData = { showsNext?: boolean; story?: boolean; note?: string };

/**
 * 吹き出しの重なり順。範囲を選んだときのメニュー（Chakraのdropdown、1000）、自動作成と休憩のダイアログを、
 * 暗くした面と吹き出しの上に出すため、それより下にする。
 */
export const HANDS_ON_TOUR_Z_INDEX = 900;

const rowOf = (staffId: string) => `[data-tour="shift-row-${staffId}"]`;

/** くわしく表示の右上で、ドラッグで入れるポジションを選ぶボタンのうち、ホール。 */
export const HANDS_ON_HALL_CHIP = `[data-tour="range-position-${HANDS_ON_POSITIONS[0].id}"]`;
/** 開いている自動作成の画面の「作成する」。 */
export const HANDS_ON_AUTO_CREATE_SUBMIT = '[role="dialog"][data-state="open"] [data-tour="auto-create-submit"]';
/** 勤務の範囲をドラッグしたときに開くメニューの、キッチンの項目。 */
export const HANDS_ON_KITCHEN_MENU_ITEM = `[data-scope="menu"][data-part="item"][data-value="position:${HANDS_ON_KITCHEN_ID}"]`;
/** 勤務の範囲をドラッグしたときに開くメニューの、休憩の項目。 */
export const HANDS_ON_BREAK_MENU_ITEM = '[data-scope="menu"][data-part="item"][data-value="break"]';
/**
 * 開いたメニューの中の項目を照らすときの重なり順。メニュー（Chakraのdropdown、1000）より上に暗くした面を置き、
 * メニューのほかの項目も暗くする。
 */
const MENU_ITEM_TOUR_Z_INDEX = 1100;
/** 開いたダイアログ（1400）の中のボタンを照らすときの重なり順。ダイアログのほかの所も暗くする。 */
const DIALOG_TOUR_Z_INDEX = 1450;

/** 開いたメニューの中の項目を照らす手順。メニューのほかの項目も暗くし、照らした項目だけを選べるようにする。 */
const menuItemStep = (target: string, content: string): TourStep => ({
  target,
  placement: "left",
  content,
  zIndex: MENU_ITEM_TOUR_Z_INDEX,
  // 照らす範囲をメニューの幅に収め、メニューの外の後ろの行を照らさない。
  spotlightPadding: 0,
});

/** 佐藤さんの行に、人のアイコンを添えて話を出す手順。 */
const storyStep = (content: string): TourStep => ({
  target: rowOf(SATO_STAFF_ID),
  placement: "bottom",
  content,
  data: { showsNext: true, story: true } satisfies HandsOnTourStepData,
});

/** 最初の手順の見出し。PCの吹き出しとスマートフォンの案内でそろえる。 */
const REQUEST_TITLE = "点線が希望シフトです";
/**
 * 最初の手順の本文。シンプル表示のPCは、点線の希望と見分けられるよう、実線と書く。
 * くわしく表示は、勤務のバーをポジションの色で描くため、緑とは書かない。
 */
const REQUEST_CONTENT: Record<HandsOnVariant, string> = {
  simple: "勤務時間は実線で表示します。",
  detail: "実際の勤務時間はポジションの色で表示します。",
};
/** スマートフォンの案内の本文。スマートフォンは、PCの文を直す前のまま残している。 */
const SP_REQUEST_CONTENT: Record<HandsOnVariant, string> = {
  simple: "実際の勤務時間は緑で表示します。",
  detail: REQUEST_CONTENT.detail,
};

const REQUEST_STEP = {
  target: rowOf(SATO_STAFF_ID),
  placement: "bottom",
  title: REQUEST_TITLE,
  data: { showsNext: true } satisfies HandsOnTourStepData,
} as const;

const SET_WORK_TIME_STEP = {
  target: rowOf(SATO_STAFF_ID),
  title: "勤務時間を設定しましょう",
  content: "点線にそって17時〜22時をドラッグしてみましょう。",
} as const;

const CONFIRM_STEP = {
  target: '[data-tour="confirm-button"]',
  placement: "bottom-end",
  title: "確定する",
  content: "スタッフに届くお知らせを見てみましょう。",
} as const;

export const HANDS_ON_TOUR_STEPS: Record<HandsOnVariant, TourStep[]> = {
  simple: [
    { ...REQUEST_STEP, content: REQUEST_CONTENT.simple },
    { ...SET_WORK_TIME_STEP, placement: "bottom" },
    {
      target: rowOf(BREAK_STAFF_ID),
      // 範囲を選ぶと、選んだ範囲の下にメニューが開く。メニューと重ならないよう、行の右端の下に出す。
      placement: "bottom-end",
      title: "休憩時間を設定する",
      content: "渡辺さんの勤務時間のうち、12時から13時までをドラッグしましょう。",
    },
    // 開いたメニューの「休憩」を照らす。メニューと重ならないよう、項目の左に出す。
    menuItemStep(HANDS_ON_BREAK_MENU_ITEM, "「休憩」を選びましょう"),
    CONFIRM_STEP,
  ],
  // くわしく表示もシンプル表示の最初の吹き出しにそろえる。
  // そのあとは、佐藤さんにホールを任せ、途中をキッチンに変える話に沿って進める。
  detail: [
    { ...REQUEST_STEP, content: REQUEST_CONTENT.detail },
    storyStep("17時から22時まで、佐藤さんにホールを担当してもらいます。"),
    { target: HANDS_ON_HALL_CHIP, placement: "bottom-end", content: "右上のホールを押しましょう" },
    { target: rowOf(SATO_STAFF_ID), placement: "bottom", content: "17時〜22時をドラッグしましょう" },
    storyStep("やっぱり18時〜20時はキッチンを担当してもらいましょう。"),
    { target: rowOf(SATO_STAFF_ID), placement: "bottom", content: "18時〜20時をドラッグしましょう" },
    // 範囲のメニューは選んだ範囲の下に開く。メニューと重ならないよう、項目の左に出す。
    menuItemStep(HANDS_ON_KITCHEN_MENU_ITEM, "キッチンを選択しましょう"),
    // 自動作成へ進む前に、ホールとキッチンを分けた佐藤さんの勤務を照らし、色の見方を説明する。
    {
      target: rowOf(SATO_STAFF_ID),
      placement: "bottom",
      title: "佐藤さんの勤務を設定しました",
      content: "青がホール、オレンジがキッチンの時間帯です。",
      data: { showsNext: true } satisfies HandsOnTourStepData,
    },
    {
      target: '[data-tour="auto-create-button"]',
      placement: "bottom-end",
      title: "自動作成も可能です",
      content: "「自動作成」を押すと、希望と必要人数から下書きを作成します。",
    },
    // 開いた自動作成の画面の「作成する」を照らす。画面のほかの所も暗くし、「作成する」だけを押せるようにする。
    {
      target: HANDS_ON_AUTO_CREATE_SUBMIT,
      placement: "bottom-end",
      content: "「作成する」を押しましょう",
      zIndex: DIALOG_TOUR_Z_INDEX,
    },
    // 自動作成のあとに、表の下の人数の帯を照らし、何に合わせて作ったかを説明する。
    {
      target: '[data-tour="staffing-band"]',
      placement: "top",
      content: "事前に設定した時間帯別必要人数に合わせて、シフトを自動作成します。",
      data: { showsNext: true } satisfies HandsOnTourStepData,
    },
    CONFIRM_STEP,
  ],
};

export const HANDS_ON_TODO_LABELS: Record<HandsOnVariant, string[]> = {
  simple: ["希望を確かめる", "勤務時間を設定する", "休憩時間を設定する", "確定する"],
  detail: ["希望を確かめる", "勤務時間を設定する", "ポジションを変える", "自動で作る", "確定する"],
};

/** 吹き出しの手順の番号ごとに、「やること」のどの項目にあたるか。いくつかの吹き出しで1つの項目を進めることがある。 */
export const HANDS_ON_TODO_INDEX: Record<HandsOnVariant, number[]> = {
  simple: [0, 1, 2, 2, 3],
  detail: [0, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 4],
};

/**
 * スマートフォンの案内の1手順。下に浮かせた案内に文を出し、`target`のまわりを暗くして照らす。
 * todo：やることの何番目にあたるか（0から数える）。いくつかの手順で1つの項目を進める。
 * showsNext：案内に「次へ」を出す。読むだけで、進める操作がない手順に付ける。
 */
export type HandsOnSpGuideStep = {
  target: string;
  title: string;
  content?: string;
  todo: number;
  showsNext?: boolean;
};

const OPEN_DIALOG = '[role="dialog"][data-state="open"]';
const OPEN_MENU = '[data-scope="menu"][data-part="content"][data-state="open"]';
/** 勤務を編集する画面の、1つ目の勤務時間の行。 */
export const HANDS_ON_SP_TIME_ROW = `${OPEN_DIALOG} [data-tour="sp-shift-row-0"]`;
/** スマートフォンの「保存・確定」のメニューを開くボタン。 */
export const HANDS_ON_SP_ACTIONS_MENU = '[data-tour="sp-actions-menu"]';
/** 開いている「保存・確定」のメニューの「シフトを確定」。 */
export const HANDS_ON_SP_CONFIRM_ITEM = `${OPEN_MENU} [data-tour="confirm-button"]`;
/** 開いている自動作成の画面の「作成する」。 */
export const HANDS_ON_SP_AUTO_CREATE_SUBMIT = HANDS_ON_AUTO_CREATE_SUBMIT;

const spRequestStep = (variant: HandsOnVariant): HandsOnSpGuideStep => ({
  target: rowOf(SATO_STAFF_ID),
  title: REQUEST_TITLE,
  content: SP_REQUEST_CONTENT[variant],
  todo: 0,
  showsNext: true,
});

const SP_EDIT_STEPS: HandsOnSpGuideStep[] = [
  { target: rowOf(SATO_STAFF_ID), title: "佐藤さんのカードをタップしましょう", todo: 1 },
  { target: HANDS_ON_SP_TIME_ROW, title: "開始時間に17:00、終了時間に22:00を選びましょう。", todo: 1 },
  // 共通のダイアログでは、決める側のボタンを後ろの枠に置く。
  { target: `${OPEN_DIALOG} [data-dialog-action="end"] > button`, title: "「変更する」を押しましょう", todo: 1 },
];

/** 「保存・確定」でメニューを開き、その中の項目を押す2つの手順。 */
const spMenuSteps = (item: string, title: string, todo: number): HandsOnSpGuideStep[] => [
  { target: HANDS_ON_SP_ACTIONS_MENU, title: "「保存・確定」を押しましょう", todo },
  { target: item, title, todo },
];

/** スマートフォンの案内。手順の番号は、progress.tsの`getHandsOnSpStepIndex`と同じ並びにする。 */
export const HANDS_ON_SP_GUIDE_STEPS: Record<HandsOnVariant, HandsOnSpGuideStep[]> = {
  simple: [
    spRequestStep("simple"),
    ...SP_EDIT_STEPS,
    ...spMenuSteps(HANDS_ON_SP_CONFIRM_ITEM, "「シフトを確定」を押しましょう", 2),
  ],
  detail: [
    spRequestStep("detail"),
    ...SP_EDIT_STEPS,
    ...spMenuSteps(
      `${OPEN_MENU} [data-part="item"][data-value="auto-create"]`,
      "「シフトを自動作成」を押しましょう",
      2,
    ),
    { target: HANDS_ON_SP_AUTO_CREATE_SUBMIT, title: "「作成する」を押しましょう", todo: 2 },
    ...spMenuSteps(HANDS_ON_SP_CONFIRM_ITEM, "「シフトを確定」を押しましょう", 3),
  ],
};

/** スマートフォンのやることの数。シンプル：希望を確かめる、勤務時間を設定する、確定する。くわしく：確定の前に自動で作る。 */
export const HANDS_ON_SP_TODO_COUNT: Record<HandsOnVariant, number> = { simple: 3, detail: 4 };
