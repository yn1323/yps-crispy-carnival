import { Flex, Icon, Text } from "@chakra-ui/react";
import { LuPartyPopper } from "react-icons/lu";

/** 褒める知らせを出しておく時間（ミリ秒）。PCのクラッカーも、この時間で片付ける。 */
export const BOARD_PRAISE_MS = 3000;
/** 知らせが消えていく時間（ミリ秒）。 */
export const BOARD_NOTICE_LEAVE_MS = 400;

/**
 * スマートフォンで、案内どおりに佐藤さんの勤務を入れたことを褒める知らせ。画面の下の案内のすぐ上に、数秒だけ出す。
 * 画面全体は覆わない。`leaving`で消えていく。PCでは、知らせの代わりにクラッカーを鳴らす。
 */
export const BoardNotice = ({ leaving }: { leaving: boolean }) => (
  <Flex
    role="status"
    align="center"
    gap={2}
    pl={3.5}
    pr={4}
    py={2}
    borderRadius="full"
    bg="green.600"
    color="white"
    fontSize="sm"
    fontWeight="bold"
    whiteSpace="nowrap"
    boxShadow="0 8px 20px rgba(0, 0, 0, .18)"
    pointerEvents="none"
    style={{ animation: leaving ? "hodFadeOut .4s ease-in both" : "hodPop .45s ease-out both" }}
  >
    <Icon as={LuPartyPopper} boxSize={4} aria-hidden />
    <Text>佐藤さんのシフトを設定しました！</Text>
  </Flex>
);
