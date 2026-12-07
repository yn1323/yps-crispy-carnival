import type { Meta, StoryObj } from "@storybook/react-vite";
import { ShiftForm } from "../..";
import { fullscreenParameters, mobileGlobals, shiftFormDecorators } from "../../stories/shared";
import { timeDetailArgs } from "../detailStoryFixtures";

const meta = {
  title: "Features/Shift/ShiftForm/Time/SP/Overview Detail",
  component: ShiftForm,
  tags: ["vrt-mobile2"],
  parameters: fullscreenParameters,
  decorators: shiftFormDecorators,
} satisfies Meta<typeof ShiftForm>;

export default meta;
type Story = StoryObj<typeof meta>;

const overviewArgs = { ...timeDetailArgs, initialViewMode: "overview" as const };

/** 名前の横に熟練度、下の行にポジションを出す。休憩の印は出さない。 */
export const Detail: Story = {
  args: overviewArgs,
  globals: mobileGlobals,
};

/** スタッフ向けの確定シフトでは、ポジションと休憩の印を出す。 */
export const DetailReadOnly: Story = {
  name: "Detail Read Only",
  args: { ...overviewArgs, isReadOnly: true, displayMode: "confirmed", onDetailModeChange: undefined },
  globals: mobileGlobals,
};
