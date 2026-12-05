import { Box, Flex, HStack } from "@chakra-ui/react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { type ComponentProps, useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import type { Id } from "@/convex/_generated/dataModel";
import {
  AUTHENTICATED_APP_CONTENT_HEIGHT,
  AuthenticatedAppShell,
} from "@/src/components/templates/AuthenticatedAppShell";
import { Button } from "@/src/components/ui/Button";
import { Toaster, toaster } from "@/src/components/ui/toaster";
import { ManagerShopScopeProvider } from "@/src/providers/ManagerShopScopeProvider";
import type { ShiftBoardData, ShiftBoardStaffingData } from "../types";
import { ShiftBoardPage } from "./index";

const mockData: ShiftBoardData = {
  shopId: "shop-1" as Id<"shops">,
  canWriteBusinessData: true,
  businessWriteBlockReason: null,
  recruitment: {
    _id: "recruitment-1" as Id<"recruitments">,
    periodStart: "2026-01-20",
    periodEnd: "2026-01-26",
    deadline: "2026-01-17",
    shopClosedDates: [],
    status: "open",
    confirmedAt: null,
    reminderScheduledAt: Date.UTC(2099, 0, 16, 8),
    lastReminderSentAt: null,
    draftSavedAt: null,
    draftAutoCreated: false,
  },
  submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
  staffs: [
    { _id: "s1" as Id<"staffs">, name: "鈴木太郎", isSubmitted: true, wasSubmittedAtDraft: false },
    { _id: "s2" as Id<"staffs">, name: "佐藤花子", isSubmitted: true, wasSubmittedAtDraft: false },
    { _id: "s3" as Id<"staffs">, name: "田中次郎", isSubmitted: false, wasSubmittedAtDraft: false },
    { _id: "s4" as Id<"staffs">, name: "山田美咲", isSubmitted: true, wasSubmittedAtDraft: false },
    { _id: "s5" as Id<"staffs">, name: "高橋翔太", isSubmitted: true, wasSubmittedAtDraft: false },
    { _id: "s6" as Id<"staffs">, name: "渡辺優子", isSubmitted: true, wasSubmittedAtDraft: false },
    { _id: "s7" as Id<"staffs">, name: "伊藤健一", isSubmitted: true, wasSubmittedAtDraft: false },
    { _id: "s8" as Id<"staffs">, name: "中村真理", isSubmitted: true, wasSubmittedAtDraft: false },
    { _id: "s9" as Id<"staffs">, name: "小林大輔", isSubmitted: false, wasSubmittedAtDraft: false },
    { _id: "s10" as Id<"staffs">, name: "加藤美穂", isSubmitted: true, wasSubmittedAtDraft: false },
  ],
  requestedSlots: [
    { staffId: "s1" as Id<"staffs">, date: "2026-01-20", startTime: "09:00", endTime: "14:00" },
    { staffId: "s1" as Id<"staffs">, date: "2026-01-20", startTime: "15:00", endTime: "21:00" },
    { staffId: "s1" as Id<"staffs">, date: "2026-01-21", startTime: "10:00", endTime: "18:00" },
    { staffId: "s1" as Id<"staffs">, date: "2026-01-22", startTime: "10:00", endTime: "18:00" },
    { staffId: "s1" as Id<"staffs">, date: "2026-01-23", startTime: "10:00", endTime: "14:00" },
    { staffId: "s1" as Id<"staffs">, date: "2026-01-24", startTime: "10:00", endTime: "18:00" },
    { staffId: "s2" as Id<"staffs">, date: "2026-01-21", startTime: "11:00", endTime: "19:00" },
    { staffId: "s2" as Id<"staffs">, date: "2026-01-22", startTime: "11:00", endTime: "19:00" },
    { staffId: "s2" as Id<"staffs">, date: "2026-01-24", startTime: "11:00", endTime: "19:00" },
    { staffId: "s2" as Id<"staffs">, date: "2026-01-26", startTime: "11:00", endTime: "19:00" },
    { staffId: "s4" as Id<"staffs">, date: "2026-01-20", startTime: "14:00", endTime: "21:00" },
    { staffId: "s4" as Id<"staffs">, date: "2026-01-22", startTime: "14:00", endTime: "21:00" },
    { staffId: "s4" as Id<"staffs">, date: "2026-01-23", startTime: "14:00", endTime: "21:00" },
    { staffId: "s4" as Id<"staffs">, date: "2026-01-24", startTime: "14:00", endTime: "21:00" },
    { staffId: "s4" as Id<"staffs">, date: "2026-01-26", startTime: "14:00", endTime: "21:00" },
    { staffId: "s5" as Id<"staffs">, date: "2026-01-20", startTime: "10:00", endTime: "15:00" },
    { staffId: "s5" as Id<"staffs">, date: "2026-01-21", startTime: "10:00", endTime: "15:00" },
    { staffId: "s5" as Id<"staffs">, date: "2026-01-23", startTime: "10:00", endTime: "15:00" },
    { staffId: "s5" as Id<"staffs">, date: "2026-01-24", startTime: "10:00", endTime: "15:00" },
    { staffId: "s6" as Id<"staffs">, date: "2026-01-20", startTime: "09:00", endTime: "17:00" },
    { staffId: "s6" as Id<"staffs">, date: "2026-01-22", startTime: "09:00", endTime: "17:00" },
    { staffId: "s6" as Id<"staffs">, date: "2026-01-24", startTime: "09:00", endTime: "17:00" },
    { staffId: "s7" as Id<"staffs">, date: "2026-01-21", startTime: "12:00", endTime: "20:00" },
    { staffId: "s7" as Id<"staffs">, date: "2026-01-23", startTime: "12:00", endTime: "20:00" },
    { staffId: "s7" as Id<"staffs">, date: "2026-01-25", startTime: "12:00", endTime: "20:00" },
    { staffId: "s8" as Id<"staffs">, date: "2026-01-20", startTime: "10:00", endTime: "16:00" },
    { staffId: "s8" as Id<"staffs">, date: "2026-01-21", startTime: "10:00", endTime: "16:00" },
    { staffId: "s8" as Id<"staffs">, date: "2026-01-22", startTime: "10:00", endTime: "16:00" },
    { staffId: "s8" as Id<"staffs">, date: "2026-01-23", startTime: "10:00", endTime: "16:00" },
    { staffId: "s8" as Id<"staffs">, date: "2026-01-24", startTime: "10:00", endTime: "16:00" },
    { staffId: "s10" as Id<"staffs">, date: "2026-01-20", startTime: "11:00", endTime: "18:00" },
    { staffId: "s10" as Id<"staffs">, date: "2026-01-22", startTime: "11:00", endTime: "18:00" },
    { staffId: "s10" as Id<"staffs">, date: "2026-01-24", startTime: "11:00", endTime: "18:00" },
    { staffId: "s10" as Id<"staffs">, date: "2026-01-26", startTime: "11:00", endTime: "18:00" },
  ],
  requestedDates: [],
  shiftAssignments: [],
  positions: [{ _id: "position-1" as Id<"positions">, name: "シフト", color: "#60a5fa", isDefault: true }],
  timeRange: { start: 9, end: 22, unit: 30 },
};

const mockDataWithInitialWarnings: ShiftBoardData = {
  ...mockData,
  recruitment: {
    ...mockData.recruitment,
    draftSavedAt: Date.UTC(2026, 0, 18, 2),
  },
  shiftAssignments: [
    {
      staffId: "s1" as Id<"staffs">,
      date: "2026-01-20",
      startTime: "09:00",
      endTime: "22:00",
      positionId: "position-1" as Id<"positions">,
    },
    {
      staffId: "s3" as Id<"staffs">,
      date: "2026-01-20",
      startTime: "09:00",
      endTime: "13:00",
      positionId: "position-1" as Id<"positions">,
    },
  ],
};

const meta = {
  title: "Features/ShiftBoard/ShiftBoardPage",
  component: ShiftBoardPage,
  decorators: [
    (Story) => (
      <>
        <Story />
        <Toaster />
      </>
    ),
  ],
  parameters: {
    layout: "fullscreen",
  },
  args: {
    data: mockData,
    recruitmentId: "recruitment-1" as Id<"recruitments">,
  },
} satisfies Meta<typeof ShiftBoardPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PC: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const demoLink = await canvas.findByRole("link", { name: "勤務時間の入力方法（別タブで開きます）" });

    await expect(demoLink).toHaveAttribute("href", "/demo/shiftboard");
    await expect(demoLink).toHaveAttribute("target", "_blank");
    await expect(demoLink).toHaveAttribute("rel", "noopener noreferrer");
  },
};

export const PCDateOnly: Story = {
  name: "PC Date Only",
  args: {
    data: {
      ...mockData,
      submissionPattern: { kind: "dateOnly" },
      requestedSlots: [],
    },
  },
  parameters: {
    screenshot: { skip: true },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      canvas.queryByRole("link", { name: "勤務時間の入力方法（別タブで開きます）" }),
    ).not.toBeInTheDocument();
  },
};

export const PCShiftType: Story = {
  name: "PC Shift Type",
  args: {
    data: {
      ...mockData,
      submissionPattern: {
        kind: "shiftType",
        options: [{ id: "early", name: "早番", startTime: "09:00", endTime: "17:00", sortOrder: 0 }],
      },
      requestedSlots: [],
    },
  },
  parameters: {
    screenshot: { skip: true },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      canvas.queryByRole("link", { name: "勤務時間の入力方法（別タブで開きます）" }),
    ).not.toBeInTheDocument();
  },
};

export const PCWithInitialWarnings: Story = {
  name: "PC With Initial Warnings",
  args: {
    data: mockDataWithInitialWarnings,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByLabelText("確認事項2件")).toBeInTheDocument();
    await expect((await canvas.findAllByLabelText("確認事項1件")).length).toBeGreaterThanOrEqual(2);
  },
};

// 見習いの鈴木さんが10:00〜18:00、一人前の佐藤さんが11:00〜14:00に入る。佐藤さんがいない時間は見習いだけになる。
// 過去の募集は確定できないため、先の日付にする。2099-01-21は水曜日。
const newcomerOnlyData: ShiftBoardData = {
  ...mockData,
  recruitment: {
    ...mockData.recruitment,
    periodStart: "2099-01-20",
    periodEnd: "2099-01-26",
    deadline: "2099-01-17",
  },
  staffs: mockData.staffs.slice(0, 2),
  requestedSlots: [
    { staffId: "s1" as Id<"staffs">, date: "2099-01-21", startTime: "10:00", endTime: "18:00" },
    { staffId: "s2" as Id<"staffs">, date: "2099-01-21", startTime: "11:00", endTime: "14:00" },
  ],
  shiftAssignments: [
    {
      staffId: "s1" as Id<"staffs">,
      date: "2099-01-21",
      startTime: "10:00",
      endTime: "18:00",
      positionId: "position-1" as Id<"positions">,
    },
    {
      staffId: "s2" as Id<"staffs">,
      date: "2099-01-21",
      startTime: "11:00",
      endTime: "14:00",
      positionId: "position-1" as Id<"positions">,
    },
  ],
};
const newcomerOnlyStaffing: ShiftBoardStaffingData = {
  breakRule: null,
  staffProfiles: [
    {
      staffId: "s1" as Id<"staffs">,
      positionSkills: [{ positionId: "position-1" as Id<"positions">, level: "newcomer" }],
    },
  ],
  isAiDraftConfigured: false,
  aiDraftRemainingCount: 3,
  isLocked: false,
  templates: [],
  days: [],
};

/** 確定の前の確認に、見習いだけの時間帯が、日と時間帯の単位で出る。同じ日の時間帯は1行にまとめる。確定は止めない。 */
export const PCNewcomerOnlyConfirm: Story = {
  name: "PC Newcomer Only Confirm",
  args: {
    data: newcomerOnlyData,
    staffing: newcomerOnlyStaffing,
  },
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const screen = within(canvasElement.ownerDocument.body);

    await userEvent.click(await canvas.findByRole("button", { name: "確定" }));

    const dialog = within(await screen.findByRole("dialog", { name: "シフトを確定しますか？" }));
    const list = await dialog.findByRole("list", { name: "時間帯人数とポジション" });
    // ポジションが1つの店舗では、ポジション名を省く。同じ日の時間帯は、押すと同じ日を開くため1つの行にまとめる。
    await expect(
      within(list)
        .getAllByRole("button")
        .map((item) => item.getAttribute("aria-label")),
    ).toEqual(["1/21(水) 10:00〜11:00 見習いだけ、14:00〜18:00 見習いだけ。この日へ移動"]);
    await expect(dialog.getByRole("button", { name: "確定する" })).toBeEnabled();
  },
};

export const ConfirmedWithInitialWarningsHidden: Story = {
  name: "Confirmed With Initial Warnings Hidden",
  args: {
    data: {
      ...mockDataWithInitialWarnings,
      recruitment: {
        ...mockDataWithInitialWarnings.recruitment,
        status: "confirmed",
        confirmedAt: new Date("2026-03-28T23:15:00").getTime(),
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect((await canvas.findAllByText(/確定済み/)).length).toBeGreaterThan(0);
    await expect(canvas.queryByLabelText(/確認事項/)).not.toBeInTheDocument();
  },
};

export const SP: Story = {
  tags: ["vrt-mobile2"],
  globals: {
    viewport: { value: "mobile2", isRotated: false },
  },
};

const APP_ORGANIZATION_ID = "organization-1";

const renderAppShiftBoard = (args: ComponentProps<typeof ShiftBoardPage>) => (
  <AuthenticatedAppShell activeKey="shifts" activeOrganizationId={APP_ORGANIZATION_ID}>
    <Flex direction="column" h={AUTHENTICATED_APP_CONTENT_HEIGHT} minH={0}>
      <Box flex={1} minH={0}>
        <ManagerShopScopeProvider shopId="shop-1" expectedOrganizationId={APP_ORGANIZATION_ID}>
          <ShiftBoardPage
            onExport={() => {}}
            {...args}
            layout="app"
            header={{
              shopName: "yn1323店舗",
              periodTitle: "1/20 〜 26",
              backLabel: "シフト一覧へ戻る",
              backAriaLabel: "シフト一覧へ戻る",
            }}
          />
        </ManagerShopScopeProvider>
      </Box>
    </Flex>
  </AuthenticatedAppShell>
);

export const AppOrganizationScoped: Story = {
  name: "App Organization Scoped",
  tags: ["vrt-mobile1"],
  globals: {
    viewport: { value: "mobile1", isRotated: false },
  },
  parameters: { vrt: { releaseFixedHeader: true } },
  render: renderAppShiftBoard,
};

/**
 * 連絡事項のあるカードが下まで並んでも、ページ全体はスクロールできない。
 * カードの中の読み上げ専用の文字がシフト表の枠の外へはみ出すと、表の最後からさらに下へ、ページごとスクロールできてしまう。
 */
export const AppOrganizationScopedWithDateNotesBehavior: Story = {
  ...AppOrganizationScoped,
  name: "Behavior: 連絡事項のあるカードが並んでも、ページ全体はスクロールできない",
  tags: ["vrt-mobile1"],
  args: {
    dateNotes: mockData.staffs.map((staff) => ({
      staffId: staff._id,
      date: "2026-01-20",
      note: "この日は早めに上がりたいです",
    })),
  },
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findAllByText("この日は早めに上がりたいです")).not.toHaveLength(0);

    const page = canvasElement.ownerDocument.documentElement;
    await expect(page.scrollHeight).toBe(page.clientHeight);
  },
};

export const AppOrganizationScopedActionsOpen: Story = {
  ...AppOrganizationScoped,
  name: "App Organization Scoped Actions Open",
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const screen = within(canvasElement.ownerDocument.body);

    await userEvent.click(await canvas.findByRole("button", { name: "保存・確定・出力" }));
    const menu = await screen.findByRole("menu");
    await waitFor(() => expect(menu).toBeVisible());
  },
};

export const AppOrganizationScopedDesktop: Story = {
  name: "App Organization Scoped Desktop",
  parameters: { vrt: { releaseFixedHeader: true } },
  render: renderAppShiftBoard,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const exportButton = await canvas.findByRole("button", { name: "PDF・Excel（別タブで開きます）" });
    const saveButton = await canvas.findByRole("button", { name: "下書き保存" });

    await expect(exportButton).toBeEnabled();
    // 下書き保存のすぐ右に、PDF・Excelを置く。
    await expect(saveButton.nextElementSibling).toBe(exportButton);
    await expect(within(exportButton).getByText("PDF・Excel")).toBeVisible();
  },
};

/**
 * 日付を2099年の同じ日へ移したデータ。2099-01-20は2026-01-20と同じ火曜日なので、曜日の並びは変わらない。
 * 期間が終わった募集では表示を切り替えられないため、切り替えのStoryは、まだ終わっていない募集で描く。
 */
const toUpcomingData = (source: ShiftBoardData): ShiftBoardData => {
  const toUpcoming = (date: string) => date.replace(/^2026-/, "2099-");
  return {
    ...source,
    recruitment: {
      ...source.recruitment,
      periodStart: toUpcoming(source.recruitment.periodStart),
      periodEnd: toUpcoming(source.recruitment.periodEnd),
      deadline: toUpcoming(source.recruitment.deadline),
    },
    requestedSlots: source.requestedSlots.map((slot) => ({ ...slot, date: toUpcoming(slot.date) })),
    shiftAssignments: source.shiftAssignments.map((assignment) => ({
      ...assignment,
      date: toUpcoming(assignment.date),
    })),
  };
};

/**
 * 下書きを保存した募集か、保存していない編集があるときに「表示設定」から表示を切り替えようとすると、入れた勤務が消える前の確認が出る。
 * キャンセルすると、確認を閉じて、いまの表示のまま残る。
 */
export const DetailModeSwitchConfirm: Story = {
  name: "Detail Mode Switch Confirm",
  args: { data: toUpcomingData(mockDataWithInitialWarnings) },
  parameters: { vrt: { releaseFixedHeader: true } },
  render: renderAppShiftBoard,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const screen = within(canvasElement.ownerDocument.body);

    await userEvent.click(await canvas.findByRole("button", { name: "表示設定" }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "くわしく" }));

    // 開くアニメーションが終わるまで待つ。
    const dialog = await screen.findByRole("alertdialog", { name: "表示を切り替えますか？" });
    await waitFor(() => expect(dialog).toBeVisible());
  },
};

export const DetailModeSwitchCancelBehavior: Story = {
  ...DetailModeSwitchConfirm,
  name: "Behavior: 表示の切り替えの確認をキャンセルすると、いまの表示のまま残る",
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const screen = within(canvasElement.ownerDocument.body);
    await userEvent.click(await canvas.findByRole("button", { name: "表示設定" }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "くわしく" }));
    const dialog = await screen.findByRole("alertdialog", { name: "表示を切り替えますか？" });

    await userEvent.click(within(dialog).getByRole("button", { name: "キャンセル" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    // シンプルのままなので、くわしく表示の「ドラッグで設定する内容」は出ない。
    await expect(canvas.queryByRole("radiogroup", { name: "ドラッグで設定する内容" })).not.toBeInTheDocument();
  },
};

/**
 * 期間が終わった、確定していない募集では、「表示設定」に「シンプル / くわしく」を出さない。
 * 保存できないため、切り替えで消した下書きを入れ直せないためである。並び替えは表示の好みなので出す。
 */
export const PastDetailModeSwitchHiddenBehavior: Story = {
  name: "Behavior: 期間が終わったシフト表では、表示設定にシンプルとくわしくを出さない",
  parameters: { screenshot: { skip: true }, vrt: { releaseFixedHeader: true } },
  render: renderAppShiftBoard,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const screen = within(canvasElement.ownerDocument.body);

    await userEvent.click(await canvas.findByRole("button", { name: "表示設定" }));
    const menu = within(await screen.findByRole("menu"));

    await expect(menu.getByRole("menuitemradio", { name: /固定/ })).toBeInTheDocument();
    await expect(menu.queryByRole("menuitemradio", { name: /シンプル/ })).not.toBeInTheDocument();
    await expect(menu.queryByRole("menuitemradio", { name: /くわしく/ })).not.toBeInTheDocument();
  },
};

export const SPDialogInteraction: Story = {
  tags: ["vrt-mobile2"],
  globals: {
    viewport: { value: "mobile2", isRotated: false },
  },
  parameters: {
    screenshot: { skip: true },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const screen = within(canvasElement.ownerDocument.body);
    await expect(
      canvas.queryByRole("link", { name: "勤務時間の入力方法（別タブで開きます）" }),
    ).not.toBeInTheDocument();

    await userEvent.click(await canvas.findByRole("button", { name: /鈴木太郎/ }));

    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(canvasElement.ownerDocument.body).not.toHaveStyle({ pointerEvents: "none" });

    const overviewTab = await canvas.findByRole("tab", { name: /一覧/ });
    await userEvent.click(overviewTab);
    await expect(overviewTab).toHaveAttribute("aria-selected", "true");
  },
};

export const Confirmed: Story = {
  args: {
    data: {
      ...mockData,
      recruitment: {
        ...mockData.recruitment,
        status: "confirmed",
        confirmedAt: new Date("2026-03-28T23:15:00").getTime(),
      },
    },
  },
};

const confirmedChangedData: ShiftBoardData = {
  ...mockData,
  recruitment: {
    ...mockData.recruitment,
    status: "confirmed",
    // 確定は下書きを保存してから行うため、確定済みの募集は保存済みである。希望から勤務の候補を作らない。
    draftSavedAt: new Date("2026-01-18T23:00:00").getTime(),
    confirmedAt: new Date("2026-01-18T23:15:00").getTime(),
  },
  // 提出した人は、確定の前に保存した下書きより前に提出している。
  staffs: mockData.staffs.map((staff) => ({ ...staff, wasSubmittedAtDraft: staff.isSubmitted })),
  shiftAssignments: [
    {
      staffId: "s1" as Id<"staffs">,
      date: "2026-01-20",
      startTime: "09:00",
      endTime: "22:00",
      positionId: "position-1" as Id<"positions">,
    },
    {
      staffId: "s5" as Id<"staffs">,
      date: "2026-01-23",
      startTime: "10:00",
      endTime: "15:00",
      positionId: "position-1" as Id<"positions">,
    },
  ],
};

/**
 * 前回の通知では、鈴木さんの1/20は10:00-18:00で、高橋さんの1/23は休みだった。ほかの人は勤務がなかった。
 * 過去の募集では通知の前の確認を開けないため、データと同じく2099年の日付にする。
 */
const confirmedChangedBaseline: ComponentProps<typeof ShiftBoardPage>["confirmationBaseline"] = {
  staffs: mockData.staffs.map((staff) => ({
    staffId: staff._id,
    assignments:
      staff._id === "s1"
        ? [
            {
              date: "2099-01-20",
              startTime: "10:00",
              endTime: "18:00",
              positionId: "position-1" as Id<"positions">,
            },
          ]
        : [],
    isComparable: true,
  })),
  defaultPositionId: "position-1" as Id<"positions">,
};

/** 通知の前の確認で、シフトが変わった人の行を押すと、確認を閉じてその日の日別を開く。 */
export const ConfirmedChangeOpensDay: Story = {
  args: { data: toUpcomingData(confirmedChangedData), confirmationBaseline: confirmedChangedBaseline },
  parameters: {
    screenshot: { skip: true },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const screen = within(canvasElement.ownerDocument.body);
    const notifyButton = await canvas.findByRole("button", { name: "変更を通知" });

    await waitFor(() => expect(notifyButton).toHaveAccessibleDescription("シフトが変わったスタッフ 2名"));
    await userEvent.click(notifyButton);
    const dialog = await screen.findByRole("dialog", { name: "変更したスタッフに通知しますか？" });
    await userEvent.click(within(dialog).getByRole("button", { name: /^高橋翔太 1\/23\(金\) 休みから10:00-15:00/ }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await expect(await canvas.findByText("1月23日")).toBeVisible();
  },
};

// 高橋さんは1/25に希望を出していないが、勤務が入っている。
const requestMismatchData = toUpcomingData({
  ...mockData,
  recruitment: { ...mockData.recruitment, draftSavedAt: Date.UTC(2026, 0, 18, 2) },
  shiftAssignments: [
    {
      staffId: "s5" as Id<"staffs">,
      date: "2026-01-25",
      startTime: "10:00",
      endTime: "15:00",
      positionId: "position-1" as Id<"positions">,
    },
  ],
});

/** 確定の前の確認で、希望と違う勤務の行を押すと、確認を閉じてその日の日別を開く。 */
export const PCRequestMismatchOpensDay: Story = {
  name: "PC Request Mismatch Opens Day",
  args: { data: requestMismatchData },
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const screen = within(canvasElement.ownerDocument.body);

    await userEvent.click(await canvas.findByRole("button", { name: "確定" }));
    const dialog = within(await screen.findByRole("dialog", { name: "シフトを確定しますか？" }));
    await userEvent.click(
      dialog.getByRole("button", { name: "高橋翔太 1/25(日) 希望は休み、勤務は10:00-15:00。この日へ移動" }),
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await expect(await canvas.findByText("1月25日")).toBeVisible();
  },
};

export const UsageLimitExceeded: Story = {
  args: {
    data: {
      ...mockData,
      canWriteBusinessData: false,
      businessWriteBlockReason: "usageLimitExceeded",
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.queryByLabelText("下書き保存")).not.toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: /シフトを確定|変更を通知/ })).not.toBeInTheDocument();
  },
};

export const UsageLimitEvaluationUnavailable: Story = {
  args: {
    data: {
      ...mockData,
      canWriteBusinessData: false,
      businessWriteBlockReason: "usageLimitEvaluationUnavailable",
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByText(/現在の利用数を安全に確認できないため/)).toBeInTheDocument();
    await expect(canvas.queryByText(/プラン上限を超えているため/)).not.toBeInTheDocument();
    await expect(canvas.queryByLabelText("下書き保存")).not.toBeInTheDocument();
  },
};

const dynamicCapabilityData: ShiftBoardData = {
  ...mockData,
  recruitment: {
    ...mockData.recruitment,
    periodStart: "2099-01-20",
    periodEnd: "2099-01-26",
    deadline: "2099-01-17",
  },
  submissionPattern: { kind: "dateOnly" },
  staffs: mockData.staffs.slice(0, 2),
  requestedSlots: [],
  requestedDates: [],
  shiftAssignments: [],
};

export const AppConfirmDialogMobile: Story = {
  name: "App Confirm Dialog Mobile",
  args: {
    data: dynamicCapabilityData,
  },
  tags: ["vrt-mobile2"],
  globals: {
    viewport: { value: "mobile2", isRotated: false },
  },
  parameters: { vrt: { releaseFixedHeader: true } },
  render: renderAppShiftBoard,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const screen = within(canvasElement.ownerDocument.body);

    await userEvent.click(await canvas.findByRole("button", { name: "保存・確定・出力" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "シフトを確定" }));

    await expect(await screen.findByRole("dialog", { name: "シフトを確定しますか？" })).toBeInTheDocument();
  },
};

const DynamicCapabilityHarness = () => {
  const [data, setData] = useState(dynamicCapabilityData);

  return (
    <>
      <HStack position="fixed" top={2} right={2} zIndex="tooltip" gap={2}>
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            setData((current) => ({
              ...current,
              shiftAssignments: [
                {
                  staffId: "s2" as Id<"staffs">,
                  date: "2099-01-20",
                  startTime: "09:00",
                  endTime: "22:00",
                  positionId: "position-1" as Id<"positions">,
                },
              ],
            }))
          }
        >
          サーバーデータを更新
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            setData((current) => ({
              ...current,
              canWriteBusinessData: false,
              businessWriteBlockReason: "usageLimitExceeded",
            }))
          }
        >
          閲覧のみに切り替える
        </Button>
      </HStack>
      <ShiftBoardPage data={data} recruitmentId={"recruitment-1" as Id<"recruitments">} />
    </>
  );
};

export const DynamicReadOnlyTransition: Story = {
  parameters: { screenshot: { skip: true } },
  render: () => <DynamicCapabilityHarness />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const screen = within(canvasElement.ownerDocument.body);

    // 希望のない鈴木さんは「休み希望」にたたまれているため、開いてから入れる。
    await userEvent.click(await canvas.findByRole("button", { name: /^休み希望 \d+人/ }));
    const userDraftCell = await canvas.findByRole("button", { name: /鈴木太郎 1\/20.*勤務なし/ });
    await userEvent.click(userDraftCell);
    await expect(await canvas.findByRole("button", { name: /鈴木太郎 1\/20.*勤務あり/ })).toBeInTheDocument();

    await userEvent.click(canvas.getByRole("button", { name: "サーバーデータを更新" }));
    await expect(canvas.getByRole("button", { name: /鈴木太郎 1\/20.*勤務あり/ })).toBeInTheDocument();
    await expect(canvas.getByRole("button", { name: /佐藤花子 1\/20.*勤務なし/ })).toBeInTheDocument();

    await userEvent.click(canvas.getByRole("button", { name: "確定" }));
    await expect(await screen.findByRole("dialog")).toBeInTheDocument();

    // modal表示中の外部状態更新を再現するため、DOM eventを直接発火する。
    canvas.getByRole("button", { name: "閲覧のみに切り替える", hidden: true }).click();

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // 閲覧のみへ切り替わると、入れた勤務は破棄され、鈴木さんは「休み希望」へ戻る。開いて、押せないことを確かめる。
    await userEvent.click(await canvas.findByRole("button", { name: /^休み希望 \d+人/ }));
    await expect(await canvas.findByRole("button", { name: /鈴木太郎 1\/20.*勤務なし/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(await canvas.findByRole("button", { name: /佐藤花子 1\/20.*勤務あり/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(canvas.queryByLabelText("下書き保存")).not.toBeInTheDocument();
  },
};

export const DynamicReadOnlyClearsNavigationBlocker: Story = {
  parameters: { screenshot: { skip: true } },
  render: () => <DynamicCapabilityHarness />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const screen = within(canvasElement.ownerDocument.body);

    await userEvent.click(await canvas.findByRole("button", { name: /^休み希望 \d+人/ }));
    await userEvent.click(await canvas.findByRole("button", { name: /鈴木太郎 1\/20.*勤務なし/ }));
    await userEvent.click(canvas.getByRole("link", { name: "戻る" }));
    await expect(await screen.findByRole("alertdialog", { name: "保存していない変更があります" })).toBeInTheDocument();

    canvas.getByRole("button", { name: "閲覧のみに切り替える", hidden: true }).click();

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    await userEvent.click(await canvas.findByRole("button", { name: /^休み希望 \d+人/ }));
    await expect(await canvas.findByRole("button", { name: /鈴木太郎 1\/20.*勤務なし/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  },
};

export const PastDraftSaveBlocked: Story = {
  name: "Past Draft Save Blocked",
  parameters: {
    screenshot: { skip: true },
  },
  play: async ({ canvasElement }) => {
    toaster.dismiss();
    const canvas = within(canvasElement);

    await userEvent.click(await canvas.findByLabelText("下書き保存"));

    await expect(await within(document.body).findByText("過去のシフトは保存できません")).toBeInTheDocument();
    toaster.dismiss();
  },
};

export const PastResendBlocked: Story = {
  name: "Past Resend Blocked",
  args: {
    data: {
      ...mockData,
      recruitment: {
        ...mockData.recruitment,
        status: "confirmed",
        confirmedAt: new Date("2026-03-28T23:15:00").getTime(),
      },
    },
  },
  parameters: {
    screenshot: { skip: true },
  },
  play: async ({ canvasElement }) => {
    toaster.dismiss();
    const canvas = within(canvasElement);

    await userEvent.click(await canvas.findByRole("button", { name: "変更を通知" }));

    await expect(await within(document.body).findByText("過去のシフトはスタッフに通知できません")).toBeInTheDocument();
    expect(canvas.queryByRole("dialog")).not.toBeInTheDocument();
    toaster.dismiss();
  },
};
