import { Box, Flex, Heading, Icon, Text } from "@chakra-ui/react";
import { LuChevronRight, LuExternalLink } from "react-icons/lu";
import { MeasurementLink } from "@/src/components/shared/MeasurementLink";
import { Button } from "@/src/components/ui/Button";
import type { ProductFeatureDemo } from "./productFeatureContent";
import { SentenceLines } from "./SentenceLines";

type SignupPosition = "hero" | "bottom";

export function FeatureSignupButton({ position }: { position: SignupPosition }) {
  return (
    <Button
      asChild
      colorPalette="teal"
      h={{ base: "56px", md: "60px" }}
      minW="220px"
      w={{ base: "full", md: "auto" }}
      px={8}
      borderRadius="md"
      fontWeight="bold"
      fontSize="md"
    >
      <MeasurementLink
        href="/signup"
        measurementCtaId={position === "hero" ? "feature_hero_signup" : "feature_bottom_signup"}
      >
        無料ではじめる
        <Icon as={LuChevronRight} boxSize={5} />
      </MeasurementLink>
    </Button>
  );
}

type DemoPosition = "hero" | "band";

/** 登録なしで操作できるデモを別タブで開く。登録の導線より目立たせないため、枠線のボタンにする。 */
export function FeatureDemoButton({ href, position }: { href: string; position: DemoPosition }) {
  return (
    <Button
      asChild
      colorPalette="teal"
      variant="outline"
      bg="white"
      h={{ base: "56px", md: "60px" }}
      minW="220px"
      w={{ base: "full", md: "auto" }}
      px={8}
      borderRadius="md"
      fontWeight="bold"
      fontSize="md"
    >
      <MeasurementLink
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="デモを試す（別タブで開きます）"
        measurementCtaId={position === "hero" ? "feature_hero_demo" : "feature_demo"}
      >
        デモを試す
        <Icon as={LuExternalLink} boxSize={4} aria-hidden />
      </MeasurementLink>
    </Button>
  );
}

/** 「ほかにもできること」まで読んだ人が、その場で操作を試せるようにする。 */
export function FeatureDemoCard({ demo }: { demo: ProductFeatureDemo }) {
  return (
    <Flex
      direction={{ base: "column", md: "row" }}
      align={{ base: "stretch", md: "center" }}
      justify="space-between"
      gap={{ base: 5, md: 8 }}
      bg="#fbfefe"
      borderWidth="1px"
      borderColor="gray.200"
      borderRadius="2xl"
      p={{ base: 6, md: 8 }}
    >
      <Box>
        <Heading as="h2" fontSize={{ base: "xl", md: "2xl" }} lineHeight="1.5" letterSpacing="0">
          デモでお試し
        </Heading>
        <Text mt={2} color="gray.700" fontSize={{ base: "sm", md: "md" }} lineHeight="1.9">
          <SentenceLines text={demo.lead} />
        </Text>
      </Box>
      <FeatureDemoButton href={demo.href} position="band" />
    </Flex>
  );
}
