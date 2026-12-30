import { Box, Flex, Portal, Text } from "@chakra-ui/react";
import { useMemo } from "react";
import { ShiftForm } from "@/src/components/features/Shift/ShiftForm";
import { Button } from "@/src/components/ui/Button";
import type { ShiftData } from "@/src/domains/shift/types";
import type { HandsOnVariant } from "./progress";
import { HANDS_ON_POSITIONS, HANDS_ON_SUBMISSION_PATTERN, HANDS_ON_TIME_RANGE, type HandsOnScenario } from "./scenario";
import { HANDS_ON_TOUR_Z_INDEX } from "./tourSteps";

/** 閲覧だけのシフト画面に付ける目印。この中のシフト表にだけ、下の余白を足す。 */
const VIEW_ATTRIBUTE = "data-hands-on-view";
/** スマートフォンで、下に浮かせた案内の分だけ、シフト表の下に空ける高さ。 */
const GUIDE_RESERVED_SPACE = "calc(132px + env(safe-area-inset-bottom))";

type Props = {
  variant: HandsOnVariant;
  scenario: HandsOnScenario;
  /** 確定して送った下書き。 */
  shifts: ShiftData[];
  /** 「終了する」を押した。 */
  onFinish: () => void;
};

/**
 * 確定のお知らせの「全員のシフトを確認する」から開く、スタッフが見るシフト画面。製品と同じく、閲覧だけにする。
 * 閲覧専用であることを案内に書き、「終了する」で完成の画面へ進む。
 * 案内は、シフト表を隠さないよう、PCでは右下、スマートフォンでは画面の下に浮かせる。
 */
export const ConfirmViewScene = ({ variant, scenario, shifts, onFinish }: Props) => {
  // スタッフには確定した勤務だけを見せる。製品の閲覧画面と同じく、希望は渡さない。
  const confirmedShifts = useMemo(
    () => shifts.map((shift) => ({ ...shift, requestedTime: null, requestedTimes: undefined })),
    [shifts],
  );
  return (
    <Flex
      position="absolute"
      inset={0}
      zIndex={20}
      direction="column"
      bg="white"
      style={{ animation: "hodSceneIn .35s ease-out both" }}
      {...{ [VIEW_ATTRIBUTE]: "" }}
    >
      {/* スマートフォンでは、最後のカードが下の案内に隠れないよう、一覧の下に余白を足す。 */}
      <style>{`@media (max-width: 61.99em) { [${VIEW_ATTRIBUTE}] [data-tour="shift-grid"] { padding-bottom: ${GUIDE_RESERVED_SPACE}; } }`}</style>
      <Box px={4} py={3}>
        <Text fontSize="sm" fontWeight="semibold">
          {scenario.periodLabel}のシフト
        </Text>
      </Box>
      <Box flex={1} minH={0} px={{ base: 0, lg: 4 }}>
        <ShiftForm
          shopId=""
          staffs={scenario.staffs}
          positions={HANDS_ON_POSITIONS}
          initialShifts={confirmedShifts}
          dates={scenario.dates}
          timeRange={HANDS_ON_TIME_RANGE}
          submissionPattern={HANDS_ON_SUBMISSION_PATTERN}
          displayMode="confirmed"
          isReadOnly
          initialDetailMode={variant === "detail"}
          // シフト表と同じく、シナリオのスタッフの順で並べる。
          staffSortMode="fixed"
        />
      </Box>
      <Portal>
        <Flex
          as="section"
          aria-label="スタッフが見る画面の案内"
          position="fixed"
          left={{ base: 3, lg: "auto" }}
          right={{ base: 3, lg: 6 }}
          bottom={{ base: "calc(12px + env(safe-area-inset-bottom))", lg: 6 }}
          w={{ lg: "340px" }}
          zIndex={HANDS_ON_TOUR_Z_INDEX}
          direction={{ base: "row", lg: "column" }}
          align={{ base: "center", lg: "stretch" }}
          gap={3}
          px={{ base: 3.5, lg: 5 }}
          py={{ base: 3, lg: 4 }}
          bg="white"
          borderRadius="xl"
          boxShadow="0 10px 30px rgba(0, 0, 0, .25)"
          style={{ animation: "hodFadeUp .35s ease-out .4s both" }}
        >
          <Box flex={1} minW={0}>
            <Text
              textStyle={{ base: "sm", lg: "md" }}
              fontWeight={700}
              color="gray.900"
              lineHeight="1.45"
              wordBreak="auto-phrase"
            >
              スタッフ向けの閲覧画面です。
            </Text>
            <Text
              mt={1}
              textStyle={{ base: "xs", lg: "bodySm" }}
              color="gray.600"
              lineHeight="1.7"
              wordBreak="auto-phrase"
            >
              {/* 2つの文は、文の切れ目で折り返す。 */}
              <Box as="span" display="block">
                全員の確定シフトを確認できます。
              </Box>
              <Box as="span" display="block">
                この画面では変更できません。
              </Box>
            </Text>
          </Box>
          <Button
            size="sm"
            colorPalette="teal"
            minH={{ base: "44px", lg: "auto" }}
            flexShrink={0}
            alignSelf={{ lg: "flex-end" }}
            onClick={onFinish}
          >
            終了する
          </Button>
        </Flex>
      </Portal>
    </Flex>
  );
};
