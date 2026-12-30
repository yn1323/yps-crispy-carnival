import { Box, Flex, Portal, Text } from "@chakra-ui/react";
import { useLayoutEffect, useRef } from "react";
import { StepCircle } from "./StepCircle";

type Props = {
  labels: string[];
  current: number;
  targetSelector?: string;
  /** くわしく表示では、表の下の必要人数の帯を隠さないよう、上へずらす。 */
  raised: boolean;
  zIndex: number;
};

/** 照らす行のまわりの余白も空けて、点線の端までドラッグできるようにする。 */
const ROW_GAP_PX = 16;

/** PCで、シフト表でやることを並べる。終えた手順にはチェックを付け、いまの手順を太字にする。 */
export const TodoCard = ({ labels, current, targetSelector, raised, zIndex }: Props) => {
  const cardRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const card = cardRef.current;
    const row = targetSelector ? document.querySelector(targetSelector) : null;
    const scroller = row?.closest('[data-tour="shift-grid-scroll"]');
    if (!card || !row?.matches('[data-tour^="shift-row-"]') || !scroller) return;

    const positionCard = () => {
      const { top, bottom } = row.getBoundingClientRect();
      // 移動後の座標で判定すると位置が往復するため、常に右下に置いたときの位置と比べる。
      const cardBottom = card.offsetTop + card.offsetHeight;
      const overlaps = card.offsetTop < bottom + ROW_GAP_PX && cardBottom > top - ROW_GAP_PX;
      card.style.translate = overlaps ? `0 ${top - ROW_GAP_PX - cardBottom}px` : "";
    };
    const revealRow = () => {
      // 低い画面では必要人数の帯に隠れるので、ページ全体を動かさず表の中だけで行を中央に寄せる。
      const grid = scroller.getBoundingClientRect();
      const target = row.getBoundingClientRect();
      scroller.scrollTop += target.top + target.height / 2 - (grid.top + grid.height / 2);
      positionCard();
    };
    revealRow();
    const observer = new ResizeObserver(revealRow);
    observer.observe(card);
    observer.observe(row);
    observer.observe(scroller);
    scroller.addEventListener("scroll", positionCard);
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", positionCard);
      card.style.translate = "";
    };
  }, [targetSelector]);

  return (
    <Portal>
      <Box
        ref={cardRef}
        as="section"
        aria-label="やること"
        position="fixed"
        right={6}
        bottom={raised ? 28 : 6}
        zIndex={zIndex}
        w="248px"
        bg="white"
        borderRadius="xl"
        borderWidth="1px"
        borderColor="gray.200"
        boxShadow="lg"
        px={4}
        py={3}
      >
        <Text fontSize="xs" fontWeight="bold" color="gray.500">
          やること
        </Text>
        <Flex as="ol" direction="column" gap={2} mt={2} listStyleType="none">
          {labels.map((label, index) => {
            const state = index < current ? "done" : index === current ? "current" : "upcoming";
            return (
              <Flex
                as="li"
                key={label}
                align="center"
                gap={2.5}
                aria-current={state === "current" ? "step" : undefined}
              >
                <StepCircle no={index + 1} state={state} />
                <Text
                  fontSize="sm"
                  fontWeight={state === "current" ? "bold" : "medium"}
                  color={state === "current" ? "gray.900" : "gray.500"}
                  textDecoration={state === "done" ? "line-through" : "none"}
                >
                  {label}
                </Text>
              </Flex>
            );
          })}
        </Flex>
      </Box>
    </Portal>
  );
};
