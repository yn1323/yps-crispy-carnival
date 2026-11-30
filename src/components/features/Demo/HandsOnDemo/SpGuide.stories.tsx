import { Box, Flex, Text } from "@chakra-ui/react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { BoardNotice } from "./BoardNotice";
import { SpGuide } from "./SpGuide";
import { SATO_STAFF_ID, SATO_STAFF_NAME } from "./scenario";
import { HANDS_ON_SP_GUIDE_STEPS, HANDS_ON_SP_TODO_COUNT } from "./tourSteps";

const meta = {
  title: "Features/Demo/HandsOnDemo/SpGuide",
  component: SpGuide,
  args: {
    step: HANDS_ON_SP_GUIDE_STEPS.simple[0],
    todoCount: HANDS_ON_SP_TODO_COUNT.simple,
    dims: true,
    notice: null,
    onNext: () => {},
  },
  parameters: { layout: "fullscreen" },
  tags: ["vrt-mobile2"],
  globals: {
    viewport: { value: "mobile2", isRotated: false },
  },
  // 照らす場所として、佐藤さんのカードの代わりを置く。
  render: (args) => (
    <Box p={4} bg="gray.50" minH="100dvh">
      <Flex
        data-tour={`shift-row-${SATO_STAFF_ID}`}
        direction="column"
        gap={2}
        mt="320px"
        p={3}
        bg="white"
        borderWidth="1px"
        borderColor="gray.200"
        borderRadius="md"
      >
        <Text textStyle="sm" fontWeight="bold">
          {SATO_STAFF_NAME}
        </Text>
        <Box h={5} borderWidth="1px" borderStyle="dashed" borderColor="gray.400" borderRadius="sm" />
      </Flex>
      <SpGuide {...args} />
    </Box>
  ),
} satisfies Meta<typeof SpGuide>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 読むだけの手順。「次へ」で進める。 */
export const ReadStep: Story = {};

/** 操作で進む手順。ボタンを置かず、やることの何番目かを出す。 */
export const ActionStep: Story = {
  args: { step: HANDS_ON_SP_GUIDE_STEPS.simple[1] },
};

/** 佐藤さんの勤務を入れて、次の手順へ進んだとき。褒める知らせを、案内のすぐ上に出す。 */
export const PraiseNotice: Story = {
  args: { step: HANDS_ON_SP_GUIDE_STEPS.simple[4], notice: <BoardNotice leaving={false} /> },
};
