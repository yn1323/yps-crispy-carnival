import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";
import { HandsOnDemo } from ".";

const meta = {
  title: "Features/Demo/HandsOnDemo",
  component: HandsOnDemo,
  args: {
    variant: "simple",
    // 撮るたびに日付が変わらないよう、募集の初日を固定する。
    periodStart: "2026-12-01",
  },
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof HandsOnDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 始まりの画面。まっさらな画面の中央に、募集を開始するボタンだけを置く。 */
export const Start: Story = {};

export const StartMobile: Story = {
  tags: ["vrt-mobile2"],
  globals: {
    viewport: { value: "mobile2", isRotated: false },
  },
};

/** 募集を開始すると、提出依頼を送る場面に進み、上の段の手順は1のままにする。 */
export const StartsRecruitment: Story = {
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "12/1〜12/14の募集を開始" }));

    await expect(await canvas.findByRole("status")).toHaveTextContent("提出依頼を自動で送ります");
    await expect(canvas.getByRole("button", { current: "step" })).toHaveAccessibleName("希望シフトを集める");
  },
};

/**
 * 上の段の手順を押すと、その手順の始めへ移る。
 * シフト表から「確定シフトを送る」へ移ると、「確定」を押したときと同じく、その時の下書きを送る。
 */
export const JumpsBetweenChapters: Story = {
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "シフトを作る" }));

    await expect(await screen.findByRole("region", { name: "やること" })).toBeInTheDocument();
    await expect(canvas.getByRole("button", { current: "step" })).toHaveAccessibleName("シフトを作る");
    // 届いた希望を並べ終えて操作できるようになると、知らせを出す。
    await waitFor(
      () => expect(screen.getAllByRole("status").map((status) => status.textContent)).toContain("ここから操作できます"),
      { timeout: 5000 },
    );

    await userEvent.click(canvas.getByRole("button", { name: "確定シフトを送る" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("確定したシフトを自動で送ります");
    await expect(canvas.getByRole("button", { current: "step" })).toHaveAccessibleName("確定シフトを送る");

    // 送る場面は決まった時間で、届いたお知らせへ進む。
    const caption = await canvas.findByText("スタッフに届いたお知らせ", undefined, { timeout: 6000 });
    // シフト表で何もしていないため、佐藤さんの勤務は、始まりの下書きにある3日目と5日目だけが届く。
    await expect(within(caption.parentElement as HTMLElement).getAllByText("17:00-22:00")).toHaveLength(2);
  },
};

/**
 * 確定したあとの場面からシフト表へ戻ると、案内を終えたものとして、吹き出しと暗くした面を出さない。
 * 「まだシフトを操作してみる」と同じく、どこでも自由に操作できるようにするため。
 */
export const ReturnsToBoardWithoutGuide: Story = {
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "シフトを作る" }));
    // 初めて開いたシフト表では、吹き出しで案内する。
    await expect(await screen.findByText("点線が希望シフトです", undefined, { timeout: 5000 })).toBeInTheDocument();

    await userEvent.click(canvas.getByRole("button", { name: "確定シフトを送る" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("確定したシフトを自動で送ります");
    await userEvent.click(canvas.getByRole("button", { name: "シフトを作る" }));

    await waitFor(() =>
      expect(screen.getAllByRole("status").map((status) => status.textContent)).toContain("ここから操作できます"),
    );
    // 吹き出し（react-joyrideのalertdialog）を出さない。
    await expect(screen.findByRole("alertdialog", undefined, { timeout: 1500 })).rejects.toThrow();
  },
};

/**
 * 12/1の行をシナリオのスタッフの順（「固定」）に並べたもの。休み希望の鈴木さん、加藤さん、山田さんは、表の下にたたむ。
 * 「勤務時間順」なら、勤務の早い順に並び替わる。
 */
const DAY1_STAFF_ORDER = ["渡辺 優子", "高橋 翔太", "中村 真理", "伊藤 健一", "田中 次郎", "佐藤 大輔", "小林 あかり"];

/** シフト表に並んだスタッフの名前を、上から順に返す。 */
const readStaffOrder = (canvasElement: HTMLElement): string[] =>
  within(canvasElement)
    .getAllByText((content) => DAY1_STAFF_ORDER.includes(content))
    .map((element) => element.textContent ?? "");

/**
 * シフト表の行は勤務と希望の時刻によらず、シナリオのスタッフの順（「固定」）で並ぶ。
 * 案内と、届いた希望を行ごとに並べる動きを、この順で作ってあるため。
 */
export const ListsStaffInScenarioOrder: Story = {
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "シフトを作る" }));

    // 届いた希望を並べ終えて操作できるようになってから、並びを確かめる。
    await waitFor(
      () => expect(screen.getAllByRole("status").map((status) => status.textContent)).toContain("ここから操作できます"),
      { timeout: 5000 },
    );
    await expect(readStaffOrder(canvasElement)).toEqual(DAY1_STAFF_ORDER);
  },
};

const mobileGlobals = { viewport: { value: "mobile2", isRotated: false } };

/** 暗くした面が、その位置の一番上にあるか。押しても後ろの操作へ届かない。 */
const expectDimmedAt = async (element: HTMLElement) => {
  await waitFor(() => {
    const rect = element.getBoundingClientRect();
    const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    expect(top?.closest("[data-hands-on-sp-guide]")).not.toBeNull();
  });
};

/**
 * スマートフォンでは、下に浮かせた案内で手順を1つずつ出し、押す場所のまわりを暗くする。
 * 暗くした所は押しても反応しない。勤務を編集する画面と「保存・確定」のメニューを開いている間も、同じ案内で進める。
 */
export const PhoneGuide: Story = {
  globals: mobileGlobals,
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "シフトを作る" }));

    const guide = await screen.findByRole("region", { name: "やること" }, { timeout: 5000 });
    await expect(guide).toHaveTextContent("点線が希望シフトです");
    await expectDimmedAt(canvas.getByRole("button", { name: "表示設定" }));

    await userEvent.click(within(guide).getByRole("button", { name: "次へ" }));
    await expect(guide).toHaveTextContent("佐藤さんのカードをタップしましょう");
    await userEvent.click(canvas.getByRole("button", { name: "佐藤 大輔の勤務を追加" }));

    const sheet = within(await screen.findByRole("dialog", { name: /^佐藤 大輔のシフト/ }));
    await expect(guide).toHaveTextContent("開始と終了で、17:00〜22:00を選びましょう");
    await expectDimmedAt(sheet.getByRole("button", { name: "キャンセル" }));
    await userEvent.click(sheet.getByRole("combobox", { name: "開始時間" }));
    await userEvent.click(await sheet.findByRole("option", { name: "17:00" }));
    await userEvent.click(sheet.getByRole("combobox", { name: "終了時間" }));
    await userEvent.click(await sheet.findByRole("option", { name: "22:00" }));
    await waitFor(() => expect(guide).toHaveTextContent("「変更する」を押しましょう"));
    await userEvent.click(sheet.getByRole("button", { name: "変更する" }));

    await waitFor(() => expect(guide).toHaveTextContent("「保存・確定」を押しましょう"));
    await expect(within(guide).getByRole("status")).toHaveTextContent("佐藤さんのシフトを設定しました！");
    await userEvent.click(canvas.getByRole("button", { name: "保存・確定" }));
    await waitFor(() => expect(guide).toHaveTextContent("「シフトを確定」を押しましょう"));
    await expectDimmedAt(await screen.findByRole("menuitem", { name: /下書きを保存/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: /シフトを確定/ }));

    await expect(await canvas.findByRole("status")).toHaveTextContent("確定したシフトを自動で送ります");
    await expect(screen.queryByRole("region", { name: "やること" })).not.toBeInTheDocument();
  },
};
