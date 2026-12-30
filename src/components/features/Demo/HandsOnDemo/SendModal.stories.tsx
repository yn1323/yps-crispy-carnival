import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";
import { HANDS_ON_KEYFRAMES } from "./motion";
import { SendModal } from "./SendModal";

const meta = {
  title: "Features/Demo/HandsOnDemo/SendModal",
  component: SendModal,
  args: {
    scene: "sent",
    shopName: "居酒屋シフトリ",
    staffName: "佐藤 大輔",
    periodLabel: "12/1(火)〜12/7(月)",
    deadlineLabel: "11/30(月) 23:59",
    periodStart: "2026-12-01",
    confirmRows: [],
    showsPositionNote: false,
    onNext: () => {},
  },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div style={{ position: "relative", height: "100dvh" }}>
        <style>{HANDS_ON_KEYFRAMES}</style>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SendModal>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * 募集を開始したとき。シフトリからスタッフへ、メールのアイコンが飛ぶ。
 * 飛び終えると、見出しの場所が「提出依頼のLINEを見てみる」に替わる。
 */
export const Sent: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole("button", { name: "提出依頼のLINEを見てみる" }, { timeout: 5000 }),
    ).toBeEnabled();
    await expect(canvas.queryByText("提出依頼を自動で送ります")).not.toBeInTheDocument();
  },
};

/** 照らす案内を「次へ」で進める。吹き出しは、位置を決めてから現れる。 */
const walkTour = async (texts: string[]) => {
  for (const text of texts) {
    await waitFor(() => expect(screen.getByText(text)).toBeVisible(), { timeout: 3000 });
    await userEvent.click(screen.getByRole("button", { name: "次へ" }));
  }
};

/**
 * スタッフに届いたお知らせ。スタッフの名前、提出期限、「希望シフトを提出する」の順に照らし、「次へ」で1つずつ説明する。
 */
export const StaffMessage: Story = {
  args: { scene: "staffMessage" },
  play: async () => {
    await walkTour([
      "スタッフごとに専用のお知らせが届きます",
      "お知らせには提出期限が入ります",
      "リンクから提出画面へ進みます",
    ]);
    // 最後の「次へ」で、照らす案内を片付ける。
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  },
};

/** 希望が届いたとき。スタッフからシフトリへ、カレンダーのアイコンが飛ぶ。 */
export const Collected: Story = {
  args: { scene: "collected" },
};

/** 確定したとき。シフトリからスタッフへ、メールのアイコンが飛ぶ。 */
export const ConfirmSent: Story = {
  args: { scene: "confirmSent" },
};

const CONFIRM_ROWS = [
  { dateLabel: "12/1(火)", timeLabel: "17:00-22:00" },
  { dateLabel: "12/2(水)", timeLabel: null },
  { dateLabel: "12/3(木)", timeLabel: "17:00-22:00" },
  { dateLabel: "12/4(金)", timeLabel: null },
  { dateLabel: "12/5(土)", timeLabel: "17:00-22:00" },
  { dateLabel: "12/6(日)", timeLabel: null },
  { dateLabel: "12/7(月)", timeLabel: null },
];

/**
 * 確定のお知らせ。シフト表で入れた勤務を日ごとに並べ、勤務がない日は休みにする。
 * スタッフの名前、その人の勤務、「全員のシフトを確認する」の順に照らして説明する。
 * 最後は「次へ」を出さず、照らした「全員のシフトを確認する」を押してもらう。
 */
export const ConfirmMessage: Story = {
  args: { scene: "confirmMessage", confirmRows: CONFIRM_ROWS },
  play: async ({ canvasElement }) => {
    await walkTour(["スタッフごとにシフトが届きます", "自分の勤務日と勤務時間が表示されます。"]);
    await waitFor(() => expect(screen.getByText("このボタンから全員の確定シフトを確認できます。")).toBeVisible(), {
      timeout: 3000,
    });
    await expect(screen.queryByRole("button", { name: "次へ" })).not.toBeInTheDocument();
    await expect(within(canvasElement).getByRole("button", { name: "全員のシフトを確認する" })).toBeEnabled();
  },
};

/** くわしく表示の確定のお知らせ。勤務の説明に、ポジションは「全員のシフトを確認する」から見られることを添える。 */
export const ConfirmMessageWithPositionNote: Story = {
  args: { scene: "confirmMessage", confirmRows: CONFIRM_ROWS, showsPositionNote: true },
  play: async () => {
    await walkTour(["スタッフごとにシフトが届きます"]);
    await waitFor(
      () => expect(screen.getByText("ポジションは「全員のシフトを確認する」から見られます。")).toBeVisible(),
      {
        timeout: 3000,
      },
    );
  },
};

export const ConfirmMessageMobile: Story = {
  args: ConfirmMessage.args,
  tags: ["vrt-mobile2"],
  globals: {
    viewport: { value: "mobile2", isRotated: false },
  },
};
