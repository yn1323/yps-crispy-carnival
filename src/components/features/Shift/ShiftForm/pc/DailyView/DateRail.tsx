import { Box, Flex, Stack } from "@chakra-ui/react";
import dayjs from "dayjs";
import { useAtomValue } from "jotai";
import { useRef } from "react";
import { getWeekdayLabel } from "@/src/domains/shift/date";
import {
  CONFIRMATION_CHANGE_LABEL,
  ConfirmationChangeDot,
  DateIssueBadge,
  dateIssueBorderColor,
} from "../../components";
import { useScrollDateIntoView } from "../../hooks/useScrollDateIntoView";
import { confirmationMarksAtom } from "../../stores";
import { getShiftWeekdayColor } from "../../weekdayPresentation";

type Props = {
  dates: string[];
  selectedDate: string;
  onSelect: (date: string) => void;
  holidays?: string[];
  issueCounts?: ReadonlyMap<string, number>;
  warningCounts?: ReadonlyMap<string, number>;
};

export const DateRail = ({ dates, selectedDate, onSelect, holidays = [], issueCounts, warningCounts }: Props) => {
  const railRef = useRef<HTMLDivElement>(null);
  useScrollDateIntoView(railRef, selectedDate, "vertical");
  // 確定後に、前回の通知から変わった勤務がある日。日付の左上に点を出す。
  const changedStaffIdsByDate = useAtomValue(confirmationMarksAtom)?.changedStaffIdsByDate;

  return (
    <Box
      ref={railRef}
      minH={0}
      borderRightWidth="1px"
      borderColor="gray.200"
      bg="white"
      py={2}
      overflow="auto"
      // 日付の列のスクロールでは、上の行を隠さない。
      data-chrome-scroll-ignore
      alignSelf="stretch"
      role="tablist"
      aria-label="日付選択"
      data-tour="date-rail"
    >
      <Stack gap={1} px={2}>
        {dates.map((iso) => {
          const d = dayjs(iso);
          const active = iso === selectedDate;
          const isClosed = holidays.includes(iso);
          const issueCount = issueCounts?.get(iso) ?? 0;
          const warningCount = warningCounts?.get(iso) ?? 0;
          const isChanged = changedStaffIdsByDate?.has(iso) ?? false;
          const badgeBorderColor = dateIssueBorderColor({
            active,
            issueCount,
            warningCount,
            activeColor: "teal.500",
            fallbackColor: "transparent",
          });
          return (
            <Box
              key={iso}
              data-date-chip={iso}
              role="tab"
              aria-selected={active}
              title={isChanged ? CONFIRMATION_CHANGE_LABEL : undefined}
              onClick={() => onSelect(iso)}
              cursor="pointer"
              position="relative"
              py="6px"
              px="8px"
              borderRadius="md"
              borderWidth="1px"
              borderColor={badgeBorderColor}
              bg={active ? "teal.500" : isClosed ? "gray.50" : "transparent"}
              transitionProperty="colors"
              transitionDuration="faster"
              _hover={{ bg: active ? "teal.600" : "gray.50" }}
              _active={{ bg: active ? "teal.600" : "gray.100", transitionDuration: "0ms" }}
            >
              <DateIssueBadge issueCount={issueCount} warningCount={warningCount} />
              {isChanged && <ConfirmationChangeDot placement={{ top: "5px", left: "5px" }} onDarkBackground={active} />}
              <Flex align="baseline" justify="center" gap="3px">
                <Box
                  textStyle="sm"
                  fontWeight={700}
                  color={active ? "white" : "gray.800"}
                  fontVariantNumeric="tabular-nums"
                >
                  {d.date()}
                </Box>
                <Box
                  textStyle="caption"
                  fontWeight={600}
                  style={{ color: active ? "white" : getShiftWeekdayColor(iso) }}
                >
                  ({getWeekdayLabel(iso)})
                </Box>
              </Flex>
              {isClosed && (
                <Box mt="2px" textStyle="2xs" fontWeight={700} color={active ? "white" : "gray.500"} textAlign="center">
                  定休日
                </Box>
              )}
            </Box>
          );
        })}
      </Stack>
    </Box>
  );
};
