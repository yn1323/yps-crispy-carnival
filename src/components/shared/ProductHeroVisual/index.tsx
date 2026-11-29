import { Box, type BoxProps, Image } from "@chakra-ui/react";
import heroPcImage from "@/src/assets/hero-pc.webp";
import heroSpImage from "@/src/assets/hero-sp.webp";

type ProductHeroVisualProps = BoxProps & {
  /** 背景の面を右へどこまで伸ばすか。置く側のsectionが、はみ出した分を切る。 */
  backgroundInsetInlineEnd?: BoxProps["insetInlineEnd"];
};

/**
 * PCのシフト表とスマホの提出画面を重ねた、公開ページの最初の画面の画像。
 * TOPと機能一覧で同じ画像を見せるため、ここに置く。高さと幅は置く側が渡す。
 */
export function ProductHeroVisual({ backgroundInsetInlineEnd = "-18%", ...props }: ProductHeroVisualProps) {
  return (
    <Box position="relative" w="full" {...props}>
      <Box
        position="absolute"
        insetBlockStart="4%"
        insetInlineStart="8%"
        insetInlineEnd={backgroundInsetInlineEnd}
        h="86%"
        bg="#eaf8f6"
        borderRadius="48px 0 0 48px"
      />
      <Box position="absolute" insetInlineStart="0" insetInlineEnd="12%" insetBlockStart="12%">
        <Image
          src={heroPcImage}
          alt="シフトリのPCシフト表画面"
          w="full"
          aspectRatio={2048 / 1365}
          objectFit="contain"
          fetchPriority="high"
          decoding="async"
          filter="drop-shadow(0 24px 32px rgba(15, 23, 42, 0.18))"
        />
      </Box>
      <Box position="absolute" insetInlineEnd="0" insetBlockEnd="1%" w={{ base: "31%", xl: "30%" }} minW="190px">
        <Image
          src={heroSpImage}
          alt="スマホで希望シフトを提出する画面"
          w="full"
          aspectRatio={720 / 1280}
          objectFit="contain"
          fetchPriority="high"
          decoding="async"
          filter="drop-shadow(0 22px 30px rgba(15, 23, 42, 0.22))"
        />
      </Box>
    </Box>
  );
}
