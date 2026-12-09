import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { ShiftForm } from "..";
import { mockDates, mockShifts, mockStaffs } from "./fixtures";
import {
  allPatternsArgs,
  confirmationMarksOf,
  emptyOrAllUnsubmittedArgs,
  fullscreenParameters,
  halfHourBusinessHoursArgs,
  overnightArgs,
  shiftFormDecorators,
  timeDateNotesArgs,
  timeRestFoldArgs,
  validationErrorAndWarningArgs,
  validationErrorArgs,
  validationWarningArgs,
} from "./shared";

const meta = {
  title: "Features/Shift/ShiftForm/Time/PC/Daily",
  component: ShiftForm,
  parameters: fullscreenParameters,
  decorators: shiftFormDecorators,
} satisfies Meta<typeof ShiftForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TimeBasic: Story = {
  name: "Basic",
  args: allPatternsArgs,
};

/** 見出しの店舗名が長いときは、店舗名だけを省略し、期間は全部を出す。 */
export const TimeLongShopName: Story = {
  name: "Long Shop Name",
  args: {
    ...allPatternsArgs,
    header: {
      shopName: "上限の文字数で表示を確かめるための長い店舗名です".repeat(4),
      periodTitle: "1/23 〜 2/5",
      backLabel: "前の画面へ戻る",
      backAriaLabel: "前の画面へ戻る",
    },
  },
};

/** 下書きを保存している間は、ボタンの幅を変えずに中身をローディングにする。 */
export const TimeSavingDraft: Story = {
  name: "Saving Draft",
  args: { ...allPatternsArgs, isSavingDraft: true },
};

export const TimeHalfHourBusinessHours: Story = {
  name: "Half Hour Business Hours",
  args: halfHourBusinessHoursArgs,
};

export const TimeOvernight: Story = {
  name: "Overnight",
  args: overnightArgs,
};

export const TimeEmptyOrAllUnsubmitted: Story = {
  name: "Empty Or All Unsubmitted",
  args: emptyOrAllUnsubmittedArgs,
};

export const TimeReadOnly: Story = {
  name: "Read Only",
  args: { ...allPatternsArgs, isReadOnly: true, currentStaffId: "staff1" },
};

export const TimeConfirmed: Story = {
  name: "Confirmed",
  args: { ...allPatternsArgs, isConfirmed: true },
};

/** 確定後に変えた日と人。「変更を通知」の右に人数、日付の左上と頭文字の丸の右上に緑の点を出す。 */
export const TimeConfirmedWithChanges: Story = {
  name: "Confirmed With Changes",
  args: {
    ...allPatternsArgs,
    // Fさんは1/21の休み希望で、前回の通知のあとに勤務を外した。変わった人なので、「休み希望」にたたまずに出す。
    staffs: [...mockStaffs, { id: "staff6", name: "Fさん", isSubmitted: true }],
    dates: mockDates,
    initialShifts: mockShifts,
    isConfirmed: true,
    confirmationMarks: confirmationMarksOf({
      "2026-01-21": ["staff1", "staff2", "staff6"],
      "2026-01-23": ["staff4"],
    }),
  },
};

/** 頭文字の丸の緑の点にマウスを乗せると、点の上に「変更あり」と出す。 */
export const ChangeDotShowsTooltipOnHover: Story = {
  name: "Change Dot Shows Tooltip On Hover",
  args: TimeConfirmedWithChanges.args,
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const dot = await waitFor(() => {
      const element = canvasElement.querySelector<HTMLElement>(
        '[data-tour="shift-row-staff1"] [data-confirmation-change-dot]',
      );
      if (!element) throw new Error("緑の点が見つからない");
      return element;
    });
    await userEvent.hover(dot.parentElement as HTMLElement);
    await expect(await within(canvasElement.ownerDocument.body).findByRole("tooltip")).toHaveTextContent("変更あり");
  },
};

// 確定前バリデーションエラー: パネル＋DateRailバッジ＋該当行ハイライトの統合表示
export const TimeWithValidationErrors: Story = {
  name: "With Validation Errors",
  args: validationErrorArgs,
};

// エラー行クリックで該当日付の日別ビューへジャンプする
export const TimeValidationErrorJump: Story = {
  name: "Validation Error Jump",
  args: validationErrorArgs,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("1月21日")).toBeVisible();

    await userEvent.click(await canvas.findByRole("button", { name: /1\/23\(金\) Dさん/ }));

    await expect(await canvas.findByText("1月23日")).toBeVisible();
  },
};

// 確認事項（ワーニング）: DateRailオレンジバッジ＋勤務のバーの右上の橙の点
export const TimeWithValidationWarnings: Story = {
  name: "With Validation Warnings",
  args: validationWarningArgs,
};

/** 確認事項は名前の横ではなく、勤務のバーの右上の橙の点で示し、マウスを乗せると理由を出す。名前の横に「休み希望」は出さない。 */
export const WarningDotShowsReasonsOnHover: Story = {
  name: "Warning Dot Shows Reasons On Hover",
  args: validationWarningArgs,
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const findElement = (selector: string) =>
      waitFor(() => {
        const element = canvasElement.querySelector<HTMLElement>(selector);
        if (!element) throw new Error(`${selector}が見つからない`);
        return element;
      });
    await userEvent.click(await findElement('[data-date-chip="2026-01-21"]'));
    const row = await findElement('[data-tour="shift-row-staff1"]');

    // 確認事項のボタンは、勤務のバーの点の1つだけになる。
    const [dot, ...others] = await within(row).findAllByRole("button", { name: "確認事項1件" });
    await expect(others).toEqual([]);
    await expect(dot.querySelector('[data-assignment-dot="orange"]')).not.toBeNull();
    await userEvent.hover(dot);
    await expect(await within(canvasElement.ownerDocument.body).findByRole("tooltip")).toHaveTextContent(
      "確認事項希望時間外にシフトを設定",
    );
    await expect(within(row).queryByText("休み希望")).not.toBeInTheDocument();
  },
};

// エラーと確認事項が同時にあるとき（エラーパネル＋ワーニングのバッジ/理由アイコン）
export const TimeWithErrorsAndWarnings: Story = {
  name: "With Errors And Warnings",
  args: validationErrorAndWarningArgs,
};

export const WithDateNotes: Story = {
  args: timeDateNotesArgs,
};

/** 連絡事項の列は2行まで表示し、メモの有無で行の高さを変えない。メモがない募集では列を出さない。 */
export const DateNotesInteractive: Story = {
  args: timeDateNotesArgs,
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("連絡事項")).toBeInTheDocument();
    const note = await canvas.findByText("17時以降なら入れます");
    await expect(note).toHaveAttribute("data-clarity-mask", "true");

    const rowHeight = (staffId: string) =>
      canvasElement.querySelector<HTMLElement>(`[data-tour="shift-row-${staffId}"]`)?.getBoundingClientRect().height;
    await expect(rowHeight("staff2")).toBe(rowHeight("staff3"));
    await expect(rowHeight("staff1")).toBe(rowHeight("staff3"));

    await userEvent.hover(note);
    await expect(await within(document.body).findByText("Aさんの連絡事項・1/23(金)")).toBeInTheDocument();
  },
};

/**
 * 表示設定で連絡事項を隠すと連絡事項の列ごと消え、もう一度選ぶと戻る。初期状態は表示。
 * 隠している間だけ、名前の右のアイコンから連絡事項を読める。
 */
export const DateNotesVisibilityToggle: Story = {
  args: timeDateNotesArgs,
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(document.body);
    await expect(await canvas.findByText("17時以降なら入れます")).toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: "連絡事項1件" })).not.toBeInTheDocument();

    await userEvent.click(await canvas.findByRole("button", { name: "表示設定" }));
    const item = await body.findByRole("menuitemcheckbox", { name: "連絡事項を表示" });
    await expect(item).toHaveAttribute("aria-checked", "true");
    await userEvent.click(item);
    await waitFor(() => expect(canvas.queryByText("17時以降なら入れます")).not.toBeInTheDocument());
    await expect(canvas.queryByText("連絡事項", { exact: true })).not.toBeInTheDocument();
    const noteIcons = await canvas.findAllByRole("button", { name: "連絡事項1件" });
    await expect(noteIcons).toHaveLength(2);
    await userEvent.hover(noteIcons[0]);
    // 日別表示のアイコンのツールチップには、見出しと表示中の日のメモ本文を出し、日付は出さない。
    await expect(await body.findByRole("tooltip")).toHaveTextContent(/^連絡事項17時以降なら入れます$/);
    await userEvent.unhover(noteIcons[0]);

    await userEvent.click(await canvas.findByRole("button", { name: "表示設定" }));
    const hiddenItem = await body.findByRole("menuitemcheckbox", { name: "連絡事項を表示" });
    await expect(hiddenItem).toHaveAttribute("aria-checked", "false");
    await userEvent.click(hiddenItem);
    await expect(await canvas.findByText("17時以降なら入れます")).toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: "連絡事項1件" })).not.toBeInTheDocument();
  },
};

export const WithoutDateNotesHidesNoteColumn: Story = {
  args: allPatternsArgs,
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByText("連絡事項", { exact: true })).not.toBeInTheDocument();
  },
};

/** 休み希望の人は、連絡事項があっても、表の下に「休み希望 3人」としてたたむ。未提出の人は、たたまない。 */
export const TimeRestFolded: Story = {
  name: "Rest Folded",
  args: timeRestFoldArgs,
};

/** たたんだ休み希望の人は、開くと通常の行として並び、勤務を入れられる。 */
export const RestFoldInteractive: Story = {
  args: timeRestFoldArgs,
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const findRow = (staffId: string) => canvasElement.querySelector(`[data-tour="shift-row-${staffId}"]`);
    const toggle = await canvas.findByRole("button", { name: /^休み希望 3人/ });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(findRow("rest1")).toBeNull();
    await expect(findRow("rest2")).toBeNull();
    // 連絡事項のある休み希望の人（伊藤さん）も、たたむ。未提出の人（Cさん）は、たたまない。
    await expect(findRow("rest3")).toBeNull();
    await expect(findRow("staff3")).not.toBeNull();

    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await waitFor(() => expect(findRow("rest1")).not.toBeNull());
    await expect(findRow("rest2")).not.toBeNull();
    await expect(findRow("rest3")).not.toBeNull();
    // 開いた行は、まとまりの見出しより下に並ぶ。
    await expect(
      toggle.compareDocumentPosition(findRow("rest1") as Element) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await userEvent.click(toggle);
    await waitFor(() => expect(findRow("rest1")).toBeNull());
  },
};
