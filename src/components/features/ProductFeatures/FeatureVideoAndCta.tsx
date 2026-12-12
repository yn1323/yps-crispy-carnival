import { Box, type BoxProps, Container, Heading, VStack } from "@chakra-ui/react";
import { ClosingCtaSection } from "@/src/components/shared/ClosingCtaSection";
import { IntroVideo } from "@/src/components/shared/IntroVideo";
import type { PublicCtaId } from "@/src/domains/webMeasurement";

type Props = {
  signupCtaId: PublicCtaId;
  helpCtaId: PublicCtaId;
  /** 直前の節と背景が同じ白のときは、上の余白を詰める。 */
  pt?: BoxProps["pt"];
};

/** 機能の説明を読み終えた人に、全体の流れを動画で見せてから登録へつなぐ。TOPの動画と最後の案内と同じものを置く。 */
export function FeatureVideoAndCta({ signupCtaId, helpCtaId, pt = { base: 11, md: 16 } }: Props) {
  return (
    <>
      <Box as="section" bg="white" pt={pt} pb={{ base: 11, md: 16 }}>
        <Container maxW="5xl">
          <VStack gap={{ base: 6, md: 8 }}>
            <Heading
              as="h2"
              fontSize={{ base: "2xl", md: "3xl" }}
              lineHeight="1.5"
              letterSpacing="0"
              textAlign="center"
            >
              1分でわかるシフトリ
            </Heading>
            <IntroVideo />
          </VStack>
        </Container>
      </Box>
      <ClosingCtaSection signupCtaId={signupCtaId} helpCtaId={helpCtaId} />
    </>
  );
}
