import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ComponentProps } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { Dialog } from "@/src/components/ui/Dialog";
import { ConfirmShiftContent } from ".";

// 確定と再通知の確認は、シフト表と同じダイアログ（スマートフォンは全画面）で出す。
const renderInDialog = (title: string, submitLabel: string) =>
  function Render(args: ComponentProps<typeof ConfirmShiftContent>) {
    return (
      <Dialog
        title={title}
        isOpen
        onOpenChange={() => {}}
        onClose={() => {}}
        onSubmit={() => {}}
        submitLabel={submitLabel}
        mobileFullScreen
        maxW={{ md: "560px" }}
        maxH={{ md: "85dvh" }}
        focusContentOnOpen
      >
        <ConfirmShiftContent {...args} />
      </Dialog>
    );
  };

const meta = {
  title: "Shared/ShiftConfirmationContent",
  component: ConfirmShiftContent,
  parameters: {
    layout: "fullscreen",
  },
  render: renderInDialog("シフトを確定しますか？", "確定する"),
} satisfies Meta<typeof ConfirmShiftContent>;

export default meta;
type Story = StoryObj<typeof meta>;

const mobileGlobals = { viewport: { value: "mobile2", isRotated: false } };

const description = "12/25(金)〜12/31(木)のシフトを、スタッフにメールまたはLINEでお知らせします。";

const unsubmittedNames = ["石川 誠", "岡田 修", "鈴木 美咲"];

const requestMismatches = [
  {
    staffId: "tanaka",
    staffName: "田中 花子",
    rows: [
      { date: "2026-12-26", dateLabel: "12/26(土)", requestLabel: "休み", workLabel: "10:00-15:00" },
      { date: "2026-12-28", dateLabel: "12/28(月)", requestLabel: "13:00-22:00", workLabel: "09:00-17:00" },
    ],
  },
  {
    staffId: "ishikawa",
    staffName: "石川 誠",
    rows: [
      { date: "2026-12-25", dateLabel: "12/25(金)", requestLabel: "未提出", workLabel: "10:00-15:00" },
      { date: "2026-12-30", dateLabel: "12/30(水)", requestLabel: "未提出", workLabel: "10:00-15:00" },
    ],
  },
  {
    staffId: "sato",
    staffName: "佐藤 健太",
    rows: [{ date: "2026-12-27", dateLabel: "12/27(日)", requestLabel: "17:00-21:00", workLabel: "17:00-22:00" }],
  },
  {
    staffId: "mori",
    staffName: "森 莉子",
    rows: [{ date: "2026-12-29", dateLabel: "12/29(火)", requestLabel: "休み", workLabel: "18:00-22:00" }],
  },
  {
    staffId: "takahashi",
    staffName: "高橋 陽菜",
    rows: [
      {
        date: "2026-12-31",
        dateLabel: "12/31(木)",
        requestLabel: "09:00-12:00 / 17:00-21:00",
        workLabel: "09:00-15:00 キッチン",
      },
    ],
  },
];

// 同じ日の項目は1行にまとめて出す。12/26と12/31は、項目が2つ以上ある日。
const staffingItems = [
  { key: "1", date: "2026-12-26", dateLabel: "12/26(土)", label: "09:00〜11:00 ホール見習いのみ" },
  { key: "2", date: "2026-12-26", dateLabel: "12/26(土)", label: "11:00〜14:00 ホール2名不足" },
  { key: "3", date: "2026-12-26", dateLabel: "12/26(土)", label: "18:00〜20:00 キッチン1名不足" },
  { key: "4", date: "2026-12-27", dateLabel: "12/27(日)", label: "17:00〜18:00 ホール1名不足" },
  {
    key: "5",
    date: "2026-12-29",
    dateLabel: "12/29(火)",
    label: "高橋 陽菜がキッチン（担当外）",
    staffId: "takahashi",
  },
  { key: "6", date: "2026-12-30", dateLabel: "12/30(水)", label: "18:00〜22:00 キッチン1名不足" },
  { key: "7", date: "2026-12-31", dateLabel: "12/31(木)", label: "09:00〜10:00 ホール見習いのみ" },
  { key: "8", date: "2026-12-31", dateLabel: "12/31(木)", label: "12:00〜13:00 キッチン1名不足" },
  { key: "9", date: "2026-12-31", dateLabel: "12/31(木)", label: "森 莉子がホール・レジ（担当外）", staffId: "mori" },
];

const changes = [
  {
    staffId: "tanaka",
    staffName: "田中 花子",
    rows: [
      { date: "2026-12-26", dateLabel: "12/26(土)", beforeLabel: "10:00-15:00", afterLabel: "休み" },
      { date: "2026-12-28", dateLabel: "12/28(月)", beforeLabel: "休み", afterLabel: "17:00-22:00" },
    ],
  },
  {
    staffId: "sato",
    staffName: "佐藤 健太",
    rows: [{ date: "2026-12-27", dateLabel: "12/27(日)", beforeLabel: "17:00-22:00", afterLabel: "18:00-22:00" }],
  },
  {
    staffId: "mori",
    staffName: "森 莉子",
    rows: [{ date: "2026-12-29", dateLabel: "12/29(火)", beforeLabel: "休み", afterLabel: "18:00-22:00" }],
  },
  {
    staffId: "suzuki",
    staffName: "鈴木 一郎",
    rows: [{ date: "2026-12-30", dateLabel: "12/30(水)", beforeLabel: "09:00-13:00", afterLabel: "09:00-15:00" }],
  },
  {
    staffId: "kobayashi",
    staffName: "小林 悠斗",
    rows: [{ date: "2026-12-31", dateLabel: "12/31(木)", beforeLabel: "17:00-22:00", afterLabel: "休み" }],
  },
  {
    staffId: "ishikawa",
    staffName: "石川 誠",
    rows: [{ date: "2026-12-25", dateLabel: "12/25(金)", beforeLabel: "休み", afterLabel: "10:00-15:00" }],
  },
];

const resendRequestMismatches = [
  {
    staffId: "mori",
    staffName: "森 莉子",
    rows: [{ date: "2026-12-29", dateLabel: "12/29(火)", requestLabel: "休み", workLabel: "18:00-22:00" }],
  },
];

/**
 * 初回の確定。未提出の人、希望外の勤務、時間帯別の人数とポジションを、この順に並べる。
 * 人の一覧は3名まで、時間帯別の人数とポジションは同じ日を1行にまとめて3日分まで出す。
 */
export const Confirm: Story = {
  args: { description, unsubmittedNames, requestMismatches, staffingItems },
};

export const ConfirmSP: Story = {
  name: "Confirm SP",
  tags: ["vrt-mobile2"],
  args: Confirm.args,
  globals: mobileGlobals,
};

/** 確かめることがない確定。届く期間と届け方の1行だけを出す。 */
export const ConfirmWithoutChecks: Story = {
  args: { description },
};

/** 確定後の再通知。通知が届くスタッフを1行で書き、シフトが変わった人の一覧、変わった日の希望外の勤務を続ける。 */
export const Resend: Story = {
  args: {
    description:
      "勤務日や勤務時間などが変わったスタッフに通知します。\n前回の送信が完了していない人や、前回の記録を確認できない人も対象です。",
    changes,
    requestMismatches: resendRequestMismatches,
  },
  render: renderInDialog("確定してスタッフに通知しますか？", "確定する"),
};

export const ResendSP: Story = {
  name: "Resend SP",
  tags: ["vrt-mobile2"],
  args: Resend.args,
  globals: mobileGlobals,
  render: renderInDialog("確定してスタッフに通知しますか？", "確定する"),
};

/** シフトが変わった人はいないが、前回の通知が届いていない人にもう一度届く再通知。一覧の代わりに理由を書く。 */
export const ResendUndeliveredOnly: Story = {
  args: {
    description: "前回の送信が完了していないスタッフや、前回の記録を確認できないスタッフに、確定シフトを再送します。",
  },
  render: renderInDialog("確定してスタッフに通知しますか？", "確定する"),
};

/** 開いたときは、一覧の行ではなく確認全体へフォーカスを置く。読み上げを先頭から始め、Enterで行を押さないようにする。 */
export const FocusesDialogOnOpen: Story = {
  args: Confirm.args,
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement.ownerDocument.body);
    const dialog = await screen.findByRole("dialog", { name: "シフトを確定しますか？" });

    await waitFor(() => expect(dialog).toHaveFocus());
  },
};

/** 「ほか○名を見る」を押すと、残りの人を同じ確認の中に出し、出した最初の行へフォーカスを移す。 */
export const ExpandHiddenStaff: Story = {
  args: Confirm.args,
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement.ownerDocument.body);
    const list = await screen.findByRole("list", { name: "希望外の勤務" });
    await expect(within(list).getAllByRole("listitem")).toHaveLength(3);

    await userEvent.click(screen.getByRole("button", { name: "ほか2名を見る" }));

    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(5));
    await expect(screen.queryByRole("button", { name: "ほか2名を見る" })).not.toBeInTheDocument();
    await expect(
      screen.getByRole("button", { name: /^森 莉子 12\/29\(火\) 希望は休み、勤務は18:00-22:00/ }),
    ).toHaveFocus();
    // ほかの一覧は閉じたままにする。
    await expect(screen.getByRole("button", { name: "ほか2日分を見る" })).toBeInTheDocument();
  },
};
