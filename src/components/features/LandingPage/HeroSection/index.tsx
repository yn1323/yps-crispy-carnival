import { Box, Container, Flex, Grid, Heading, Icon, SimpleGrid, Stack, Text, VStack } from "@chakra-ui/react";
import type { IconType } from "react-icons";
import { LuBellRing, LuMail, LuSendHorizontal, LuSmartphone, LuSparkles } from "react-icons/lu";
import { ProductHeroVisual } from "@/src/components/shared/ProductHeroVisual";
import { TrialReassurance } from "@/src/components/shared/TrialReassurance";
import { DemoButton } from "../DemoButton";
import { SignupButton } from "../SignupButton";

// 検索から来た人が最初に気にする「スタッフの負担」「自動になる連絡」「シフトを作る手間」を、毎月の流れの順に並べる。
const heroBenefits: Array<{ icon: IconType; label: string }> = [
  { icon: LuSmartphone, label: "アプリ不要で提出" },
  { icon: LuMail, label: "LINEなしでも使える" },
  { icon: LuBellRing, label: "未提出者へ自動催促" },
  { icon: LuSparkles, label: "自動作成とAI手直し" },
  { icon: LuSendHorizontal, label: "確定も自動で共有" },
];

export const HeroSection = () => (
  <Box as="section" bg="white" color="gray.950" overflow="hidden">
    <Container maxW="7xl" pt={{ base: 2, md: 6 }} pb={{ base: 8, md: 12 }}>
      <Grid
        templateColumns={{ base: "1fr", lg: "0.9fr 1.1fr" }}
        gap={{ base: 7, xl: 14 }}
        alignItems="center"
        pt={{ base: 6, lg: 8 }}
      >
        <VStack
          align={{ base: "center", lg: "start" }}
          gap={{ base: 5, md: 7 }}
          textAlign={{ base: "center", lg: "start" }}
        >
          <VStack align={{ base: "center", lg: "start" }} gap={{ base: 4, md: 5 }}>
            <Text color="teal.700" fontSize={{ base: "sm", md: "md" }} fontWeight="bold" lineHeight="1.6">
              らくらくシフト管理
            </Text>
            <Heading
              as="h1"
              fontSize={{ base: "2xl", sm: "3xl", xl: "4xl" }}
              lineHeight={{ base: "1.4", md: "1.25" }}
              letterSpacing="0"
            >
              {/* 文節の途中で折り返さないよう、1行目を文節ごとのinline-blockにする。 */}
              <Box as="span" display="inline-block">
                LINEで集めた
              </Box>
              <Box as="span" display="inline-block">
                希望シフトを
              </Box>
              <Box as="span" display="block" color="teal.600">
                そのままシフトに
              </Box>
            </Heading>

            <Text
              maxW="560px"
              color="gray.800"
              fontSize={{ base: "md", md: "lg" }}
              lineHeight="1.9"
              fontWeight="semibold"
            >
              シフトも自動で作成
            </Text>
          </VStack>

          <VStack align={{ base: "center", lg: "start" }} gap={3} w={{ base: "full", md: "auto" }}>
            <Stack
              direction={{ base: "column", md: "row" }}
              align={{ base: "stretch", md: "center", lg: "flex-start" }}
              justify={{ base: "center", lg: "flex-start" }}
              gap={4}
              w={{ base: "full", md: "auto" }}
            >
              <SignupButton measurementCtaId="hero_signup" />
              {/* 使い方を確かめたい人には、読むより早く伝わる体験デモを出す。基本の使い方は下部の登録sectionから開ける。 */}
              <DemoButton measurementCtaId="hero_demo" />
            </Stack>
            <TrialReassurance />
          </VStack>
        </VStack>

        <ProductHeroVisual
          maxW={{ base: "640px", md: "760px", lg: "none" }}
          minH={{ base: "360px", md: "500px", lg: "420px", xl: "520px" }}
          mx={{ base: "auto", lg: 0 }}
        />
      </Grid>

      <SimpleGrid
        columns={{ base: 2, lg: 5 }}
        gap={{ base: 3, md: 4, lg: 5 }}
        mt={10}
        pt={7}
        borderTopWidth="1px"
        borderColor="gray.100"
      >
        {heroBenefits.map((benefit) => (
          <HeroBenefit key={benefit.label} {...benefit} />
        ))}
      </SimpleGrid>
    </Container>
  </Box>
);

const HeroBenefit = ({ icon, label }: { icon: IconType; label: string }) => (
  <Flex
    align="center"
    justify={{ base: "flex-start", md: "center" }}
    gap={{ base: 2, sm: 3 }}
    minH={{ base: "32px", md: "48px" }}
    w="full"
    px={{ base: 1, sm: 5, md: 0 }}
    color="gray.800"
  >
    <Icon as={icon} boxSize={6} color="teal.600" flexShrink={0} />
    <Text fontSize={{ base: "xs", sm: "sm" }} fontWeight="bold" lineHeight="1.5">
      {label}
    </Text>
  </Flex>
);
