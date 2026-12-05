import { Flex, type FlexProps, Icon, Text } from "@chakra-ui/react";
import { LuCheck } from "react-icons/lu";

/** justifyは、折り返した各行を寄せる位置。中央寄せの見出しの下では center を渡す。 */
export function TrialReassurance({ justify = "flex-start" }: { justify?: FlexProps["justify"] }) {
  const conditions = [
    // 各項目は折り返さないため、幅360pxのスマートフォンにも一行で収まる長さにする。
    "カード登録不要の2か月無料トライアル",
    // Freeの上限は人数・店舗・管理者の3条件あるため、一行に収まらない数値は料金sectionで示す。
    "トライアル後も無料プランあり",
  ];

  return (
    <Flex
      as="ul"
      align="center"
      justify={justify}
      columnGap={5}
      rowGap={2}
      flexWrap="wrap"
      m={0}
      p={0}
      color="gray.700"
      fontSize="sm"
      fontWeight="semibold"
      listStyleType="none"
      aria-label="料金の条件"
    >
      {conditions.map((condition) => (
        <Flex as="li" key={condition} align="center" gap={2} whiteSpace="nowrap">
          <Icon as={LuCheck} boxSize={4} color="teal.600" flexShrink={0} aria-hidden />
          <Text as="span">{condition}</Text>
        </Flex>
      ))}
    </Flex>
  );
}
