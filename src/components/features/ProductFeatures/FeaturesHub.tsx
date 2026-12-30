import {
  Box,
  Container,
  Flex,
  Grid,
  Heading,
  Icon,
  Image,
  Link,
  LinkBox,
  LinkOverlay,
  SimpleGrid,
  Stack,
  Text,
  VStack,
} from "@chakra-ui/react";
import type { ReactNode } from "react";
import { LuArrowRight, LuCheck, LuChevronRight, LuMinus, LuUsers } from "react-icons/lu";
import { ProductHeroVisual } from "@/src/components/shared/ProductHeroVisual";
import { TrialReassurance } from "@/src/components/shared/TrialReassurance";
import { PublicPageLayout } from "@/src/components/templates/PublicPageLayout";
import { FeatureBreadcrumbs } from "./FeatureBreadcrumbs";
import { FeatureSignupButton } from "./FeatureSignupCta";
import { FeatureVideoAndCta } from "./FeatureVideoAndCta";
import { getProductFeature, type ProductFeature } from "./productFeatureContent";
import type { ProductFeatureSlug } from "./productFeatureRoutes";
import { SentenceLines } from "./SentenceLines";

/** TOPの「3ステップでシフトを作成」と同じ3ステップで分け、店舗とスタッフの管理は流れの外に置く。 */
const FEATURE_GROUPS: ReadonlyArray<{ step?: number; title: string; slugs: readonly ProductFeatureSlug[] }> = [
  { step: 1, title: "シフトを募集する", slugs: ["shift-request-collection", "submission-reminder"] },
  { step: 2, title: "シフトを組む", slugs: ["shift-schedule", "shift-auto-creation"] },
  { step: 3, title: "シフトを確定する", slugs: ["shift-sharing"] },
  { title: "店舗とスタッフの管理", slugs: ["multi-store"] },
];

const LAST_STEP = Math.max(...FEATURE_GROUPS.map((group) => group.step ?? 0));

const unsupportedFeatures = ["出勤・退勤の打刻などの勤怠管理", "給与計算"];

export function FeaturesHub() {
  return (
    <PublicPageLayout color="gray.950">
      {/* 右の画像の背景は画面の端まで伸ばすため、はみ出した分はsectionで切る。 */}
      <Box as="section" bg="white" pt={{ base: 4, md: 6 }} pb={{ base: 10, md: 16 }} overflow="hidden">
        <Container maxW="6xl">
          <FeatureBreadcrumbs items={[{ label: "シフトリ", href: "/" }, { label: "機能一覧" }]} />
          <Grid
            templateColumns={{ base: "minmax(0, 1fr)", lg: "minmax(0, 5fr) minmax(0, 6fr)" }}
            gap={{ base: 7, lg: 14 }}
            alignItems="center"
            mt={{ base: 7, lg: 8 }}
          >
            <VStack
              align={{ base: "center", lg: "start" }}
              gap={{ base: 4, md: 5 }}
              textAlign={{ base: "center", lg: "start" }}
            >
              <Heading
                as="h1"
                display="flex"
                alignItems="center"
                gap={3}
                fontSize={{ base: "3xl", md: "4xl", xl: "5xl" }}
                lineHeight="1.35"
                letterSpacing="0"
              >
                {/* 見出しの文に「シフトリ」があるため、ロゴは読み上げない。 */}
                <Image src="/logo192.webp" alt="" boxSize={{ base: 9, md: 11, xl: 12 }} flexShrink={0} />
                シフトリの機能
              </Heading>
              <Text color="gray.800" fontSize={{ base: "md", md: "lg" }} lineHeight="1.9" fontWeight="semibold">
                <SentenceLines text="シフト作成に使う機能をまとめました。" />
              </Text>
              <VStack align={{ base: "center", lg: "start" }} gap={3} w={{ base: "full", md: "auto" }} pt={2}>
                <FeatureSignupButton position="hero" />
                <TrialReassurance justify={{ base: "center", lg: "flex-start" }} />
              </VStack>
            </VStack>
            <ProductHeroVisual
              // TOPより本文の幅が狭いため、背景の面を画面の端まで伸ばす。
              backgroundInsetInlineEnd="-50vw"
              maxW={{ base: "640px", lg: "none" }}
              minH={{ base: "360px", md: "460px", lg: "400px", xl: "460px" }}
              mx={{ base: "auto", lg: 0 }}
            />
          </Grid>
        </Container>
      </Box>

      <Box as="section" bg="gray.50" py={{ base: 10, md: 16 }}>
        <Container maxW="6xl">
          {FEATURE_GROUPS.map((group) => (
            <FeatureGroup
              key={group.title}
              step={group.step}
              title={group.title}
              features={group.slugs
                .map((slug) => getProductFeature(slug))
                .filter((feature): feature is ProductFeature => feature !== undefined)}
            />
          ))}
        </Container>
      </Box>

      <Box as="section" bg="#fbfefe" pt={{ base: 12, md: 16 }} pb={{ base: 8, md: 10 }}>
        <Container maxW="6xl">
          <SimpleGrid columns={{ base: 1, md: 2 }} gap={{ base: 4, md: 6 }}>
            <InfoPanel title="シフトリにない機能">
              <Stack as="ul" gap={2} listStyleType="none" p={0}>
                {unsupportedFeatures.map((item) => (
                  <Flex as="li" key={item} align="center" gap={2} color="gray.800" fontSize="sm" fontWeight="semibold">
                    <Icon as={LuMinus} boxSize={4} color="gray.500" flexShrink={0} aria-hidden />
                    {item}
                  </Flex>
                ))}
              </Stack>
              <Text color="gray.700" fontSize="sm" lineHeight="1.8">
                <SentenceLines text="シフト表はPDF・Excel・CSVで保存できます。Excelで保存した表は、あとから編集できます。" />
              </Text>
            </InfoPanel>
            <InfoPanel title="料金プランと機能">
              <Text color="gray.700" fontSize="sm" lineHeight="1.8">
                <SentenceLines text="どのプランでも同じ機能を使えます。プランによって、料金と利用人数・店舗数・管理者数の上限が異なります。" />
              </Text>
              <Link
                href="/#pricing"
                color="teal.700"
                fontSize="sm"
                fontWeight="bold"
                display="inline-flex"
                alignItems="center"
                gap={2}
              >
                料金プランを見る
                <Icon as={LuArrowRight} boxSize={4} aria-hidden />
              </Link>
            </InfoPanel>
          </SimpleGrid>
          <Flex justify="center" mt={{ base: 8, md: 10 }}>
            <Link href="/help" color="teal.700" fontWeight="bold" display="inline-flex" alignItems="center" gap={1}>
              ヘルプ・使い方を見る
              <Icon as={LuChevronRight} boxSize={4} aria-hidden />
            </Link>
          </Flex>
        </Container>
      </Box>

      <FeatureVideoAndCta signupCtaId="feature_bottom_signup" helpCtaId="feature_bottom_help" />
    </PublicPageLayout>
  );
}

/**
 * PCでは番号から次の番号まで縦の線を引き、3ステップが続いていることを見せる。
 * スマホでは幅を機能の枠に使うため、線は出さない。
 */
function FeatureGroup({ step, title, features }: { step?: number; title: string; features: ProductFeature[] }) {
  const isStep = step !== undefined;
  const continues = isStep && step < LAST_STEP;

  return (
    <Grid
      templateColumns={{ base: "auto minmax(0, 1fr)", md: "56px minmax(0, 1fr)" }}
      columnGap={{ base: 3, md: 6 }}
      rowGap={{ base: 4, md: 5 }}
      alignItems="center"
      // 流れの外の機能は、線で区切って3ステップと分ける。
      {...(isStep
        ? {}
        : { mt: { base: 2, md: 4 }, pt: { base: 8, md: 14 }, borderTopWidth: "1px", borderColor: "gray.200" })}
    >
      <Flex
        align="center"
        justify="center"
        boxSize={{ base: 11, md: 14 }}
        bg="teal.600"
        color="white"
        borderRadius="full"
        fontSize={{ base: "xl", md: "2xl" }}
        fontWeight="bold"
        aria-hidden
      >
        {isStep ? step : <Icon as={LuUsers} boxSize={{ base: 5, md: 6 }} />}
      </Flex>
      <Box minW={0}>
        {isStep && (
          <Text color="teal.700" fontSize={{ base: "xs", md: "sm" }} fontWeight="bold" lineHeight="1.3">
            STEP {step}
          </Text>
        )}
        <Heading as="h2" fontSize={{ base: "xl", md: "2xl" }} lineHeight="1.4" letterSpacing="0">
          {title}
        </Heading>
      </Box>
      <Box
        display={{ base: "none", md: "block" }}
        alignSelf="stretch"
        justifySelf="center"
        w="2px"
        bg={continues ? "gray.300" : "transparent"}
        aria-hidden
      />
      <VStack
        align="stretch"
        gap={{ base: 4, md: 5 }}
        gridColumn={{ base: "1 / -1", md: "2" }}
        pb={isStep ? { base: 8, md: 14 } : 0}
      >
        {features.map((feature) => (
          <FeatureRow key={feature.slug} feature={feature} />
        ))}
      </VStack>
    </Grid>
  );
}

/** 機能1つを横長の枠で見せる。右のイラストは各機能ページの最初の画面と同じものを使う。 */
function FeatureRow({ feature }: { feature: ProductFeature }) {
  return (
    <LinkBox
      as="article"
      display="grid"
      gridTemplateAreas={{ base: `"image" "text"`, lg: `"text image"` }}
      gridTemplateColumns={{ base: "minmax(0, 1fr)", lg: "minmax(0, 1fr) 340px" }}
      bg="white"
      borderWidth="1px"
      borderColor="gray.200"
      borderRadius="2xl"
      overflow="hidden"
      transition="border-color 0.2s ease, box-shadow 0.2s ease"
      _hover={{ borderColor: "gray.300", boxShadow: "0 16px 34px rgba(15, 23, 42, 0.08)" }}
    >
      <Flex
        direction="column"
        align="flex-start"
        gap={{ base: 3.5, md: 4.5 }}
        gridArea="text"
        p={{ base: 5, md: 8 }}
        pb={{ base: 4, md: 6 }}
      >
        <Flex align="flex-start" gap={{ base: 3, md: 3.5 }}>
          <Flex
            align="center"
            justify="center"
            flexShrink={0}
            boxSize={{ base: 11, md: 12 }}
            bg="teal.50"
            color="teal.700"
            borderRadius="full"
          >
            <Icon as={feature.icon} boxSize={{ base: 5, md: 6 }} aria-hidden />
          </Flex>
          <Box minW={0}>
            <Heading
              as="h3"
              wordBreak="auto-phrase"
              color="gray.950"
              fontSize={{ base: "lg", md: "xl" }}
              lineHeight="1.5"
            >
              <LinkOverlay href={feature.href}>{feature.name}</LinkOverlay>
            </Heading>
            <Text color="gray.700" fontSize="sm" lineHeight="1.8">
              {feature.summary}
            </Text>
          </Box>
        </Flex>
        {/* できることの見出しは16字前後あるため、スマホでは1列にして1行に収める。 */}
        <SimpleGrid
          as="ul"
          columns={{ base: 1, md: 2 }}
          columnGap={5}
          rowGap={2}
          w="full"
          pt={{ base: 3.5, lg: 0 }}
          borderTopWidth={{ base: "1px", lg: 0 }}
          borderColor="gray.100"
          listStyleType="none"
          aria-label={`${feature.name}でできること`}
        >
          {feature.capabilities.map((capability) => (
            <Flex
              as="li"
              key={capability.title}
              align="flex-start"
              gap={2}
              color="gray.900"
              fontSize="sm"
              lineHeight="1.6"
            >
              <Icon as={LuCheck} boxSize={4} mt={0.5} color="teal.600" flexShrink={0} aria-hidden />
              {capability.title}
            </Flex>
          ))}
        </SimpleGrid>
        <Flex align="center" alignSelf="flex-end" gap={1.5} mt="auto" color="teal.700" fontSize="sm" fontWeight="bold">
          詳しく見る
          <Icon as={LuArrowRight} boxSize={4} aria-hidden />
        </Flex>
      </Flex>
      {/* 機能の名前がすぐ横にあるため、イラストは読み上げない。 */}
      <Image
        src={feature.illustration.src}
        alt=""
        gridArea="image"
        alignSelf="center"
        w="full"
        h={{ base: "168px", md: "200px", lg: "auto" }}
        aspectRatio={{ lg: 3 / 2 }}
        objectFit="contain"
        px={{ base: 4, lg: 5 }}
        py={{ base: 2, lg: 3 }}
        loading="lazy"
        decoding="async"
      />
    </LinkBox>
  );
}

function InfoPanel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Stack gap={4} bg="white" borderWidth="1px" borderColor="gray.200" borderRadius="xl" p={{ base: 5, md: 7 }}>
      <Heading as="h2" fontSize={{ base: "lg", md: "xl" }} lineHeight="1.5">
        {title}
      </Heading>
      {children}
    </Stack>
  );
}
