import type { Meta, StoryObj } from "@storybook/react-vite";
import { type ComponentProps, useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { buildAssignments } from "@/src/domains/shift/buildAssignments";
import { DEFAULT_STAFF_SORT_MODE } from "@/src/domains/shift/constants";
import { timeToMinutes } from "@/src/domains/shift/time";
import type { PositionType, ShiftData, StaffSortMode, TimeRange } from "@/src/domains/shift/types";
import { ShiftForm } from "..";
import { TIME_AXIS_PADDING_PX } from "../constants";
import { lastPositionStorageKey } from "../lastPositionStorage";
import {
  allPatternsArgs,
  dateOnlyArgs,
  desktopGlobals,
  fullscreenParameters,
  mobileGlobals,
  shiftFormDecorators,
} from "./shared";

type ShiftFormArgs = ComponentProps<typeof ShiftForm>;

/**
 * 表示設定の「スタッフ並び替え」を、置く側が保存して渡し直す流れを再現するハーネス。
 * argsに`detailActions.requestStaffSortModeChange`がある場合だけ、選んだ並び替えを受け取って渡し直す。
 */
const StaffSortHarness = (args: ShiftFormArgs) => {
  const [staffSortMode, setStaffSortMode] = useState<StaffSortMode>(args.staffSortMode ?? DEFAULT_STAFF_SORT_MODE);
  const detailActions = args.detailActions?.requestStaffSortModeChange
    ? { ...args.detailActions, requestStaffSortModeChange: setStaffSortMode }
    : args.detailActions;
  return <ShiftForm {...args} staffSortMode={staffSortMode} detailActions={detailActions} />;
};

/** 勤務を入れるStoryは、選んだポジションを端末に覚える。同じ店舗を使うほかのStoryへ残さないよう、前後で消す。 */
const clearRememberedPosition = () => {
  localStorage.removeItem(lastPositionStorageKey(allPatternsArgs.shopId));
};

const meta = {
  title: "Features/Shift/ShiftForm/Staff Sort",
  component: ShiftForm,
  parameters: { ...fullscreenParameters, screenshot: { skip: true } },
  decorators: shiftFormDecorators,
  beforeEach: () => {
    clearRememberedPosition();
    return clearRememberedPosition;
  },
  render: (args) => <StaffSortHarness {...args} />,
} satisfies Meta<typeof ShiftForm>;

export default meta;
type Story = StoryObj<typeof meta>;

// Aさん（10時から勤務）、Bさん（希望だけ）、Cさん（未提出で13時から勤務）、Dさん（9時から勤務）、Eさん（未提出）の1日。
const sortableArgs = {
  ...allPatternsArgs,
  detailActions: { requestStaffSortModeChange: () => {} },
} satisfies ShiftFormArgs;

const STAFF_NAME = /^[A-E]さん$/;

/** 画面に並んだスタッフの名前を、上から順に返す。同じ人の名前が続けて出る場合は1つにまとめる。 */
const readStaffOrder = (canvasElement: HTMLElement): string[] =>
  within(canvasElement)
    .getAllByText(STAFF_NAME)
    .map((element) => element.textContent ?? "")
    .filter((name, index, names) => name !== names[index - 1]);

const selectStaffSortMode = async (canvasElement: HTMLElement, name: "固定" | "勤務時間順") => {
  await userEvent.click(await within(canvasElement).findByRole("button", { name: "表示設定" }));
  await userEvent.click(await within(canvasElement.ownerDocument.body).findByRole("menuitemradio", { name }));
};

const SAVED_ORDER = ["Aさん", "Bさん", "Cさん", "Dさん", "Eさん"];
// 勤務あり（Dさん9時 → Aさん10時 → Cさん13時）、出勤の希望あり（Bさん）、未提出（Eさん）の順。
const WORK_TIME_ORDER = ["Dさん", "Aさん", "Cさん", "Bさん", "Eさん"];
// スマートフォンの時間指定は「出勤あり」「出勤希望」「未提出」の見出しで分けて出す。「固定」では、見出しごとの中が決めた並び順になる。
const SAVED_ORDER_IN_SECTIONS = ["Aさん", "Cさん", "Dさん", "Bさん", "Eさん"];

const expectSortModeChangesOrder = async (canvasElement: HTMLElement, fixedOrder: string[]) => {
  await waitFor(() => expect(readStaffOrder(canvasElement)).toEqual(fixedOrder));

  await selectStaffSortMode(canvasElement, "勤務時間順");
  await waitFor(() => expect(readStaffOrder(canvasElement)).toEqual(WORK_TIME_ORDER));

  await selectStaffSortMode(canvasElement, "固定");
  await waitFor(() => expect(readStaffOrder(canvasElement)).toEqual(fixedOrder));
};

/** PCの時間指定で、「固定」は勤務のある人も決めた並び順のまま、「勤務時間順」は勤務の早い順に並ぶ。 */
export const ChangesOrderOnDesktop: Story = {
  name: "Changes Order On Desktop",
  args: { ...sortableArgs, staffSortMode: "fixed" },
  globals: desktopGlobals,
  play: async ({ canvasElement }) => expectSortModeChangesOrder(canvasElement, SAVED_ORDER),
};

/** スマートフォンの時間指定では、見出しごとの中の並びが変わる。 */
export const ChangesOrderOnMobile: Story = {
  name: "Changes Order On Mobile",
  args: { ...sortableArgs, staffSortMode: "fixed" },
  globals: mobileGlobals,
  play: async ({ canvasElement }) => expectSortModeChangesOrder(canvasElement, SAVED_ORDER_IN_SECTIONS),
};

/**
 * 店舗が「勤務時間順」を保存している場合は、開いた時点から勤務の早い順に並び、表示設定でも「勤務時間順」が選ばれている。
 * 「固定」へ戻すと、決めた並び順になる。
 */
export const OpensInSavedWorkTimeOrder: Story = {
  name: "Opens In Saved Work Time Order",
  args: { ...sortableArgs, staffSortMode: "workTime" },
  globals: desktopGlobals,
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await waitFor(() => expect(readStaffOrder(canvasElement)).toEqual(WORK_TIME_ORDER));

    await userEvent.click(await within(canvasElement).findByRole("button", { name: "表示設定" }));
    await expect(await body.findByRole("menuitemradio", { name: "勤務時間順" })).toBeChecked();
    await userEvent.click(body.getByRole("menuitemradio", { name: "固定" }));
    await waitFor(() => expect(readStaffOrder(canvasElement)).toEqual(SAVED_ORDER));
  },
};

const expectNoStaffSortInDisplaySettings = async (canvasElement: HTMLElement) => {
  const body = within(canvasElement.ownerDocument.body);
  await userEvent.click(await within(canvasElement).findByRole("button", { name: "表示設定" }));
  await expect(await body.findByRole("menuitemcheckbox", { name: "連絡事項を表示" })).toBeInTheDocument();
  await expect(body.queryByRole("menuitemradio", { name: "勤務時間順" })).not.toBeInTheDocument();
};

/** 日付選択の勤務には時刻がないため、「スタッフ並び替え」を出さない。 */
export const HiddenOnDateOnly: Story = {
  name: "Hidden On Date Only",
  args: { ...dateOnlyArgs, detailActions: { requestStaffSortModeChange: () => {} } },
  globals: desktopGlobals,
  play: async ({ canvasElement }) => expectNoStaffSortInDisplaySettings(canvasElement),
};

/**
 * 並び替えを受け付けない置き方（`requestStaffSortModeChange`を渡さない場合）では、「スタッフ並び替え」を出さない。
 * 閲覧だけの表は「表示設定」ごと出さないため、スタッフ向けの確定シフトのStoryで確かめる。
 */
export const HiddenWithoutHandler: Story = {
  name: "Hidden Without Handler",
  args: allPatternsArgs,
  globals: desktopGlobals,
  play: async ({ canvasElement }) => expectNoStaffSortInDisplaySettings(canvasElement),
};

// ==========================================
// 並べ替えたまま勤務を編集しても、編集が本人の行にだけ入ることを確かめる
// ==========================================
const hall: PositionType = { id: "hall", name: "ホール", color: "#60a5fa", isDefault: true };
const kitchen: PositionType = { id: "kitchen", name: "キッチン", color: "#fb923c", isDefault: false };
const EDIT_DATE = "2026-01-21";
const OTHER_DATE = "2026-01-22";
const editTimeRange: TimeRange = { start: 8, end: 22, unit: 30 };

const hallShift = (staffId: string, staffName: string, start: string, end: string): ShiftData => ({
  id: `edit-${staffId}`,
  staffId,
  staffName,
  date: EDIT_DATE,
  requestedTime: null,
  positions: [
    { id: `edit-seg-${staffId}`, positionId: hall.id, positionName: hall.name, color: hall.color, start, end },
  ],
});

// Aさん（10時から18時）、Bさん（希望だけ）、Cさん（未提出で13時から17時）、Dさん（9時から15時）、Eさん（未提出で勤務なし）。
const editableArgs = {
  ...sortableArgs,
  positions: [hall, kitchen],
  dates: [EDIT_DATE, OTHER_DATE],
  timeRange: editTimeRange,
  initialDetailMode: true,
  staffSortMode: "fixed",
  initialShifts: [
    { ...hallShift("staff1", "Aさん", "10:00", "18:00"), requestedTime: { start: "10:00", end: "18:00" } },
    {
      id: "edit-staff2",
      staffId: "staff2",
      staffName: "Bさん",
      date: EDIT_DATE,
      requestedTime: { start: "11:00", end: "19:00" },
      positions: [],
    },
    hallShift("staff3", "Cさん", "13:00", "17:00"),
    { ...hallShift("staff4", "Dさん", "09:00", "15:00"), requestedTime: { start: "09:00", end: "15:00" } },
  ],
} satisfies ShiftFormArgs;

/**
 * 編集した勤務を、保存するときに送る形（スタッフ、時間、ポジション、休憩）で画面に出すハーネス。
 * 並べ替えと編集を重ねたあとで、だれの勤務として保存されるかを確かめるために使う。
 */
const SavedAssignmentsHarness = (args: ShiftFormArgs) => {
  const [shifts, setShifts] = useState<ShiftData[]>(args.initialShifts);
  const assignments = buildAssignments(shifts, new Set(), { submissionPatternKind: "time" }).sort(
    (left, right) => left.staffId.localeCompare(right.staffId) || left.startTime.localeCompare(right.startTime),
  );
  return (
    <>
      <output aria-label="保存する勤務">{JSON.stringify(assignments)}</output>
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        <StaffSortHarness {...args} onShiftsChange={setShifts} />
      </div>
    </>
  );
};

const readSavedAssignments = (canvasElement: HTMLElement) =>
  JSON.parse(within(canvasElement).getByRole("status", { name: "保存する勤務" }).textContent ?? "[]");

const findStaffRow = async (canvasElement: HTMLElement, staffId: string) => {
  const selector = `[data-tour="shift-row-${staffId}"]`;
  await waitFor(() => expect(canvasElement.querySelector(selector)).not.toBeNull());
  return canvasElement.querySelector(selector) as HTMLElement;
};

/** 行の時間軸の上で、その時刻にあたる位置を返す。 */
const pointAt = (row: HTMLElement, time: string) => {
  const rect = (row.lastElementChild as HTMLElement).getBoundingClientRect();
  const hourWidth = (rect.width - TIME_AXIS_PADDING_PX * 2) / (editTimeRange.end - editTimeRange.start);
  const minutesFromStart = timeToMinutes(time) - editTimeRange.start * 60;
  return {
    clientX: rect.left + TIME_AXIS_PADDING_PX + (minutesFromStart / 60) * hourWidth,
    clientY: rect.top + rect.height / 2,
  };
};

// ドラッグの開始、移動、終了を分けて送る。ボタンを押している状態を引き継ぐため、同じ操作者で送る。
const dragOnRow = async (row: HTMLElement, from: string, to: string) => {
  const user = userEvent.setup();
  const target = row.lastElementChild as HTMLElement;
  await user.pointer({ keys: "[MouseLeft>]", target, coords: pointAt(row, from) });
  await user.pointer({ target, coords: pointAt(row, to) });
  await user.pointer({ keys: "[/MouseLeft]", target, coords: pointAt(row, to) });
};

const findDateChip = (canvasElement: HTMLElement, date: string) => {
  const chip = canvasElement.querySelector<HTMLElement>(`[data-date-chip="${date}"]`);
  if (!chip) throw new Error("date chip is missing");
  return chip;
};

/** PCの日付の列で、日付を選ぶ。 */
const selectDateOnDesktop = async (canvasElement: HTMLElement, date: string) => {
  const chip = findDateChip(canvasElement, date);
  await userEvent.click(chip);
  await waitFor(() => expect(chip).toHaveAttribute("aria-selected", "true"));
};

/**
 * スマートフォンで別の日を開いて、元の日へ戻る。
 * 別の日にはだれの勤務もないため、未提出のCさんのカードが「追加」になったことで切り替わりを確かめ、「編集」へ戻ったことで戻りを確かめる。
 */
const reopenDateOnMobile = async (canvasElement: HTMLElement) => {
  const canvas = within(canvasElement);
  await userEvent.click(findDateChip(canvasElement, OTHER_DATE));
  await canvas.findByRole("button", { name: "Cさんの勤務を追加" });
  await userEvent.click(findDateChip(canvasElement, EDIT_DATE));
  await canvas.findByRole("button", { name: "Cさんの勤務を編集" });
};

/**
 * 「勤務時間順」に並べたまま、休憩を足し、開始を早め、勤務のなかった人に別のポジションの勤務を入れる。
 * 編集している間は行が動かず、日付を開き直すと新しい勤務の時刻の順に並び直す。「固定」へ戻すと決めた並び順になる。
 * どの時点でも、編集は本人の行にだけ入り、隣の行の人の勤務は変わらない。
 */
export const EditsStayWithStaffAcrossSortOnDesktop: Story = {
  name: "Edits Stay With Staff Across Sort On Desktop",
  args: editableArgs,
  globals: desktopGlobals,
  render: (args) => <SavedAssignmentsHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(readStaffOrder(canvasElement)).toEqual(SAVED_ORDER));
    await selectStaffSortMode(canvasElement, "勤務時間順");
    await waitFor(() => expect(readStaffOrder(canvasElement)).toEqual(WORK_TIME_ORDER));

    // Dさん（1行目）の12時から13時を休憩にする。
    await dragOnRow(await findStaffRow(canvasElement, "staff4"), "12:00", "13:00");
    const menu = within(await within(document.body).findByRole("menu", { name: "12:00〜13:00のポジションと休憩" }));
    await userEvent.click(menu.getByRole("menuitemradio", { name: "休憩" }));
    await waitFor(() => expect(within(document.body).queryByRole("menu")).not.toBeInTheDocument());

    // Aさん（2行目）の開始を8時30分へ早める。
    const rowOfA = await findStaffRow(canvasElement, "staff1");
    await dragOnRow(rowOfA, "10:00", "08:30");
    await waitFor(() => expect(rowOfA).toHaveTextContent("08:30–18:00"));

    // Eさん（5行目、勤務なし）に、キッチンの11時から16時を入れる。
    const palette = within(await canvas.findByRole("radiogroup", { name: "ドラッグで設定する内容" }));
    await userEvent.click(palette.getByRole("radio", { name: "キッチン" }));
    const rowOfE = await findStaffRow(canvasElement, "staff5");
    await dragOnRow(rowOfE, "11:00", "16:00");
    await waitFor(() => expect(rowOfE).toHaveTextContent("11:00–16:00"));

    // 編集している間は、その日の行の並びを動かさない。
    await expect(readStaffOrder(canvasElement)).toEqual(WORK_TIME_ORDER);

    // 別の日を開いて戻ると、新しい勤務の時刻の順（Aさん8時30分、Dさん9時、Eさん11時、Cさん13時、Bさん）に並び直す。
    await selectDateOnDesktop(canvasElement, OTHER_DATE);
    await selectDateOnDesktop(canvasElement, EDIT_DATE);
    await waitFor(() => expect(readStaffOrder(canvasElement)).toEqual(["Aさん", "Dさん", "Eさん", "Cさん", "Bさん"]));

    // 「固定」へ戻すと、決めた並び順になる。
    await selectStaffSortMode(canvasElement, "固定");
    await waitFor(() => expect(readStaffOrder(canvasElement)).toEqual(SAVED_ORDER));

    // 保存する勤務は、編集した本人の分だけが変わっている。Bさんには勤務が入らず、Cさんは元のままである。
    await expect(readSavedAssignments(canvasElement)).toEqual([
      { staffId: "staff1", date: EDIT_DATE, startTime: "08:30", endTime: "18:00", positionId: hall.id },
      { staffId: "staff3", date: EDIT_DATE, startTime: "13:00", endTime: "17:00", positionId: hall.id },
      {
        staffId: "staff4",
        date: EDIT_DATE,
        startTime: "09:00",
        endTime: "15:00",
        positionId: hall.id,
        breaks: [{ startTime: "12:00", endTime: "13:00" }],
      },
      { staffId: "staff5", date: EDIT_DATE, startTime: "11:00", endTime: "16:00", positionId: kitchen.id },
    ]);
  },
};

// ==========================================
// スマートフォンで、見出しや「休み希望」のまとまりをまたいで編集しても、編集が本人にだけ入ることを確かめる
// ==========================================
const openEditSheet = async (canvasElement: HTMLElement, staffName: string, action: "追加" | "編集") => {
  await userEvent.click(await within(canvasElement).findByRole("button", { name: `${staffName}の勤務を${action}` }));
  return within(
    await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: new RegExp(`^${staffName}のシフト`) }),
  );
};

const selectTime = async (sheet: ReturnType<typeof within>, label: string, time: string) => {
  await userEvent.click(sheet.getByRole("combobox", { name: label }));
  await userEvent.click(await sheet.findByRole("option", { name: time }));
};

const submitEditSheet = async (canvasElement: HTMLElement, sheet: ReturnType<typeof within>) => {
  await userEvent.click(sheet.getByRole("button", { name: "変更する" }));
  await waitFor(() => expect(within(canvasElement.ownerDocument.body).queryAllByRole("dialog")).toHaveLength(0));
};

/**
 * スマートフォンの「勤務時間順」で、「未提出」の見出しにいるEさんに勤務と休憩を入れる。
 * 入れた直後は「出勤あり」の見出しの最後へ移り、日付を開き直すと「出勤あり」の時刻の順の位置へ移る。
 * 同じ見出しにいたほかの人の勤務は変わらない。
 */
export const EditsStayWithStaffAcrossSectionsOnMobile: Story = {
  name: "Edits Stay With Staff Across Sections On Mobile",
  args: editableArgs,
  globals: mobileGlobals,
  render: (args) => <SavedAssignmentsHarness {...args} />,
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(readStaffOrder(canvasElement)).toEqual(["Aさん", "Cさん", "Dさん", "Bさん", "Eさん"]));
    await selectStaffSortMode(canvasElement, "勤務時間順");
    await waitFor(() => expect(readStaffOrder(canvasElement)).toEqual(WORK_TIME_ORDER));

    // 「未提出」のEさんのカードから、キッチンの11時から16時と、13時から13時30分の休憩を入れる。
    const sheet = await openEditSheet(canvasElement, "Eさん", "追加");
    await selectTime(sheet, "勤務時間1の開始時間", "11:00");
    await selectTime(sheet, "勤務時間1の終了時間", "16:00");
    await userEvent.click(
      within(sheet.getByRole("radiogroup", { name: "勤務時間1のポジション" })).getByRole("radio", { name: "キッチン" }),
    );
    await userEvent.click(sheet.getByRole("button", { name: "休憩を追加" }));
    await selectTime(sheet, "休憩1の開始時間", "13:00");
    await selectTime(sheet, "休憩1の終了時間", "13:30");
    await submitEditSheet(canvasElement, sheet);

    // 入れた直後は、Eさんが「出勤あり」の見出しへ移る。見出しの中の並びは動かさないため、Cさん（13時）の後ろに出る。
    await waitFor(() => expect(readStaffOrder(canvasElement)).toEqual(["Dさん", "Aさん", "Cさん", "Eさん", "Bさん"]));

    // 別の日を開いて戻ると、Eさんは「出勤あり」のAさん（10時）とCさん（13時）の間へ移る。
    await reopenDateOnMobile(canvasElement);
    await waitFor(() => expect(readStaffOrder(canvasElement)).toEqual(["Dさん", "Aさん", "Eさん", "Cさん", "Bさん"]));

    // 保存する勤務は、Eさんの分だけが増えている。
    await expect(readSavedAssignments(canvasElement)).toEqual([
      { staffId: "staff1", date: EDIT_DATE, startTime: "10:00", endTime: "18:00", positionId: hall.id },
      { staffId: "staff3", date: EDIT_DATE, startTime: "13:00", endTime: "17:00", positionId: hall.id },
      { staffId: "staff4", date: EDIT_DATE, startTime: "09:00", endTime: "15:00", positionId: hall.id },
      {
        staffId: "staff5",
        date: EDIT_DATE,
        startTime: "11:00",
        endTime: "16:00",
        positionId: kitchen.id,
        breaks: [{ startTime: "13:00", endTime: "13:30" }],
      },
    ]);
  },
};

// 提出済みで、その日の希望も勤務もないFさんとGさんは、「休み希望」にたたまれる。
const restFoldEditableArgs = {
  ...editableArgs,
  staffs: [
    ...editableArgs.staffs,
    { id: "staff6", name: "Fさん", isSubmitted: true },
    { id: "staff7", name: "Gさん", isSubmitted: true },
  ],
} satisfies ShiftFormArgs;

/**
 * 「休み希望」を開いて、たたまれていたFさんに勤務とポジションを入れる。
 * 開いている間はまとまりから出さず、日付を開き直すと通常のカードへ移る。そのあとでポジションを変えても、Fさんの勤務だけが変わる。
 * 同じまとまりにいたGさんには、勤務が入らない。
 */
export const EditsStayWithStaffAcrossRestFoldOnMobile: Story = {
  name: "Edits Stay With Staff Across Rest Fold On Mobile",
  args: restFoldEditableArgs,
  globals: mobileGlobals,
  render: (args) => <SavedAssignmentsHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const findCard = (staffId: string) => canvasElement.querySelector(`[data-tour="shift-row-${staffId}"]`);

    // 「休み希望 2人」を開き、Fさんにホールの12時から15時を入れる。
    const toggle = await canvas.findByRole("button", { name: /^休み希望 2人/ });
    await expect(findCard("staff6")).toBeNull();
    await userEvent.click(toggle);
    await waitFor(() => expect(findCard("staff6")).not.toBeNull());
    const sheet = await openEditSheet(canvasElement, "Fさん", "追加");
    await selectTime(sheet, "勤務時間1の開始時間", "12:00");
    await selectTime(sheet, "勤務時間1の終了時間", "15:00");
    await userEvent.click(
      within(sheet.getByRole("radiogroup", { name: "勤務時間1のポジション" })).getByRole("radio", { name: "ホール" }),
    );
    await submitEditSheet(canvasElement, sheet);

    // 開いている間は、勤務を入れてもまとまりの人数を変えない。
    await expect(canvas.getByRole("button", { name: /^休み希望 2人/ })).toBeInTheDocument();

    // 別の日を開いて戻ると、Fさんは通常のカードへ移り、まとまりにはGさんだけが残る。
    await reopenDateOnMobile(canvasElement);
    await expect(await canvas.findByRole("button", { name: /^休み希望 1人/ })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await expect(findCard("staff6")).not.toBeNull();
    await expect(findCard("staff7")).toBeNull();

    // 通常のカードへ移ったFさんの、ポジションをキッチンへ変える。
    const movedSheet = await openEditSheet(canvasElement, "Fさん", "編集");
    await userEvent.click(
      within(movedSheet.getByRole("radiogroup", { name: "勤務時間1のポジション" })).getByRole("radio", {
        name: "キッチン",
      }),
    );
    await submitEditSheet(canvasElement, movedSheet);

    // 保存する勤務は、Fさんのキッチンの勤務だけが増えている。Gさんと、ほかの人の勤務は変わらない。
    await expect(readSavedAssignments(canvasElement)).toEqual([
      { staffId: "staff1", date: EDIT_DATE, startTime: "10:00", endTime: "18:00", positionId: hall.id },
      { staffId: "staff3", date: EDIT_DATE, startTime: "13:00", endTime: "17:00", positionId: hall.id },
      { staffId: "staff4", date: EDIT_DATE, startTime: "09:00", endTime: "15:00", positionId: hall.id },
      { staffId: "staff6", date: EDIT_DATE, startTime: "12:00", endTime: "15:00", positionId: kitchen.id },
    ]);
  },
};
