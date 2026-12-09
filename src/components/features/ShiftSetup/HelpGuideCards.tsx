import { Box, Flex, Icon, Link, SimpleGrid, Text } from "@chakra-ui/react";
import { useId } from "react";
import { LuBookOpen, LuExternalLink } from "react-icons/lu";
import type { HelpLinkEntryId } from "@/src/domains/webMeasurement/events";
import { trackProductEvent } from "@/src/lib/webMeasurement";

type HelpGuide = {
  href: string;
  title: string;
  description: string;
  measurementId: HelpLinkEntryId;
};

/**
 * 必要人数設定の使い方を説明するヘルプ。設定の画面を離れずに読めるよう、別タブで開く。
 * 必要人数とスキルの説明は、自動作成の使い方のページにある。
 */
const HELP_GUIDES: HelpGuide[] = [
  {
    href: "/help/set-positions-and-breaks",
    title: "ポジションと休憩時間を設定する",
    description: "ポジションを作り、シフト表で使うまでの手順",
    measurementId: "shift_setup_positions_guide",
  },
  {
    href: "/help/auto-create-shift-draft",
    title: "必要人数とスキルを設定する",
    description: "自動作成に使う必要人数とスキルの設定の手順",
    measurementId: "shift_setup_staffing_guide",
  },
];

/** ページの説明文の下に並べる、使い方のカード。文字だけのリンクより目に入るよう、アイコンを添えたカードにする。 */
export function HelpGuideCards() {
  const headingId = useId();
  return (
    <Box as="section" aria-labelledby={headingId}>
      <Text id={headingId} as="h2" fontSize="xs" fontWeight="semibold" color="gray.600" mb={2}>
        使い方ガイド
      </Text>
      <SimpleGrid columns={{ base: 1, md: 2 }} gap={3}>
        {HELP_GUIDES.map((guide) => (
          <Link
            key={guide.href}
            href={guide.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${guide.title}（別タブで開きます）`}
            onClick={() =>
              trackProductEvent({ kind: "content_select", contentType: "help_link", contentId: guide.measurementId })
            }
            display="flex"
            alignItems="center"
            gap={3}
            bg="white"
            borderWidth="1px"
            borderColor="gray.200"
            borderRadius="lg"
            px={4}
            py={3}
            textDecoration="none"
            transitionProperty="border-color"
            transitionDuration="faster"
            _hover={{ borderColor: "teal.500", textDecoration: "none" }}
            _focusVisible={{ outline: "2px solid", outlineColor: "teal.600", outlineOffset: "2px" }}
          >
            <Flex
              boxSize="40px"
              borderRadius="full"
              bg="teal.50"
              color="teal.700"
              align="center"
              justify="center"
              flexShrink={0}
            >
              <Icon boxSize={5} aria-hidden>
                <LuBookOpen />
              </Icon>
            </Flex>
            <Box flex={1} minW={0}>
              <Text fontSize="sm" fontWeight="bold" color="gray.900">
                {guide.title}
              </Text>
              <Text fontSize="xs" color="gray.600" mt={0.5}>
                {guide.description}
              </Text>
            </Box>
            <Icon boxSize={4} color="gray.500" flexShrink={0} aria-hidden>
              <LuExternalLink />
            </Icon>
          </Link>
        ))}
      </SimpleGrid>
    </Box>
  );
}
