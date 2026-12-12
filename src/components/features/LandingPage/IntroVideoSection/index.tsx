import { Box, Container, VStack } from "@chakra-ui/react";
import { IntroVideo } from "@/src/components/shared/IntroVideo";
import { SectionHeading } from "../SectionHeading";

export const IntroVideoSection = () => (
  <Box as="section" bg="white" pt={{ base: 2, md: 4 }} pb={14}>
    <Container maxW="5xl">
      <VStack gap={{ base: 6, md: 8 }}>
        <SectionHeading phrases={["1分でわかる", "シフトリ"]} textAlign="center" />
        <IntroVideo />
      </VStack>
    </Container>
  </Box>
);
