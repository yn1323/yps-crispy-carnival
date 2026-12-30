import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { ShiftForm } from "..";
import { dateOnlyBoardSimpleArgs } from "./dateOnlyBoardFixtures";
import {
  confirmationMarksOf,
  dateOnlyArgs,
  dateOnlyDateNotesArgs,
  dateOnlyValidationWarningArgs,
  fullscreenParameters,
  mobileGlobals,
  shiftFormDecorators,
} from "./shared";

const meta = {
  title: "Features/Shift/ShiftForm/Date Only/SP",
  component: ShiftForm,
  tags: ["vrt-mobile2"],
  parameters: fullscreenParameters,
  decorators: shiftFormDecorators,
} satisfies Meta<typeof ShiftForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Daily: Story = {
  args: dateOnlyArgs,
  globals: mobileGlobals,
};

export const DailyWithValidationWarnings: Story = {
  name: "Daily With Validation Warnings",
  args: dateOnlyValidationWarningArgs,
  globals: mobileGlobals,
};

export const Overview: Story = {
  args: { ...dateOnlyArgs, initialViewMode: "overview" },
  globals: mobileGlobals,
};

export const OverviewWithValidationWarnings: Story = {
  name: "Overview With Validation Warnings",
  args: { ...dateOnlyValidationWarningArgs, initialViewMode: "overview" },
  globals: mobileGlobals,
};

export const Interactive: Story = {
  args: dateOnlyArgs,
  globals: mobileGlobals,
  parameters: {
    screenshot: { skip: true },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByRole("tab", { name: "日別" })).toBeInTheDocument();
    await expect(await canvas.findByRole("tab", { name: "一覧" })).toBeInTheDocument();
    await expect(canvas.queryByLabelText("6/1(月)を表示")).not.toBeInTheDocument();

    // 6/3: 希望のある佐藤さん、希望外で入っている鈴木さん、未提出の中村さんの順に並ぶ。ほかの人はたたまれている。
    await userEvent.click(await canvas.findByLabelText("6/3(水)を表示"));
    const requested = await canvas.findByRole("button", { name: "佐藤 花子 6/3(水) 勤務なし" });
    const unrequested = await canvas.findByRole("button", { name: "鈴木 次郎 6/3(水) 勤務あり" });
    const unsubmitted = await canvas.findByRole("button", { name: "中村 五郎 6/3(水) 勤務なし" });
    await expect(requested.getBoundingClientRect().top).toBeLessThan(unrequested.getBoundingClientRect().top);
    await expect(unrequested.getBoundingClientRect().top).toBeLessThan(unsubmitted.getBoundingClientRect().top);
    await expect(canvas.queryByRole("button", { name: "田中 太郎 6/3(水) 勤務なし" })).not.toBeInTheDocument();
    // スマートフォンでは、ピルの右上に点を出さない。名前の右の確認事項のアイコンをタップすると、理由を出す。
    await expect(unrequested.querySelector("[data-assignment-dot]")).toBeNull();
    const suzukiRow = unrequested.closest("li") as HTMLElement;
    await userEvent.click(within(suzukiRow).getByRole("button", { name: "確認事項1件" }));
    // ピルの読み上げ用の説明にも同じ理由が入るため、開いた吹き出しの中で確かめる。
    const suzukiWarning = await within(canvasElement.ownerDocument.body).findByRole("dialog");
    await expect(suzukiWarning).toHaveTextContent("確認事項希望時間外に勤務あり");
    await userEvent.keyboard("{Escape}");

    // たたんだ人を開いて入れても、その日を開いている間はまとまりに残す。ほかの日を開いてから戻ると、上のリストへ移る。
    await userEvent.click(await canvas.findByRole("button", { name: /^休み希望 3人/ }));
    await userEvent.click(await canvas.findByRole("button", { name: "田中 太郎 6/3(水) 勤務なし" }));
    await canvas.findByRole("button", { name: "田中 太郎 6/3(水) 勤務あり" });
    await expect(canvas.getByRole("button", { name: /^休み希望 3人/ })).toBeInTheDocument();
    await userEvent.click(await canvas.findByLabelText("6/2(火)を表示"));
    await userEvent.click(await canvas.findByLabelText("6/3(水)を表示"));
    await expect(await canvas.findByRole("button", { name: /^休み希望 2人/ })).toBeInTheDocument();
    await expect(await canvas.findByRole("button", { name: "田中 太郎 6/3(水) 勤務あり" })).toBeInTheDocument();

    // 確かめることのない人には、確認事項のアイコンを出さない。
    await userEvent.click(await canvas.findByLabelText("6/2(火)を表示"));
    const tanakaSecond = await canvas.findByRole("button", { name: "田中 太郎 6/2(火) 勤務あり" });
    await expect(
      within(tanakaSecond.closest("li") as HTMLElement).queryByRole("button", { name: /^確認事項\d+件$/ }),
    ).not.toBeInTheDocument();
    await userEvent.click(tanakaSecond);
    const tanakaRemoved = await canvas.findByRole("button", { name: "田中 太郎 6/2(火) 勤務なし" });
    await expect(tanakaRemoved).toHaveTextContent("希望あり");

    await userEvent.click(await canvas.findByRole("tab", { name: "一覧" }));
    await expect(await canvas.findByText("6/1 – 6/7")).toBeInTheDocument();
    await expect((await canvas.findAllByText("期間外")).length).toBeGreaterThan(0);
    await expect((await canvas.findAllByText("佐藤 花子")).length).toBeGreaterThan(0);
    await expect((await canvas.findAllByText("勤務なし")).length).toBeGreaterThan(0);

    await userEvent.click(await canvas.findByLabelText("6/2(火)の日別を表示"));
    await expect(await canvas.findByRole("tab", { name: "日別" })).toHaveAttribute("aria-selected", "true");
    await expect(await canvas.findByRole("button", { name: "田中 太郎 6/2(火) 勤務なし" })).toBeInTheDocument();
  },
};

/** 依頼の画像と同じ日（12/2）のシンプル表示。「○」のピル、希望の輪、名前の下の連絡事項、たたんだ人、日付の横の人数を確かめる。 */
export const DailyBoard: Story = {
  name: "Daily Board",
  args: dateOnlyBoardSimpleArgs,
  globals: mobileGlobals,
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole("button", { name: "12/2(水)を表示" }));
  },
};

/** 確定後に変えた日と人。頭文字の丸がないため、名前の開始位置を変えずに、名前の左上に緑の点を重ねる。 */
export const DailyConfirmedWithChanges: Story = {
  name: "Daily Confirmed With Changes",
  args: {
    ...dateOnlyBoardSimpleArgs,
    isConfirmed: true,
    confirmationMarks: confirmationMarksOf({
      "2026-12-01": ["kobayashi"],
      "2026-12-02": ["kato"],
      "2026-12-04": ["sato"],
    }),
  },
  globals: mobileGlobals,
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole("button", { name: "12/2(水)を表示" }));
  },
};

/**
 * その日の連絡事項は、表示設定にかかわらず、名前の下に全文を出す。表示設定に「連絡事項を表示」は置かない。
 * 希望のない人は、連絡事項があっても「休み希望」にまとめる。まとまりを開くと、同じように全文を出す。
 */
export const DailyWithDateNotes: Story = {
  args: dateOnlyDateNotesArgs,
  globals: mobileGlobals,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: /^休み希望/ }));
    const note = await canvas.findByText("家の用事で18時まで入れません");
    await expect(note).toHaveAttribute("data-clarity-mask", "true");
  },
};

/** 日付チップは日だけを表示し、休みは曜日と同じ行に置く。その日の人数は日付の見出しの横に置く。 */
export const DailyDateChipLayout: Story = {
  args: dateOnlyArgs,
  globals: mobileGlobals,
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const closedChip = canvasElement.querySelector<HTMLElement>('[data-date-chip="2026-06-07"]');
    await expect(closedChip?.textContent).toBe("7日(休)");
    const chipHeights = new Set(
      Array.from(canvasElement.querySelectorAll<HTMLElement>("[data-date-chip]")).map((chip) =>
        Math.round(chip.getBoundingClientRect().height),
      ),
    );
    await expect(chipHeights.size).toBe(1);

    // 人数は、勤務を入れると増える。
    const count = await canvas.findByText("2人");
    await userEvent.click(await canvas.findByRole("button", { name: /^休み希望/ }));
    await userEvent.click(await canvas.findByRole("button", { name: "吉田 三郎 6/2(火) 勤務なし" }));
    await expect(count).toHaveTextContent("3人");
  },
};
