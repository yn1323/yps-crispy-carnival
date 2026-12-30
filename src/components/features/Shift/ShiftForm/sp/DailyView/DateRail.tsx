import { Box, Flex } from "@chakra-ui/react";
import dayjs from "dayjs";
import { useAtomValue } from "jotai";
import type { ReactNode, RefObject } from "react";
import { getWeekdayLabel } from "@/src/domains/shift/date";
import { ConfirmationChangeDot, DateIssueBadge, dateIssueBorderColor } from "../../components";
import { DisplaySettingsMenu } from "../../DisplaySettingsMenu";
import { confirmationMarksAtom } from "../../stores";
import { getShiftWeekdayColor } from "../../weekdayPresentation";

/** 日付の見出しの行の高さ（px）。見出しを上端に留め、その下に入れるものの行と充足を留めるために使う。 */
export const SP_DATE_HEADING_HEIGHT_PX = 52;

type DateChipsProps = {
  dates: string[];
  selectedDate: string;
  holidays: string[];
  issueCounts: ReadonlyMap<string, number>;
  warningCounts: ReadonlyMap<string, number>;
  dateStripRef: RefObject<HTMLDivElement | null>;
  onSelect: (date: string) => void;
};

type Props = DateChipsProps & {
  /** 日付の見出しの右に置く操作。表示設定のボタンの左に並べる。 */
  headingAction?: ReactNode;
};

/** 横に並べる日付のチップ。時間指定とパターン選択のスマートフォンの日別表示で使う。 */
export const DateChips = ({
  dates,
  selectedDate,
  holidays,
  issueCounts,
  warningCounts,
  dateStripRef,
  onSelect,
}: DateChipsProps) => {
  // 確定後に、前回の通知から変わった勤務がある日。日付の左上に点を出す。
  const changedStaffIdsByDate = useAtomValue(confirmationMarksAtom)?.changedStaffIdsByDate;
  return (
    <Flex ref={dateStripRef} gap={2} overflow="auto" pt={2} pb={1}>
      {dates.map((iso) => {
        const date = dayjs(iso);
        const active = iso === selectedDate;
        const isClosed = holidays.includes(iso);
        const issueCount = issueCounts.get(iso) ?? 0;
        const warningCount = warningCounts.get(iso) ?? 0;
        return (
          <Box
            key={iso}
            data-date-chip={iso}
            onClick={() => onSelect(iso)}
            position="relative"
            flexShrink={0}
            w="52px"
            py="8px"
            textAlign="center"
            borderRadius="md"
            borderWidth="1px"
            borderColor={dateIssueBorderColor({
              active,
              issueCount,
              warningCount,
              activeColor: "teal.500",
              fallbackColor: "gray.200",
            })}
            bg={active ? "teal.500" : isClosed ? "gray.50" : "white"}
            cursor="pointer"
            transitionProperty="colors"
            transitionDuration="faster"
            _active={{ bg: active ? "teal.600" : "gray.100", transitionDuration: "0ms" }}
          >
            <DateIssueBadge issueCount={issueCount} warningCount={warningCount} />
            {changedStaffIdsByDate?.has(iso) && (
              <ConfirmationChangeDot placement={{ top: "5px", left: "5px" }} onDarkBackground={active} />
            )}
            <Box
              textStyle="md"
              fontWeight={700}
              color={active ? "white" : "gray.800"}
              lineHeight="1.1"
              fontVariantNumeric="tabular-nums"
            >
              {date.date()}
            </Box>
            {/* 休みは曜日と同じ行に置き、日付の高さをそろえる。 */}
            <Box
              textStyle="2xs"
              mt="2px"
              fontWeight={active ? 700 : 500}
              whiteSpace="nowrap"
              style={{ color: active ? "white" : getShiftWeekdayColor(iso) }}
            >
              {getWeekdayLabel(iso)}
              {isClosed && (
                <Box as="span" fontWeight={700} color={active ? "white" : "gray.500"}>
                  (休)
                </Box>
              )}
            </Box>
          </Box>
        );
      })}
    </Flex>
  );
};

export const DateRail = ({
  dates,
  selectedDate,
  holidays,
  issueCounts,
  warningCounts,
  dateStripRef,
  onSelect,
  headingAction,
}: Props) => {
  const selected = selectedDate ? dayjs(selectedDate) : null;
  const isShopClosedDate = holidays.includes(selectedDate);

  return (
    <>
      <Box
        px={3}
        pt={3}
        pb={2}
        bg="white"
        borderBottomWidth="1px"
        borderColor="gray.100"
        flexShrink={0}
        data-tour="date-rail"
      >
        <DateChips
          dates={dates}
          selectedDate={selectedDate}
          holidays={holidays}
          issueCounts={issueCounts}
          warningCounts={warningCounts}
          dateStripRef={dateStripRef}
          onSelect={onSelect}
        />
      </Box>
      {selected && (
        // 日付の一覧はスクロールで上へ流し、この見出しは上端に留める。
        <Flex
          position="sticky"
          top={0}
          zIndex={3}
          h={`${SP_DATE_HEADING_HEIGHT_PX}px`}
          px={4}
          bg="white"
          borderBottomWidth="1px"
          borderColor="gray.200"
          flexShrink={0}
          align="center"
          justify="space-between"
          gap={3}
        >
          <Flex align="baseline" gap={2} flexShrink={0}>
            <Box textStyle="xl" fontWeight={700} color="gray.800" fontVariantNumeric="tabular-nums">
              {selected.month() + 1}月{selected.date()}日
            </Box>
            <Box textStyle="sm" fontWeight={600} style={{ color: getShiftWeekdayColor(selectedDate) }}>
              ({getWeekdayLabel(selectedDate)})
            </Box>
            {isShopClosedDate && (
              <Box px={2} py={0.5} borderRadius="full" bg="gray.100" color="gray.600" textStyle="2xs" fontWeight={700}>
                定休日
              </Box>
            )}
          </Flex>
          <Flex align="center" gap={2} minW={0}>
            {headingAction}
            <DisplaySettingsMenu />
          </Flex>
        </Flex>
      )}
    </>
  );
};
