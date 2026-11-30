import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { HelpShiftManagementScenario } from "./HelpShiftManagementScenario";

const meta = {
  title: "Features/HelpCenter/Scenario",
  component: HelpShiftManagementScenario,
  decorators: [
    (Story) => (
      <>
        <style>{`
          html[data-vrt="true"] header {
            position: static !important;
            inset-inline-start: auto !important;
            inset-inline-end: auto !important;
            top: auto !important;
          }

          html[data-vrt="true"] main {
            padding-top: 0 !important;
          }
        `}</style>
        <Story />
      </>
    ),
  ],
  parameters: {
    layout: "fullscreen",
    vrt: { releaseFixedHeader: true },
    screenshot: {
      // 動画とメール本文は個別の表示契約で検証し、全画面VRTではメディアの描画揺れだけを除外する。
      mask: { selector: 'video, iframe[title="シフト確定メールの表示例"]', color: "#f7fafc" },
    },
  },
} satisfies Meta<typeof HelpShiftManagementScenario>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Desktop: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByRole("heading", { level: 1, name: "シフト募集〜作成の流れを知りたい" })).toBeVisible();
    await expect(canvas.getByText("シフトリの基本的な使い方を紹介します。")).toBeVisible();
    await expect(canvas.getByRole("heading", { level: 2, name: "シフト回収の流れ" })).toBeVisible();
    await expect(canvas.getByRole("navigation", { name: "シフト回収の流れ" })).toBeVisible();
    await expect(canvas.getByRole("link", { name: "1 募集開始" })).toHaveAttribute("href", "#create-recruitment");
    await expect(canvas.getByRole("link", { name: "4 スタッフへ通知" })).toHaveAttribute("href", "#check-notification");
    await expect(canvas.getByRole("link", { name: "デモを試す（別タブで開きます）" })).toHaveAttribute(
      "href",
      "/demo/simple",
    );
    await expect(canvas.getByRole("link", { name: "スタッフの追加方法を見る" })).toHaveAttribute(
      "href",
      "/help/tasks/staff-management#add-staff-methods",
    );
    await expect(canvas.getByRole("heading", { level: 2, name: "募集シフトを作成する" })).toBeVisible();
    await expect(canvas.getByRole("heading", { level: 2, name: "希望シフトを提出する" })).toBeVisible();
    await expect(canvas.getByRole("heading", { level: 2, name: "確定したシフトを通知する" })).toBeVisible();
    await expect(canvas.getAllByText("管理者")).toHaveLength(3);
    await expect(canvas.getAllByText("スタッフ")).toHaveLength(2);
    for (const videoTitle of [
      "スタッフを追加する",
      "募集シフトを作成する",
      "希望シフトを提出する",
      "シフトを調整して確定する",
    ]) {
      await expect(canvas.getByLabelText(`${videoTitle}の動画`)).toHaveAttribute("controls");
      await expect(canvas.getByLabelText(`${videoTitle}の動画`)).toHaveAttribute("preload", "metadata");
      await expect(canvas.getByRole("list", { name: `${videoTitle}の操作手順` })).toBeVisible();
    }
    await expect(canvas.queryByText("動画は準備中")).not.toBeInTheDocument();
    await expect(canvas.getByTitle("シフト確定メールの表示例")).toHaveAttribute("sandbox", "");
    await expect(canvas.queryByText("各ステップを選択すると、ページ内の説明へ移動します。")).not.toBeInTheDocument();
    await expect(canvas.queryByText(/^完了：/)).not.toBeInTheDocument();
    await expect(canvas.queryByText("メールの例")).not.toBeInTheDocument();
    await expect(canvas.queryByText("勤務日と時間はスタッフごとに異なります。")).not.toBeInTheDocument();
  },
};

export const Mobile: Story = {
  tags: ["vrt-mobile2"],
  globals: {
    viewport: { value: "mobile2", isRotated: false },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("navigation", { name: "シフト回収の流れ", hidden: true })).not.toBeVisible();
  },
};
