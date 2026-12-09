import {
  Accordion,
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
import { LuArrowLeft, LuArrowRight, LuBird, LuCheck, LuCircleAlert } from "react-icons/lu";
import { articleMetas } from "@/src/components/features/ArticleSite/articleMeta";
import { TrialReassurance } from "@/src/components/shared/TrialReassurance";
import { PublicPageLayout } from "@/src/components/templates/PublicPageLayout";
import { Empty } from "@/src/components/ui/Empty";
import { FeatureBreadcrumbs } from "./FeatureBreadcrumbs";
import { FeatureDemoButton, FeatureDemoCard, FeatureSignupButton } from "./FeatureSignupCta";
import { FeatureVideoAndCta } from "./FeatureVideoAndCta";
import {
  getProductFeature,
  type ProductFeature,
  type ProductFeatureCapability,
  type ProductFeatureChange,
  type ProductFeatureFaq,
  type ProductFeatureLink,
  type ProductFeatureScreen,
} from "./productFeatureContent";
import { PRODUCT_FEATURES_HREF } from "./productFeatureRoutes";
import { PhraseLines, SentenceLines } from "./SentenceLines";

export function FeatureDetail({ slug }: { slug: string }) {
  const feature = getProductFeature(slug);
  if (!feature) return <FeatureNotFound />;

  return <FeatureDetailView feature={feature} />;
}

function FeatureDetailView({ feature }: { feature: ProductFeature }) {
  const otherCapabilities = feature.capabilities.filter((capability) => !capability.inChanges);
  const relatedFeatures = feature.related
    .map((slug) => getProductFeature(slug))
    .filter((related): related is ProductFeature => related !== undefined);
  const articleLinks: ProductFeatureLink[] = feature.articleSlugs.flatMap((slug) => {
    const article = articleMetas.find((meta) => meta.slug === slug);
    return article ? [{ href: article.canonicalPath, label: article.title }] : [];
  });

  return (
    <PublicPageLayout color="gray.950">
      <Box as="section" bg="white" pt={{ base: 4, md: 6 }} pb={{ base: 10, md: 16 }}>
        <Container maxW="6xl">
          <FeatureBreadcrumbs
            items={[
              { label: "シフトリ", href: "/" },
              { label: "機能一覧", href: PRODUCT_FEATURES_HREF },
              { label: feature.name },
            ]}
          />
          <Grid
            templateColumns={{ base: "minmax(0, 1fr)", lg: "minmax(0, 1fr) minmax(0, 1fr)" }}
            gap={{ base: 6, lg: 12 }}
            alignItems="center"
            mt={{ base: 5, md: 8 }}
          >
            {/* 1列で表示する幅では、イラストと中心をそろえるため中央寄せにする。 */}
            <VStack
              align={{ base: "center", lg: "start" }}
              textAlign={{ base: "center", lg: "start" }}
              gap={{ base: 4, md: 5 }}
            >
              <Flex align="center" gap={2} color="teal.700" fontSize="sm" fontWeight="bold">
                <Flex align="center" justify="center" boxSize={8} bg="teal.50" borderRadius="full">
                  <Icon as={feature.icon} boxSize={4} aria-hidden />
                </Flex>
                {feature.name}
              </Flex>
              <Heading
                as="h1"
                wordBreak="auto-phrase"
                fontSize={{ base: "2xl", sm: "3xl", xl: "4xl" }}
                lineHeight="1.35"
                letterSpacing="0"
                textWrap="balance"
              >
                <PhraseLines phrases={feature.heading} />
              </Heading>
              {feature.lead && (
                <Text color="gray.800" fontSize={{ base: "md", md: "lg" }} lineHeight="1.9" fontWeight="semibold">
                  <SentenceLines text={feature.lead} />
                </Text>
              )}
              <VStack align={{ base: "stretch", md: "center", lg: "start" }} gap={3} w="full" pt={2}>
                <Stack
                  direction={{ base: "column", md: "row" }}
                  gap={{ base: 3, md: 4 }}
                  w={{ base: "full", md: "auto" }}
                >
                  <FeatureSignupButton position="hero" />
                  {feature.demo && <FeatureDemoButton href={feature.demo.href} position="hero" />}
                </Stack>
                <TrialReassurance justify={{ base: "center", lg: "flex-start" }} />
              </VStack>
            </VStack>
            <Image
              src={feature.illustration.src}
              alt={feature.illustration.alt}
              w="full"
              aspectRatio={3 / 2}
              objectFit="contain"
              fetchPriority="high"
              decoding="async"
            />
          </Grid>
        </Container>
      </Box>

      {/* 検索から来た人が最初に知りたい「自分の困りごとが解決するか」に、最初の画面のすぐ下で答える。 */}
      <Box as="section" bg="gray.50" py={{ base: 11, md: 16 }}>
        <Container maxW="6xl">
          <SectionTitle textAlign="center">シフトリで変わること</SectionTitle>
          <VStack align="stretch" gap={5} mt={{ base: 6, md: 9 }}>
            {feature.changes.map((change) => (
              <ChangeRow key={change.title} change={change} />
            ))}
          </VStack>
        </Container>
      </Box>

      {(otherCapabilities.length > 0 || feature.demo) && (
        <Box as="section" bg="white" py={{ base: 11, md: 16 }}>
          <Container maxW="6xl">
            {otherCapabilities.length > 0 && (
              <>
                <Heading as="h2" fontSize={{ base: "xl", md: "2xl" }} lineHeight="1.5" letterSpacing="0">
                  ほかにもできること
                </Heading>
                <SimpleGrid columns={{ base: 1, md: 2 }} gap={{ base: 0, md: 5 }} mt={{ base: 2, md: 6 }}>
                  {otherCapabilities.map((capability) => (
                    <CapabilityItem key={capability.title} capability={capability} />
                  ))}
                </SimpleGrid>
              </>
            )}
            {feature.demo && (
              <Box mt={otherCapabilities.length > 0 ? { base: 8, md: 10 } : 0}>
                <FeatureDemoCard demo={feature.demo} />
              </Box>
            )}
          </Container>
        </Box>
      )}

      <FeatureVideoAndCta signupCtaId="feature_video_signup" helpCtaId="feature_video_help" pt={0} />

      {/* 質問がない機能では、見出しだけの節を出さない。 */}
      {feature.faqs.length > 0 && (
        <Box as="section" bg="white" py={{ base: 11, md: 16 }} borderTopWidth="1px" borderColor="gray.100">
          <Container maxW="6xl">
            <SectionTitle>よくある質問</SectionTitle>
            <FaqList faqs={feature.faqs} />
          </Container>
        </Box>
      )}

      <Box as="section" bg="gray.50" py={{ base: 11, md: 16 }}>
        <Container maxW="6xl">
          <SimpleGrid columns={{ base: 1, md: 3 }} gap={{ base: 9, md: 10 }} alignItems="start">
            <Box>
              <LinkGroupTitle>関連する機能</LinkGroupTitle>
              <Stack as="ul" gap={0} mt={2} listStyleType="none" p={0}>
                {relatedFeatures.map((related) => (
                  <RelatedFeatureItem key={related.slug} feature={related} />
                ))}
              </Stack>
              <Link
                href={PRODUCT_FEATURES_HREF}
                mt={4}
                minH={11}
                color="teal.700"
                fontSize="sm"
                fontWeight="bold"
                display="inline-flex"
                alignItems="center"
                gap={2}
              >
                すべての機能を見る
                <Icon as={LuArrowRight} boxSize={4} aria-hidden />
              </Link>
            </Box>
            {/* 操作の手順はヘルプが持つため、機能ページからはリンクだけを置く。 */}
            <LinkList title="ヘルプ" links={feature.helpLinks} />
            <LinkList title="関連する記事" links={articleLinks} />
          </SimpleGrid>
        </Container>
      </Box>
    </PublicPageLayout>
  );
}

function SectionTitle({ children, textAlign }: { children: ReactNode; textAlign?: "center" }) {
  return (
    <Heading
      as="h2"
      wordBreak="auto-phrase"
      fontSize={{ base: "2xl", md: "3xl" }}
      lineHeight="1.5"
      letterSpacing="0"
      textAlign={textAlign}
      textWrap="balance"
    >
      {children}
    </Heading>
  );
}

/**
 * 困りごと1つと、良くなること1つを組にして見せる。
 * PCでは左から、スマホでは上から、困りごと、良くなること、製品の画面の順に並べる。
 */
function ChangeRow({ change }: { change: ProductFeatureChange }) {
  return (
    <Grid
      as="article"
      templateColumns={{
        base: "minmax(0, 1fr)",
        md: "minmax(0, 2fr) minmax(0, 3fr)",
        lg: "300px minmax(0, 1fr) 340px",
      }}
      bg="white"
      borderWidth="1px"
      borderColor="gray.200"
      borderRadius="2xl"
      overflow="hidden"
    >
      <Flex
        position="relative"
        direction="column"
        justify="center"
        align="center"
        textAlign="center"
        gap={{ base: 2, md: 3 }}
        bg="white"
        borderColor="gray.200"
        borderBottomWidth={{ base: "1px", md: 0 }}
        borderRightWidth={{ base: 0, md: "1px" }}
        px={{ base: 4, md: 8 }}
        pt={{ base: 5, md: 8 }}
        pb={{ base: 8, md: 8 }}
      >
        <ChangeTag colorPalette="orange">
          <Icon as={LuCircleAlert} boxSize={4} aria-hidden />
          困りごと
        </ChangeTag>
        <Text
          color="gray.800"
          fontSize={{ base: "md", md: "lg" }}
          fontWeight="bold"
          lineHeight="1.6"
          wordBreak="auto-phrase"
          textWrap="balance"
        >
          {change.pain}
        </Text>
        {/* 困りごとから良くなることへ読み進める向きを、境目の矢印で示す。 */}
        <Flex
          position="absolute"
          insetBlockEnd={{ base: "-20px", md: "auto" }}
          insetBlockStart={{ base: "auto", md: "calc(50% - 20px)" }}
          insetInlineEnd={{ base: "calc(50% - 20px)", md: "-20px" }}
          align="center"
          justify="center"
          boxSize={10}
          bg="teal.600"
          color="white"
          borderRadius="full"
          aria-hidden
        >
          <Icon as={LuArrowRight} boxSize={5} transform={{ base: "rotate(90deg)", md: "none" }} />
        </Flex>
      </Flex>
      <VStack
        align="center"
        justify="center"
        textAlign="center"
        gap={{ base: 2, md: 2.5 }}
        pt={{ base: 8, md: 8 }}
        pb={{ base: 5, md: 8 }}
        ps={{ base: 4, md: 12 }}
        pe={{ base: 4, md: 8 }}
      >
        <ChangeTag colorPalette="teal">
          <Icon as={LuBird} boxSize={4} aria-hidden />
          シフトリなら
        </ChangeTag>
        <Heading
          as="h3"
          wordBreak="auto-phrase"
          fontSize={{ base: "xl", md: "2xl" }}
          lineHeight="1.45"
          letterSpacing="0"
        >
          {change.title}
        </Heading>
        {change.body && (
          <Text color="gray.700" fontSize={{ base: "sm", md: "md" }} lineHeight="1.9">
            <SentenceLines text={change.body} withoutPeriod />
          </Text>
        )}
      </VStack>
      <Box gridColumn={{ base: "auto", md: "1 / -1", lg: "auto" }} p={{ base: 3, lg: 0 }} pt={{ base: 0, lg: 0 }}>
        {change.mobileScreen ? (
          <>
            <Box hideFrom="md" h="full">
              <ScreenVisual screen={change.mobileScreen} />
            </Box>
            <Box hideBelow="md" h="full">
              <ScreenVisual screen={change.screen} />
            </Box>
          </>
        ) : (
          <ScreenVisual screen={change.screen} />
        )}
      </Box>
    </Grid>
  );
}

function ChangeTag({ colorPalette, children }: { colorPalette: "orange" | "teal"; children: ReactNode }) {
  return (
    <Flex
      align="center"
      gap={1.5}
      alignSelf="center"
      // バッジが直下の文に寄って見えないよう、下だけ間を足す。
      mb={{ base: 1.5, md: 2 }}
      h={7}
      px={3}
      bg={`${colorPalette}.50`}
      color={colorPalette === "orange" ? "orange.800" : "teal.700"}
      borderRadius="full"
      fontSize="xs"
      fontWeight="bold"
      lineHeight="1"
    >
      {children}
    </Flex>
  );
}

function ScreenVisual({ screen }: { screen: ProductFeatureScreen }) {
  if (screen.frame === "desktop") {
    return (
      <Flex
        align="center"
        justify="center"
        h="full"
        minH={{ lg: "268px" }}
        bg="#eaf8f6"
        borderRadius={{ base: "xl", lg: 0 }}
        p={{ base: 4, md: 5 }}
      >
        <Image src={screen.src} alt={screen.alt} w="full" objectFit="contain" loading="lazy" decoding="async" />
      </Flex>
    );
  }

  // スマホ画面は上部だけを切り抜いた素材のため、枠の下端で画面を切って見せる。
  return (
    <Flex
      align="flex-start"
      justify="center"
      h={{ base: "232px", md: "268px", lg: "full" }}
      minH={{ lg: "268px" }}
      bg="#eaf8f6"
      borderRadius={{ base: "xl", lg: 0 }}
      pt={{ base: 6, md: 7 }}
      overflow="hidden"
    >
      <Image src={screen.src} alt={screen.alt} w="236px" objectFit="contain" loading="lazy" decoding="async" />
    </Flex>
  );
}

/** PCでは枠付きのカード、スマホでは線で区切った一覧にして、縦の長さを抑える。 */
function CapabilityItem({ capability }: { capability: ProductFeatureCapability }) {
  return (
    <Flex
      align="flex-start"
      gap={3}
      borderColor="gray.200"
      borderWidth={{ base: 0, md: "1px" }}
      borderBottomWidth="1px"
      borderRadius={{ base: 0, md: "xl" }}
      px={{ base: 0, md: 5 }}
      py={{ base: 4, md: 5 }}
    >
      <Flex
        align="center"
        justify="center"
        flexShrink={0}
        boxSize={8}
        bg="teal.50"
        color="teal.700"
        borderRadius="full"
      >
        <Icon as={LuCheck} boxSize={4} aria-hidden />
      </Flex>
      <Box minW={0}>
        <Heading as="h3" wordBreak="auto-phrase" fontSize={{ base: "md", md: "lg" }} lineHeight="1.5">
          {capability.title}
        </Heading>
        <Text mt={1} color="gray.700" fontSize="sm" lineHeight="1.8">
          <SentenceLines text={capability.body} />
        </Text>
      </Box>
    </Flex>
  );
}

/**
 * PCは幅に余裕があるため、押さなくても読めるように質問と回答を2列に並べる。
 * スマホは縦に長くなるため、閉じたアコーディオンにする。画面に出るのはどちらか一方だけである。
 */
function FaqList({ faqs }: { faqs: ProductFeatureFaq[] }) {
  return (
    <>
      <SimpleGrid hideBelow="md" columns={2} gap={5} mt={8}>
        {faqs.map((faq) => (
          <Box key={faq.q} bg="white" borderWidth="1px" borderColor="gray.200" borderRadius="xl" px={7} py={6}>
            <Heading as="h3" color="gray.950" fontSize="md" lineHeight="1.6">
              {faq.q}
            </Heading>
            <Text mt={2.5} color="gray.700" fontSize="sm" lineHeight="1.8" fontWeight="semibold">
              <SentenceLines text={faq.a} />
            </Text>
          </Box>
        ))}
      </SimpleGrid>
      <Accordion.Root hideFrom="md" collapsible multiple variant="plain" mt={5}>
        <VStack align="stretch" gap={2.5}>
          {faqs.map((faq) => (
            <Accordion.Item
              key={faq.q}
              value={faq.q}
              bg="white"
              borderWidth="1px"
              borderColor="gray.200"
              borderRadius="md"
              overflow="hidden"
            >
              <Accordion.ItemTrigger px={4} py={3} cursor="pointer" textAlign="left" _hover={{ bg: "gray.50" }}>
                <Text as="span" flex="1" color="gray.950" fontSize="sm" fontWeight="bold" lineHeight="1.6">
                  {faq.q}
                </Text>
                <Accordion.ItemIndicator color="teal.600" />
              </Accordion.ItemTrigger>
              <Accordion.ItemContent borderTopWidth="1px" borderTopColor="gray.100">
                <Accordion.ItemBody px={4} py={4}>
                  <Text color="gray.700" fontSize="sm" lineHeight="1.8" fontWeight="semibold">
                    <SentenceLines text={faq.a} />
                  </Text>
                </Accordion.ItemBody>
              </Accordion.ItemContent>
            </Accordion.Item>
          ))}
        </VStack>
      </Accordion.Root>
    </>
  );
}

function LinkGroupTitle({ children }: { children: ReactNode }) {
  return (
    <Heading as="h2" fontSize={{ base: "lg", md: "xl" }} lineHeight="1.5" letterSpacing="0">
      {children}
    </Heading>
  );
}

/** リンクの名前を機能の名前だけにするため、説明はリンクの外に置き、行全体を押せるようにする。 */
function RelatedFeatureItem({ feature }: { feature: ProductFeature }) {
  return (
    <LinkBox
      as="li"
      display="flex"
      alignItems="center"
      gap={3}
      minH={12}
      py={3}
      borderBottomWidth="1px"
      borderColor="gray.200"
      _hover={{ color: "teal.700" }}
    >
      <Flex
        align="center"
        justify="center"
        flexShrink={0}
        boxSize={9}
        bg="teal.100"
        color="teal.700"
        borderRadius="full"
      >
        <Icon as={feature.icon} boxSize={4.5} aria-hidden />
      </Flex>
      <Box flex="1" minW={0}>
        <LinkOverlay href={feature.href} display="block" fontSize="sm" fontWeight="semibold" lineHeight="1.6">
          {feature.name}
        </LinkOverlay>
        <Text color="gray.700" fontSize="xs" lineHeight="1.6">
          {feature.summary}
        </Text>
      </Box>
      <Icon as={LuArrowRight} boxSize={4} color="teal.600" flexShrink={0} aria-hidden />
    </LinkBox>
  );
}

function LinkList({ title, links }: { title: string; links: ProductFeatureLink[] }) {
  if (links.length === 0) return null;

  return (
    <Box>
      <LinkGroupTitle>{title}</LinkGroupTitle>
      <Stack as="ul" gap={0} mt={2} listStyleType="none" p={0}>
        {links.map((link) => (
          <Box as="li" key={link.href} borderBottomWidth="1px" borderColor="gray.200">
            <Link
              href={link.href}
              display="flex"
              alignItems="center"
              justifyContent="space-between"
              gap={3}
              minH={12}
              py={3}
              color="gray.900"
              fontSize="sm"
              fontWeight="semibold"
              lineHeight="1.6"
              _hover={{ color: "teal.700", textDecoration: "none" }}
            >
              {link.label}
              <Icon as={LuArrowRight} boxSize={4} color="teal.600" flexShrink={0} aria-hidden />
            </Link>
          </Box>
        ))}
      </Stack>
    </Box>
  );
}

function FeatureNotFound() {
  return (
    <PublicPageLayout>
      <Container maxW="720px" px={4} py={{ base: 12, lg: 20 }}>
        <Empty
          icon={LuCircleAlert}
          title="機能のページが見つかりません"
          titleAs="h1"
          action={
            <Link
              href={PRODUCT_FEATURES_HREF}
              color="teal.700"
              fontWeight="bold"
              display="inline-flex"
              alignItems="center"
              gap={2}
            >
              <LuArrowLeft aria-hidden />
              機能一覧へ戻る
            </Link>
          }
          size="lg"
          minH="360px"
        />
      </Container>
    </PublicPageLayout>
  );
}
