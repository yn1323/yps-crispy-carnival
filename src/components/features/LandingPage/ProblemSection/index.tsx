import { Box, Container, Flex, Grid, Icon, Image, Stack, Text, VStack } from "@chakra-ui/react";
import type { IconType } from "react-icons";
import { LuArrowDown, LuFileSpreadsheet, LuImage, LuMessagesSquare, LuUserX } from "react-icons/lu";
import { SectionHeading } from "../SectionHeading";
import backofficeShiftChaosImage from "./backoffice-shift-chaos.webp";

// 以降のsectionが「募集・催促・作成・共有」の順に解決策を示すため、課題も同じ4つの仕事で並べる。
const problems: Array<{ icon: IconType; title: string; body: string }> = [
  {
    icon: LuMessagesSquare,
    title: "希望シフトがトークに流れる",
    body: "会話に埋もれてしまう",
  },
  {
    icon: LuUserX,
    title: "提出済みか分からない",
    body: "一人ずつ確認が必要",
  },
  {
    icon: LuFileSpreadsheet,
    title: "Excelへの転記に時間がかかる",
    body: "書き写すのに手間がかかり、ミスも起きる",
  },
  {
    icon: LuImage,
    title: "変更のたびに連絡している",
    body: "シフト表を撮影してグループに送る",
  },
];

export const ProblemSection = () => (
  <Box as="section" bg="#fbfefe" borderTopWidth="1px" borderColor="gray.100" py={{ base: 14, md: 20 }}>
    <Container maxW="7xl">
      <SectionHeading phrases={["シフト作成で", "困っていませんか？"]} textAlign="center" />

      <Grid
        templateColumns={{ base: "minmax(0, 1fr)", lg: "minmax(0, 1fr) minmax(0, 1fr)" }}
        gap={{ base: 8, lg: 12 }}
        alignItems="center"
        mt={{ base: 8, md: 10 }}
      >
        <Image
          src={backofficeShiftChaosImage}
          alt="バックヤードの机で、スマートフォンのメッセージや紙の希望メモに追われる店長のイラスト"
          w="full"
          maxW={{ base: "520px", lg: "none" }}
          mx="auto"
          aspectRatio={3 / 2}
          objectFit="contain"
          loading="lazy"
          decoding="async"
        />

        <Stack as="ul" gap={3} listStyleType="none" p={0}>
          {problems.map((problem) => (
            <Flex
              as="li"
              key={problem.title}
              align="flex-start"
              gap={4}
              bg="white"
              borderWidth="1px"
              borderColor="gray.200"
              borderRadius="lg"
              px={{ base: 4, md: 5 }}
              py={4}
            >
              <Flex
                align="center"
                justify="center"
                flexShrink={0}
                boxSize={10}
                bg="orange.50"
                color="orange.600"
                borderRadius="full"
              >
                <Icon as={problem.icon} boxSize={5} aria-hidden />
              </Flex>
              <Box minW={0}>
                <Text as="h3" color="gray.950" fontSize="md" fontWeight="bold" lineHeight="1.55">
                  {problem.title}
                </Text>
                <Text mt={1} color="gray.700" fontSize="sm" lineHeight="1.8">
                  {problem.body}
                </Text>
              </Box>
            </Flex>
          ))}
        </Stack>
      </Grid>

      <VStack gap={2} mt={{ base: 10, md: 12 }} color="teal.700">
        <Text fontSize={{ base: "lg", md: "xl" }} fontWeight="bold" textAlign="center" lineHeight="1.6">
          {["シフトリで", "解決できます"].map((phrase) => (
            <Box key={phrase} as="span" display="inline-block">
              {phrase}
            </Box>
          ))}
        </Text>
        <Icon as={LuArrowDown} boxSize={7} aria-hidden />
      </VStack>
    </Container>
  </Box>
);
