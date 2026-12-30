import { Box } from "@chakra-ui/react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ConfirmShiftContent } from "@/src/components/shared/ShiftConfirmationContent";
import { RemindUnsubmittedContent } from "./RemindUnsubmittedContent";

const meta = {
  title: "Features/ShiftBoard/DialogContents",
  component: ConfirmShiftContent,
  parameters: {
    layout: "padded",
  },
  decorators: [
    // ダイアログの本文と同じ左右の余白にし、見出しの帯を枠の端まで伸ばす。
    (Story) => (
      <Box bg="white" borderWidth="1px" borderColor="border.muted" borderRadius="lg" px={6} py={4} maxW="480px">
        <Story />
      </Box>
    ),
  ],
} satisfies Meta<typeof ConfirmShiftContent>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ConfirmShift: Story = {
  args: {
    description: "1/20(月)〜1/26(日)のシフトを、スタッフにメールまたはLINEでお知らせします。",
    unsubmittedNames: ["山田太郎", "佐藤花子"],
  },
};

const CONFIRMATION_CHANGES = [
  {
    staffId: "tanaka",
    staffName: "田中 花子",
    rows: [{ date: "2026-01-23", dateLabel: "1/23(金)", beforeLabel: "10:00-15:00", afterLabel: "休み" }],
  },
  {
    staffId: "sato",
    staffName: "佐藤 健",
    rows: [
      { date: "2026-01-23", dateLabel: "1/23(金)", beforeLabel: "休み", afterLabel: "10:00-15:00" },
      {
        date: "2026-01-24",
        dateLabel: "1/24(土)",
        beforeLabel: "17:00-22:00",
        afterLabel: "18:00-22:00",
      },
    ],
  },
];

/** 確定後の再通知。前回の通知からシフトが変わった人ごとに、日付と変更前と変更後を並べる。 */
export const ResendChanges: Story = {
  args: { changes: CONFIRMATION_CHANGES },
};

/** シフトは変わっていないが、前回の通知が届いていない人だけがいる。一覧の代わりに理由を書く。 */
export const ResendUndeliveredOnly: Story = {
  args: {
    description: "前回の送信が完了していないスタッフや、前回の記録を確認できないスタッフに、確定シフトを再送します。",
  },
};

export const RemindUnsubmittedSingle: Story = {
  render: () => <RemindUnsubmittedContent deadline="5/10(土) 23:59" unsubmittedNames={["田中次郎"]} />,
};

export const RemindUnsubmittedStandard: Story = {
  render: () => (
    <RemindUnsubmittedContent deadline="5/10(土) 23:59" unsubmittedNames={["田中次郎", "小林大輔", "佐藤花子"]} />
  ),
};

export const RemindUnsubmittedMany: Story = {
  render: () => (
    <RemindUnsubmittedContent
      deadline="5/10(土) 23:59"
      unsubmittedNames={[
        "田中次郎",
        "小林大輔",
        "佐藤花子",
        "山田太郎",
        "鈴木一郎",
        "高橋健太",
        "中村真理",
        "渡辺優子",
      ]}
    />
  ),
};
