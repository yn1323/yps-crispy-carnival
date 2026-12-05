import { Box, chakra, Flex, Text } from "@chakra-ui/react";
import { useAtomValue, useSetAtom } from "jotai";
import { useState } from "react";
import { FoldedStaffGroupToggle, PositionStaffingCount } from "../../assignmentCellParts";
import { Avatar, ShiftFormScrollEnd, StaffWarningIcon } from "../../components";
import { ShiftStaffNoteIcon, useAllShiftDateNotes, useShiftDateNotes } from "../../dateNotes";
import { useLockedDailyStaffOrder } from "../../hooks/useLockedDailyStaffOrder";
import { useRestoreRememberedWorkPosition } from "../../hooks/useRestoreRememberedWorkPosition";
import { useShiftTypeDailyPresentation } from "../../hooks/useShiftTypeDailyPresentation";
import {
  type ShiftTypeDailyCellPresentation,
  type ShiftTypeDailyOptionPresentation,
  type ShiftTypeDailyRowPresentation,
  type ShiftTypeStaffingPresentation,
  toShiftTypeWarningMessages,
} from "../../shiftTypeDailyPresentation";
import {
  activePositionsAtom,
  assignShiftTypeAtom,
  changeShiftTypePositionAtom,
  confirmationMarksAtom,
  isPositionSelectableAtom,
  issueCountByDateAtom,
  removeShiftTypeAssignmentAtom,
  selectDateWithDailyStaffOrderAtom,
  selectedDateAtom,
  shiftConfigAtom,
  usesPositionColorsAtom,
  warningCountByDateAtom,
} from "../../stores";
import { DateRail } from "../DailyView/DateRail";
import { DayTitle } from "../DailyView/DayTitle";
import { AssignmentCell } from "../PositionMenuCell";

const STAFF_COLUMN_WIDTH = 220;
const OPTION_COLUMN_MIN_WIDTH = 140;
// 連絡事項の列の幅。勤務パターンの列は、残りの横幅を等分する。
const NOTE_COLUMN_WIDTH = 280;
// 割り当ての前後で行の高さを変えないよう、行の高さを決めておく。
const ROW_HEIGHT = "52px";

export const ShiftTypeDailyView = () => {
  const config = useAtomValue(shiftConfigAtom);
  const selectedDate = useAtomValue(selectedDateAtom);
  const selectDate = useSetAtom(selectDateWithDailyStaffOrderAtom);
  const issueCounts = useAtomValue(issueCountByDateAtom);
  const warningCounts = useAtomValue(warningCountByDateAtom);
  const allDateNotes = useAllShiftDateNotes();
  // 連絡事項の列は、表示設定で連絡事項を表示していて、募集期間に1件でもあるときに出す。日付を変えても列の有無を変えない。
  const showsNoteColumn = useShiftDateNotes().hasNotes;
  const usesPositionColors = useAtomValue(usesPositionColorsAtom);
  const isPositionSelectable = useAtomValue(isPositionSelectableAtom);
  const assign = useSetAtom(assignShiftTypeAtom);
  const changePosition = useSetAtom(changeShiftTypePositionAtom);
  const removeAssignment = useSetAtom(removeShiftTypeAssignmentAtom);

  const { dates, holidays, isReadOnly } = config;
  // 割り当て済みのピルのメニューには、有効なポジションだけを出す。削除したあとも勤務が使っているポジションは選べない。
  const positions = useAtomValue(activePositionsAtom);
  const isShopClosedDate = holidays.includes(selectedDate);

  useRestoreRememberedWorkPosition();
  useLockedDailyStaffOrder(selectedDate);

  // 人数と過不足（staffing）は、くわしく表示のときだけ値を持つ。シンプル表示、定休日、スタッフ向けの確定シフトではnullになる。
  const { presentation, staffing, showsTemplate } = useShiftTypeDailyPresentation();
  // 充足率は、必要人数が1つでもある日にだけ出す。
  const fulfillment =
    staffing && staffing.percent !== null ? { percent: staffing.percent, isFulfilled: staffing.isFulfilled } : null;

  // 休み希望のまとまりは、日付を変えるたびに閉じた状態へ戻す。
  const [openRestDate, setOpenRestDate] = useState<string | null>(null);
  const isRestOpen = openRestDate === selectedDate;

  const renderCell = (row: ShiftTypeDailyRowPresentation, cell: ShiftTypeDailyCellPresentation) => (
    <AssignmentCell
      cell={cell}
      size="pc"
      positions={positions}
      isReadOnly={isReadOnly}
      isPositionSelectable={isPositionSelectable}
      onAssign={() => assign({ staff: row.staff, date: selectedDate, option: cell.option })}
      onChangePosition={(positionId) =>
        changePosition({ staff: row.staff, date: selectedDate, option: cell.option, positionId })
      }
      onRemove={() => removeAssignment({ staffId: row.staff.id, date: selectedDate, optionId: cell.option.id })}
    />
  );

  const renderRow = (row: ShiftTypeDailyRowPresentation) => (
    <Box
      as="tr"
      key={row.key}
      data-tour={`shift-row-${row.staff.id}`}
      h={ROW_HEIGHT}
      borderTopWidth="1px"
      borderColor="gray.100"
    >
      <StaffCell
        row={row}
        note={allDateNotes.getNote(row.staff.id, selectedDate)}
        date={selectedDate}
        hasNoteColumn={showsNoteColumn}
      />
      {row.cells.map((cell) => (
        <Box as="td" key={cell.key} px={2} py={0}>
          <Flex justify="center">{renderCell(row, cell)}</Flex>
        </Box>
      ))}
      {showsNoteColumn && <NoteCell note={allDateNotes.getNote(row.staff.id, selectedDate)} />}
    </Box>
  );

  return (
    <Flex flex={1} minH={0} overflow="hidden">
      <DateRail
        dates={dates}
        selectedDate={selectedDate}
        onSelect={selectDate}
        holidays={holidays}
        issueCounts={issueCounts}
        warningCounts={warningCounts}
      />
      <Flex direction="column" minW={0} minH={0} flex={1} overflow="hidden">
        <DayTitle
          date={selectedDate}
          holidays={holidays}
          positionControl="legend"
          showsTemplate={showsTemplate}
          fulfillment={fulfillment}
        />
        {isShopClosedDate ? (
          <Flex flex={1} minH={0} bg="gray.50" direction="column">
            <Flex flex={1} align="center" justify="center" direction="column" gap={2} px={6}>
              <Text fontSize="md" fontWeight="bold" color="gray.700">
                定休日
              </Text>
              <Text fontSize="sm" color="fg.muted" textAlign="center">
                この日は店舗の定休日のため、シフトを登録できません。
              </Text>
            </Flex>
            <ShiftFormScrollEnd />
          </Flex>
        ) : (
          <Box flex={1} minH={0} overflow="auto" bg="gray.50" display="flex" flexDirection="column">
            {/* 見出しの行を上端に留めるため、内側で切り取らない。 */}
            <Box
              flexShrink={0}
              minW={`${STAFF_COLUMN_WIDTH + presentation.options.length * OPTION_COLUMN_MIN_WIDTH + (showsNoteColumn ? NOTE_COLUMN_WIDTH : 0)}px`}
              bg="white"
            >
              <Box as="table" w="100%" style={{ borderCollapse: "collapse", tableLayout: "fixed" }}>
                <Box as="colgroup">
                  <Box as="col" style={{ width: STAFF_COLUMN_WIDTH }} />
                  {/* 勤務パターンの列は幅を決めず、残りの横幅を等分する。 */}
                  {presentation.options.map((option) => (
                    <Box as="col" key={option.key} />
                  ))}
                  {showsNoteColumn && <Box as="col" style={{ width: NOTE_COLUMN_WIDTH }} />}
                </Box>
                <Box as="thead" position="sticky" top={0} zIndex={3} bg="white" boxShadow="0 1px 0 #e5e7eb">
                  <Box as="tr">
                    <chakra.th px={4} py={2} textAlign="left" verticalAlign="bottom" textStyle="xs" fontWeight={600}>
                      <Text color="gray.600">スタッフ</Text>
                    </chakra.th>
                    {presentation.options.map((option) => (
                      <OptionHeader
                        key={option.key}
                        option={option}
                        staffing={staffing}
                        showsDot={usesPositionColors}
                      />
                    ))}
                    {showsNoteColumn && (
                      <chakra.th px={3} py={2} textAlign="left" verticalAlign="bottom" textStyle="xs" fontWeight={600}>
                        <Text color="gray.600">連絡事項</Text>
                      </chakra.th>
                    )}
                  </Box>
                </Box>
                <Box as="tbody">
                  {presentation.rows.map(renderRow)}
                  {presentation.restGroup && (
                    <Box as="tr" borderTopWidth="1px" borderColor="gray.100">
                      <chakra.td colSpan={presentation.options.length + 1 + (showsNoteColumn ? 1 : 0)} p={0}>
                        <FoldedStaffGroupToggle
                          group={presentation.restGroup}
                          isOpen={isRestOpen}
                          onToggle={() => setOpenRestDate(isRestOpen ? null : selectedDate)}
                        />
                      </chakra.td>
                    </Box>
                  )}
                  {isRestOpen && presentation.restGroup?.rows.map(renderRow)}
                </Box>
              </Box>
            </Box>
            <ShiftFormScrollEnd />
          </Box>
        )}
      </Flex>
    </Flex>
  );
};

/**
 * 勤務パターンの見出し。名前と時間の下に、シンプル表示では人数、くわしく表示ではポジションごとの「配置/必要」を出す。
 * 列ごとの色は付けない。色は、ポジションと、足りない・多いの状態だけに使う。
 */
const OptionHeader = ({
  option,
  staffing,
  showsDot,
}: {
  option: ShiftTypeDailyOptionPresentation;
  staffing: ShiftTypeStaffingPresentation | null;
  /** 色の丸を出すか。ポジションを塗り分けない表示では、凡例がないため出さない。 */
  showsDot: boolean;
}) => {
  // 必要人数がなく、だれも入っていないポジションは並べず、残りを中央に寄せる。
  // 空きとして残すと、ほかの勤務パターンより並ぶ数が少ない列で、分数が左へずれて見える。
  const counts = (staffing?.countsByOptionId.get(option.key) ?? []).filter((count) => count.label !== null);
  return (
    <chakra.th px={2} py={2} textAlign="center" verticalAlign="top" fontWeight={600}>
      <Box textStyle="sm" fontWeight={700} color="gray.800">
        {option.name}
      </Box>
      <Box textStyle="xs" color="gray.600" mt="2px" fontVariantNumeric="tabular-nums">
        {option.timeLabel}
      </Box>
      {staffing ? (
        // 出すポジションがない勤務パターンでも、行の高さを残して見出しの高さをそろえる。
        <Flex
          mt={1}
          minH="22px"
          align="center"
          justify="center"
          columnGap={3}
          rowGap={1}
          flexWrap="wrap"
          data-position-counts
        >
          {counts.map((count) => (
            <PositionStaffingCount key={count.positionId} count={count} showsDot={showsDot} />
          ))}
        </Flex>
      ) : (
        <Box mt={1} textStyle="xs" fontWeight={700} color="gray.700" fontVariantNumeric="tabular-nums">
          {option.countLabel}
        </Box>
      )}
    </chakra.th>
  );
};

const StaffCell = ({
  row,
  note,
  date,
  hasNoteColumn,
}: {
  row: ShiftTypeDailyRowPresentation;
  note?: string;
  date: string;
  hasNoteColumn: boolean;
}) => {
  // 確定後に、この日のシフトを前回の通知から変えた人。頭文字の丸に点を出す。
  const isChanged = useAtomValue(confirmationMarksAtom)?.changedStaffIdsByDate.get(date)?.has(row.staff.id) ?? false;
  return (
    <Box as="td" px={4} py={0}>
      <Flex align="center" gap={3} minW={0}>
        <Avatar staff={row.staff} size={24} isChanged={isChanged} />
        <Flex direction="column" justify="center" gap="2px" flex={1} minW={0}>
          <Text textStyle="sm" fontWeight={500} color={row.isNameMuted ? "gray.500" : "gray.800"} truncate>
            {row.staffName}
          </Text>
        </Flex>
        {row.isUnsubmitted && (
          <Text textStyle="2xs" fontWeight={600} flexShrink={0} style={{ color: "#b45309" }}>
            未提出
          </Text>
        )}
        {/* セルの右上の点と同じ確認事項を、名前の右でもまとめて知らせる。 */}
        <StaffWarningIcon messages={toShiftTypeWarningMessages(row)} />
        {/* 連絡事項の列を表示設定で隠したときだけ、名前の横のアイコンで知らせる。 */}
        {note && <ShiftStaffNoteIcon notes={[{ date, note }]} hasNoteColumn={hasNoteColumn} />}
      </Flex>
    </Box>
  );
};

/** 選んだ日の連絡事項。行数は制限せず、全文を出す。 */
const NoteCell = ({ note }: { note?: string }) => (
  <Box as="td" px={3} py={note ? 2 : 0}>
    {note && (
      <Text textStyle="sm" lineHeight={1.6} color="gray.700" overflowWrap="anywhere" data-clarity-mask="true">
        {note}
      </Text>
    )}
  </Box>
);
