import { Icon, Stack } from "@chakra-ui/react";
import type { ReactNode } from "react";
import { LuExternalLink } from "react-icons/lu";
import { MeasurementLink } from "@/src/components/shared/MeasurementLink";
import { Button } from "@/src/components/ui/Button";

type Props = {
  /** 開く体験デモ。`/demo/simple`か`/demo/detail`。 */
  href: string;
  /** デモで試せることを短く書いた文。ボタンの上に置く。 */
  children: ReactNode;
};

/**
 * 体験デモで試せることの文と、デモを別タブで開く「デモを試す」。
 * 文の中のリンクでは目立たないため、文の下にボタンを置く。読んでいるヘルプを残したまま試せるよう、別タブで開く。
 * TOPと機能ページの「デモを試す」と同じく、登録の導線より目立たせないよう枠線のボタンにする。
 */
export function HelpDemo({ href, children }: Props) {
  return (
    <Stack gap={3} align={{ base: "stretch", md: "flex-start" }} w="full">
      {children}
      <Button
        asChild
        colorPalette="teal"
        variant="outline"
        bg="white"
        h="52px"
        minW="200px"
        w={{ base: "full", md: "auto" }}
        px={7}
        borderRadius="md"
        fontWeight="bold"
        fontSize="md"
      >
        <MeasurementLink href={href} target="_blank" rel="noopener" aria-label="デモを試す（別タブで開きます）">
          デモを試す
          <Icon as={LuExternalLink} boxSize={4} aria-hidden />
        </MeasurementLink>
      </Button>
    </Stack>
  );
}
