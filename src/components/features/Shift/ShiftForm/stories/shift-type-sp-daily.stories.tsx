import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { ShiftForm } from "..";
import {
  confirmationMarksOf,
  fullscreenParameters,
  mobileGlobals,
  shiftFormDecorators,
  shiftTypeArgs,
  shiftTypeDateNotesArgs,
  shiftTypeValidationWarningArgs,
} from "./shared";
import { shiftTypeBoardSimpleArgs } from "./shiftTypeBoardFixtures";

const meta = {
  title: "Features/Shift/ShiftForm/Shift Type/SP/Daily",
  component: ShiftForm,
  tags: ["vrt-mobile2"],
  parameters: fullscreenParameters,
  decorators: shiftFormDecorators,
} satisfies Meta<typeof ShiftForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Basic: Story = {
  args: shiftTypeArgs,
  globals: mobileGlobals,
};

export const WithValidationWarnings: Story = {
  name: "With Validation Warnings",
  args: shiftTypeValidationWarningArgs,
  globals: mobileGlobals,
};

export const WithDateNotes: Story = {
  args: shiftTypeDateNotesArgs,
  globals: mobileGlobals,
};

/** 連絡事項のある人の名前の横にアイコンを出し、タップで本文を開く。 */
export const DateNoteIconInteractive: Story = {
  args: shiftTypeDateNotesArgs,
  globals: mobileGlobals,
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const icons = await canvas.findAllByRole("button", { name: "連絡事項1件" });
    await expect(icons).toHaveLength(2);

    await userEvent.click(icons[0]);
    const dialogs = await within(document.body).findAllByRole("dialog");
    await expect(dialogs).toHaveLength(1);
    await expect(dialogs[0].querySelector("[data-clarity-mask]")).toHaveTextContent("17時以降なら入れます");
  },
};

/** 希望どおり、希望だけ、希望外、時間の重なり、休み希望、未提出を1日に持つ代表例。 */
export const Board: Story = {
  args: shiftTypeBoardSimpleArgs,
  globals: mobileGlobals,
};

/** 確定後に変えた日と人。頭文字の丸がないため、名前の開始位置を変えずに、名前の左上に緑の点を重ねる。 */
export const ConfirmedWithChanges: Story = {
  args: {
    ...shiftTypeBoardSimpleArgs,
    isConfirmed: true,
    confirmationMarks: confirmationMarksOf({ "2026-12-16": ["matsumoto", "kimura"], "2026-12-18": ["mori"] }),
  },
  globals: mobileGlobals,
};

/** 「希望」をタップすると「○」が入り、もう一度タップすると外れる。確かめることのある人は、名前の右の確認事項のアイコンで理由を出す。 */
export const ToggleInteractive: Story = {
  args: shiftTypeBoardSimpleArgs,
  globals: mobileGlobals,
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const cell = (state: "勤務あり" | "勤務なし") => canvas.findByRole("button", { name: `山本 拓海 遅番 ${state}` });

    await expect(await cell("勤務なし")).toHaveTextContent("希望あり");
    await userEvent.click(await cell("勤務なし"));
    await expect(await cell("勤務あり")).toHaveTextContent("○");
    await expect(await canvas.findByRole("columnheader", { name: /遅番/ })).toHaveTextContent("15–21・4人");

    await userEvent.click(await cell("勤務あり"));
    await expect(await cell("勤務なし")).toHaveTextContent("希望あり");

    // 希望のないセルに入れても、ピルに点は出さない。山本さんは遅番だけを希望している。
    await userEvent.click(await canvas.findByRole("button", { name: "山本 拓海 早番 勤務なし" }));
    const unrequested = await canvas.findByRole("button", { name: "山本 拓海 早番 勤務あり" });
    await expect(unrequested.querySelector("[data-assignment-dot]")).toBeNull();

    // 名前の右の確認事項のアイコンをタップすると、勤務パターン名を付けた理由を出す。
    const yamamotoRow = unrequested.closest("tr") as HTMLElement;
    await userEvent.click(within(yamamotoRow).getByRole("button", { name: "確認事項1件" }));
    // ピルの読み上げ用の説明にも同じ理由が入るため、開いた吹き出しの中で確かめる。
    const yamamotoWarning = await within(canvasElement.ownerDocument.body).findByRole("dialog");
    await expect(yamamotoWarning).toHaveTextContent("確認事項早番：希望時間外に勤務あり");
  },
};

/** 休み希望の人は、最初はたたまれている。開いて割り当てても、その日を開いている間はまとまりに残し、次に開いたときに通常の行へ移す。 */
export const RestGroupInteractive: Story = {
  args: shiftTypeBoardSimpleArgs,
  globals: mobileGlobals,
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // 中村さんの行が、「休み希望」の見出しより下（まとまりの中）にあるか。
    const isInRestGroup = () => {
      const toggleRow = canvas.getByRole("button", { name: /^休み希望 \d+人/ }).closest("tr") as HTMLElement;
      const row = canvas.getByRole("row", { name: /中村 さくら/ });
      return Boolean(toggleRow.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING);
    };
    const toggle = await canvas.findByRole("button", { name: /^休み希望 4人/ });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(canvas.queryByRole("row", { name: /中村 さくら/ })).not.toBeInTheDocument();

    await userEvent.click(toggle);
    await userEvent.click(await canvas.findByRole("button", { name: "中村 さくら 早番 勤務なし" }));

    await expect(await canvas.findByRole("button", { name: "中村 さくら 早番 勤務あり" })).toHaveAccessibleDescription(
      "希望時間外に勤務あり",
    );
    await expect(canvas.getByRole("button", { name: /^休み希望 4人/ })).toBeInTheDocument();
    await expect(isInRestGroup()).toBe(true);

    // ほかの日を開いてから戻ると、割り当てた人は通常の行へ移り、まとまりは3人になる。
    await userEvent.click(canvasElement.querySelector('[data-date-chip="2026-12-17"]') as HTMLElement);
    await userEvent.click(canvasElement.querySelector('[data-date-chip="2026-12-16"]') as HTMLElement);
    await expect(await canvas.findByRole("button", { name: /^休み希望 3人/ })).toBeInTheDocument();
    await expect(isInRestGroup()).toBe(false);
  },
};
