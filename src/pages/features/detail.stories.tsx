import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { FeatureDetailPage } from "./detail";

const meta = {
  title: "Pages/FeatureDetailPage",
  component: FeatureDetailPage,
  args: {
    slug: "shift-schedule",
  },
  parameters: {
    layout: "fullscreen",
    vrt: { releaseFixedHeader: true },
  },
} satisfies Meta<typeof FeatureDetailPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Desktop: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const breadcrumbs = within(canvas.getByRole("navigation", { name: "パンくず" }));

    await expect(breadcrumbs.getByRole("link", { name: "機能一覧" })).toHaveAttribute("href", "/features");
    for (const link of canvas.getAllByRole("link", { name: /無料ではじめる/ })) {
      await expect(link).toHaveAttribute("href", "/signup");
    }
    await expect(canvas.getByRole("link", { name: "確定シフト共有" })).toHaveAttribute(
      "href",
      "/features/shift-sharing",
    );
    // 希望の回収から確定までの流れに入る機能は、体験デモのシンプル版を開く。
    for (const link of canvas.getAllByRole("link", { name: "デモを試す（別タブで開きます）" })) {
      await expect(link).toHaveAttribute("href", "/demo/simple");
    }
    await expect(canvas.getByRole("heading", { level: 2, name: "よくある質問" })).toBeInTheDocument();
    // 困りごと1つに、良くなること1つを組にして見せる。操作の手順はヘルプへのリンクに任せる。
    const changes = canvas.getAllByRole("article");
    await expect(changes).toHaveLength(3);
    await expect(within(changes[0]).getByText("スマホの希望シフトをExcelに転記")).toBeInTheDocument();
    await expect(
      within(changes[0]).getByRole("heading", { level: 3, name: "希望シフトと実際のシフトを見ながら調整" }),
    ).toBeInTheDocument();
    await expect(canvas.getByRole("heading", { level: 2, name: "ほかにもできること" })).toBeInTheDocument();
    await expect(canvas.queryByRole("heading", { name: "使い方" })).not.toBeInTheDocument();
    await expect(canvas.getByRole("link", { name: "シフトをPDF・Excel・CSVでダウンロードしたい" })).toHaveAttribute(
      "href",
      "/help/scenarios/shift-export",
    );
  },
};

/**
 * デモがある機能だけ、最初の画面と「ほかにもできること」の後に、デモを別タブで開くボタンを出す。
 * 自動作成は、ポジションと自動作成を試せる体験デモのくわしく版を開く。
 * よくある質問のない機能では、その節を出さない。
 */
export const WithDemo: Story = {
  args: {
    slug: "shift-auto-creation",
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const demoLinks = canvas.getAllByRole("link", { name: "デモを試す（別タブで開きます）" });

    await expect(demoLinks).toHaveLength(2);
    for (const link of demoLinks) {
      await expect(link).toHaveAttribute("href", "/demo/detail");
      await expect(link).toHaveAttribute("target", "_blank");
    }
    await expect(canvas.queryByRole("heading", { name: "よくある質問" })).not.toBeInTheDocument();
  },
};

/** デモで見せていない機能には、デモのボタンを出さない。 */
export const WithoutDemo: Story = {
  args: {
    slug: "submission-reminder",
  },
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("link", { name: /デモを試す/ })).not.toBeInTheDocument();
  },
};

export const WithDemoMobile: Story = {
  args: {
    slug: "shift-auto-creation",
  },
  tags: ["vrt-mobile2"],
  globals: {
    viewport: { value: "mobile2", isRotated: false },
  },
};

export const Mobile: Story = {
  args: {
    slug: "shift-request-collection",
  },
  tags: ["vrt-mobile2"],
  globals: {
    viewport: { value: "mobile2", isRotated: false },
  },
};

export const NotFound: Story = {
  args: {
    slug: "unknown-feature",
  },
};
