import { Box, Container, Flex, Heading, Icon, Image, SimpleGrid, Stack, Text, VStack } from "@chakra-ui/react";
import { LuBird, LuCheck } from "react-icons/lu";
import confirmedShiftNoticeImage from "@/src/assets/screens/confirmed-shift-notice.webp";
import shiftBoardSpImage from "@/src/assets/screens/shift-board-sp.webp";
import staffRequestNoticeImage from "@/src/assets/screens/staff-request-notice.webp";
import { LANDING_HEADER_SCROLL_MARGIN_TOP } from "../constants";
import { SectionHeading } from "../SectionHeading";

type Step = {
  title: string;
  automations: string[];
  imageSrc: string;
  imageAlt: string;
};

// 担当者の操作と、シフトリが代わりに行う連絡を分けて見せる。
const steps: Step[] = [
  {
    title: "シフトを募集する",
    automations: ["LINE、メールで提出を依頼", "未提出者には自動で催促"],
    imageSrc: staffRequestNoticeImage,
    imageAlt: "スタッフのスマートフォンに届いた、希望シフトの提出のお願い",
  },
  {
    title: "シフトを組む",
    automations: ["スタッフの希望を見やすく表示", "希望からシフトを自動作成"],
    imageSrc: shiftBoardSpImage,
    imageAlt: "スマートフォンのシフト表で、1日分のスタッフの勤務を割り当てる画面",
  },
  {
    title: "シフトを確定する",
    automations: ["確定シフトが一人ひとりに届く", "勤務が変わった人にだけお知らせ"],
    imageSrc: confirmedShiftNoticeImage,
    imageAlt: "スタッフのスマートフォンに届いた、確定シフトのお知らせ",
  },
];

export const HowItWorksSection = () => (
  <Box
    as="section"
    id="how-it-works"
    bg="white"
    py={{ base: 14, md: 20 }}
    scrollMarginTop={LANDING_HEADER_SCROLL_MARGIN_TOP}
  >
    <Container maxW="7xl">
      <VStack gap={3} textAlign="center">
        <SectionHeading phrases={["3ステップで", "シフトを作成"]} textAlign="center" />
        <Text color="gray.700" fontSize={{ base: "sm", md: "md" }} fontWeight="semibold" lineHeight="1.8">
          スタッフへの連絡も自動で
        </Text>
      </VStack>

      <SimpleGrid as="ol" columns={{ base: 1, lg: 3 }} gap={6} mt={{ base: 8, md: 10 }} listStyleType="none" p={0}>
        {steps.map((step, index) => (
          <StepCard key={step.title} number={index + 1} step={step} />
        ))}
      </SimpleGrid>
    </Container>
  </Box>
);

const StepCard = ({ number, step }: { number: number; step: Step }) => (
  <Flex
    as="li"
    direction="column"
    bg="white"
    borderWidth="1px"
    borderColor="gray.200"
    borderRadius="2xl"
    overflow="hidden"
  >
    {/* スマホ画面は上部だけを切り抜いた素材のため、枠の下端で画面を切って見せる。 */}
    <Flex align="flex-start" justify="center" h={{ base: "220px", md: "250px" }} bg="#eaf8f6" pt={6} overflow="hidden">
      <Image
        src={step.imageSrc}
        alt={step.imageAlt}
        w={{ base: "210px", md: "230px" }}
        objectFit="contain"
        loading="lazy"
        decoding="async"
      />
    </Flex>

    <Flex direction="column" flex="1" gap={3} p={{ base: 5, md: 6 }}>
      <Text color="teal.700" fontSize="sm" fontWeight="bold" lineHeight="1.4" textAlign="center">
        STEP {number}
      </Text>
      <Heading
        as="h3"
        color="gray.950"
        fontSize={{ base: "xl", md: "2xl" }}
        lineHeight="1.4"
        letterSpacing="0"
        textAlign="center"
      >
        {step.title}
      </Heading>

      <Box mt="auto">
        <Flex align="center" justify="center" gap={1.5} color="teal.700" fontSize="xs" fontWeight="bold">
          <Icon as={LuBird} boxSize={4} aria-hidden />
          シフトリにおまかせ！
        </Flex>
        {/* 行ごとに中央へ寄せるとチェックの位置がずれるため、一覧の塊を中央に置き、行頭はそろえる。 */}
        <Stack as="ul" gap={2} mt={2} mx="auto" w="fit-content" listStyleType="none" p={0}>
          {step.automations.map((automation) => (
            <Flex as="li" key={automation} align="flex-start" gap={2} color="gray.900" fontSize="sm" lineHeight="1.6">
              <Icon as={LuCheck} boxSize={4} mt={0.5} color="teal.600" flexShrink={0} aria-hidden />
              <Text as="span" fontWeight="semibold">
                {automation}
              </Text>
            </Flex>
          ))}
        </Stack>
      </Box>
    </Flex>
  </Flex>
);
