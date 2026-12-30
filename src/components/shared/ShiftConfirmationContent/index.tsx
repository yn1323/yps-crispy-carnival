import { Box, chakra, Flex, Icon, Stack, Text } from "@chakra-ui/react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { LuArrowRight, LuChevronRight } from "react-icons/lu";

// 「シフトを確定しますか？」と「確定してスタッフに通知しますか？」の本文。
// 店長が確かめる順（届くこと、確定すると戻せないこと、希望外の勤務、時間帯別の人数とポジション）に並べ、件数ではなく誰のどの日かを出す。

/** 再通知の確認に出す、シフトが変わった人ごとの変更前と変更後。 */
export type ConfirmShiftChangeItem = {
  staffId: string;
  staffName: string;
  rows: ReadonlyArray<{ date: string; dateLabel: string; beforeLabel: string; afterLabel: string }>;
};

/** 本人の希望外の勤務。人ごとに、日付と希望と勤務を並べる。 */
export type ConfirmRequestMismatchItem = {
  staffId: string;
  staffName: string;
  rows: ReadonlyArray<{ date: string; dateLabel: string; requestLabel: string; workLabel: string }>;
};

/** 人が足りない時間帯、見習いだけの時間帯、担当外のポジション。 */
export type ConfirmStaffingItem = {
  key: string;
  date: string;
  dateLabel: string;
  /** 「18:00〜20:00 キッチン1名不足」 */
  label: string;
  /** 担当外のポジションのように、1人に結び付く項目だけ持つ。 */
  staffId?: string;
};

/** 一覧の行を押したときに開く場所。staffIdがあれば、その日のその人の行へ移る。 */
export type ConfirmSelectTarget = { date: string; staffId?: string };

type Props = {
  /** 最初の段落。初回の確定では対象期間と通知方法を、再通知では通知が届くスタッフを書く。 */
  description?: string;
  /** 確定すると希望シフトを提出できなくなる人。初回の確定でだけ渡す。 */
  unsubmittedNames?: readonly string[];
  /** 再通知で、前回通知した内容からシフトが変わった人。 */
  changes?: ReadonlyArray<ConfirmShiftChangeItem>;
  requestMismatches?: ReadonlyArray<ConfirmRequestMismatchItem>;
  staffingItems?: ReadonlyArray<ConfirmStaffingItem>;
  /** 一覧の行を押したとき。確認を閉じて、シフト表のその日を開く。 */
  onSelect?: (target: ConfirmSelectTarget) => void;
};

export const ConfirmShiftContent = ({
  description,
  unsubmittedNames = [],
  changes = [],
  requestMismatches = [],
  staffingItems = [],
  onSelect,
}: Props) => (
  <Stack gap={5}>
    {description && (
      <Text fontSize="sm" lineHeight="tall" color="gray.600" whiteSpace="pre-line" wordBreak="auto-phrase">
        {description}
      </Text>
    )}
    {unsubmittedNames.length > 0 && <UnsubmittedNotice names={unsubmittedNames} />}
    {changes.length > 0 && (
      <CheckSection
        title="シフトが変わったスタッフ"
        tone="change"
        countLabel={`${changes.length}名`}
        items={changes}
        getKey={(item) => item.staffId}
        moreLabel={(count) => `ほか${count}名を見る`}
        renderItem={(item) => (
          <StaffRows staffName={item.staffName}>
            {item.rows.map((row) => (
              <RowButton
                key={row.date}
                dateLabel={row.dateLabel}
                ariaLabel={`${item.staffName} ${row.dateLabel} ${row.beforeLabel}から${row.afterLabel}。この日へ移動`}
                onClick={() => onSelect?.({ date: row.date, staffId: item.staffId })}
              >
                <Flex as="span" align="center" gap={1.5} wrap="wrap">
                  <Text as="span" color="gray.500">
                    {row.beforeLabel}
                  </Text>
                  <ArrowIcon />
                  <Text as="span" fontWeight={700} color="gray.900">
                    {row.afterLabel}
                  </Text>
                </Flex>
              </RowButton>
            ))}
          </StaffRows>
        )}
      />
    )}
    {requestMismatches.length > 0 && (
      <CheckSection
        title="希望外の勤務"
        tone="requestMismatch"
        countLabel={`${requestMismatches.length}名`}
        items={requestMismatches}
        getKey={(item) => item.staffId}
        moreLabel={(count) => `ほか${count}名を見る`}
        renderItem={(item) => (
          <StaffRows staffName={item.staffName}>
            {item.rows.map((row) => (
              <RowButton
                key={row.date}
                dateLabel={row.dateLabel}
                ariaLabel={`${item.staffName} ${row.dateLabel} 希望は${row.requestLabel}、勤務は${row.workLabel}。この日へ移動`}
                onClick={() => onSelect?.({ date: row.date, staffId: item.staffId })}
              >
                <RequestAndWork requestLabel={row.requestLabel} workLabel={row.workLabel} />
              </RowButton>
            ))}
          </StaffRows>
        )}
      />
    )}
    {staffingItems.length > 0 && (
      <CheckSection
        title="時間帯別の人数とポジション"
        tone="staffing"
        items={groupStaffingItemsByDate(staffingItems)}
        getKey={(day) => day.date}
        moreLabel={(count) => `ほか${count}日分を見る`}
        renderItem={(day) => (
          <RowButton
            dateLabel={day.dateLabel}
            ariaLabel={`${day.dateLabel} ${day.items.map((item) => item.label).join("、")}。この日へ移動`}
            alignDateToFirstLine
            onClick={() => onSelect?.(selectTargetOfDay(day))}
          >
            {/* 折り返した2行目は字下げして、次の項目と見分けられるようにする。 */}
            <Stack as="span" gap={1}>
              {day.items.map((item) => (
                <Text as="span" key={item.key} ps="1em" textIndent="-1em">
                  {item.label}
                </Text>
              ))}
            </Stack>
          </RowButton>
        )}
      />
    )}
  </Stack>
);

/** 「時間帯別の人数とポジション」の1行。同じ日の項目は押すと同じ日を開くため、日付を1つにまとめる。 */
type StaffingDay = { date: string; dateLabel: string; items: ConfirmStaffingItem[] };

const groupStaffingItemsByDate = (items: ReadonlyArray<ConfirmStaffingItem>): StaffingDay[] => {
  const dayByDate = new Map<string, StaffingDay>();
  for (const item of items) {
    const day = dayByDate.get(item.date);
    if (day) day.items.push(item);
    else dayByDate.set(item.date, { date: item.date, dateLabel: item.dateLabel, items: [item] });
  }
  return [...dayByDate.values()];
};

// 担当外のポジションの1件だけの日は、その人の行へ移る。
const selectTargetOfDay = ({ date, items }: StaffingDay): ConfirmSelectTarget => {
  const staffId = items.length === 1 ? items[0]?.staffId : undefined;
  return staffId ? { date, staffId } : { date };
};

// 確定すると戻せないことなので、枠と色で目立たせる。名前は省略せずに全員を出す。
const UnsubmittedNotice = ({ names }: { names: readonly string[] }) => {
  const titleId = useId();
  return (
    <Box
      as="section"
      aria-labelledby={titleId}
      bg="orange.50"
      borderWidth="1px"
      borderColor="orange.200"
      borderRadius="lg"
      px={3.5}
      py={2.5}
    >
      <Text as="h3" id={titleId} fontSize="sm" fontWeight={800} lineHeight="short" color="orange.800">
        シフトを確定すると、まだ提出していないスタッフは希望シフトを出せなくなります。
      </Text>
      <Text mt={1} fontSize="sm" color="orange.900">
        {names.join("・")}
      </Text>
    </Box>
  );
};

// 初めに出す件数。残りは「ほか○名を見る」で同じ確認の中に開く。
const INITIAL_VISIBLE_COUNT = 3;

// 見出しの帯の地と文字の色。シフト表の印と同じ系統にする（変更は緑、希望外は橙、人が足りない時間帯は赤）。
const SECTION_TONE_STYLES = {
  change: { bg: "teal.50", color: "teal.800" },
  requestMismatch: { bg: "orange.50", color: "orange.800" },
  staffing: { bg: "red.50", color: "red.800" },
} as const;

const CheckSection = <T,>({
  title,
  tone,
  countLabel,
  items,
  getKey,
  moreLabel,
  renderItem,
}: {
  title: string;
  tone: keyof typeof SECTION_TONE_STYLES;
  countLabel?: string;
  items: readonly T[];
  getKey: (item: T) => string;
  moreLabel: (hiddenCount: number) => string;
  renderItem: (item: T) => ReactNode;
}) => {
  const titleId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const visibleItems = isExpanded ? items : items.slice(0, INITIAL_VISIBLE_COUNT);
  const hiddenCount = items.length - visibleItems.length;

  // 開くボタンは開くと消えるため、開いて出た最初の行へフォーカスを移す。
  useEffect(() => {
    if (!isExpanded) return;
    listRef.current?.children[INITIAL_VISIBLE_COUNT]?.querySelector("button")?.focus();
  }, [isExpanded]);

  return (
    <Box as="section" aria-labelledby={titleId}>
      {/* まとまりの始まりが分かるよう、見出しを薄い地の帯にし、ダイアログの本文の左右の余白まで伸ばす。行の幅は変えない。 */}
      <Flex align="baseline" gap={2} mx={-6} px={6} py={2} bg={SECTION_TONE_STYLES[tone].bg}>
        <Text as="h3" id={titleId} fontSize="sm" fontWeight={800} color={SECTION_TONE_STYLES[tone].color}>
          {title}
        </Text>
        {countLabel && (
          <Text fontSize="sm" color="gray.600" fontVariantNumeric="tabular-nums">
            {countLabel}
          </Text>
        )}
      </Flex>
      <Box ref={listRef} as="ul" aria-labelledby={titleId} listStyleType="none">
        {visibleItems.map((item) => (
          <Box as="li" key={getKey(item)} borderBottomWidth="1px" borderColor="gray.200">
            {renderItem(item)}
          </Box>
        ))}
      </Box>
      {hiddenCount > 0 && (
        <chakra.button
          type="button"
          w="full"
          minH={{ base: "44px", md: "36px" }}
          textAlign="left"
          fontSize="sm"
          fontWeight={700}
          color="teal.700"
          cursor="pointer"
          _hover={{ textDecoration: "underline" }}
          onClick={() => setIsExpanded(true)}
        >
          {moreLabel(hiddenCount)}
        </chakra.button>
      )}
    </Box>
  );
};

const StaffRows = ({ staffName, children }: { staffName: string; children: ReactNode }) => (
  <Box py={2}>
    <Text fontSize="sm" fontWeight={700} color="gray.900">
      {staffName}
    </Text>
    <Stack gap={0}>{children}</Stack>
  </Box>
);

const RowButton = ({
  dateLabel,
  ariaLabel,
  alignDateToFirstLine = false,
  onClick,
  children,
}: {
  dateLabel: string;
  ariaLabel: string;
  /** 項目を縦に並べる行で、日付を1行目の高さにそろえる。 */
  alignDateToFirstLine?: boolean;
  onClick: () => void;
  children: ReactNode;
}) => (
  <chakra.button
    type="button"
    display="flex"
    alignItems="center"
    gap={2}
    w="calc(100% + 16px)"
    minH={{ base: "44px", md: "32px" }}
    mx={-2}
    px={2}
    py={1}
    borderRadius="sm"
    textAlign="left"
    fontSize="sm"
    cursor="pointer"
    transitionProperty="colors"
    transitionDuration="faster"
    _hover={{ bg: "gray.50" }}
    _active={{ bg: "gray.100", transitionDuration: "0ms" }}
    aria-label={ariaLabel}
    onClick={onClick}
  >
    <Flex as="span" flex={1} minW={0} align={alignDateToFirstLine ? "flex-start" : "center"} gap={2}>
      <Text
        as="span"
        w={{ base: "68px", md: "72px" }}
        flexShrink={0}
        color="gray.600"
        fontVariantNumeric="tabular-nums"
      >
        {dateLabel}
      </Text>
      <Box as="span" flex={1} minW={0} color="gray.800" fontVariantNumeric="tabular-nums">
        {children}
      </Box>
    </Flex>
    <Icon boxSize={4} color="gray.400" flexShrink={0}>
      <LuChevronRight aria-hidden="true" focusable="false" />
    </Icon>
  </chakra.button>
);

// スマートフォンは希望と勤務を2行に分け、PCは「希望 → 勤務」の1行にする。
const RequestAndWork = ({ requestLabel, workLabel }: { requestLabel: string; workLabel: string }) => (
  <Box
    as="span"
    display={{ base: "grid", md: "flex" }}
    gridTemplateColumns="auto minmax(0, 1fr)"
    alignItems={{ base: "baseline", md: "center" }}
    flexWrap="wrap"
    columnGap={{ base: 2, md: 1.5 }}
    rowGap={0.5}
  >
    <ItemLabel>希望</ItemLabel>
    <Text as="span" color="gray.600">
      {requestLabel}
    </Text>
    <ArrowIcon display={{ base: "none", md: "inline-flex" }} />
    <ItemLabel>勤務</ItemLabel>
    <Text as="span" fontWeight={700} color="gray.900">
      {workLabel}
    </Text>
  </Box>
);

const ItemLabel = ({ children }: { children: ReactNode }) => (
  <Text as="span" fontSize="xs" color="gray.500">
    {children}
  </Text>
);

const ArrowIcon = ({ display }: { display?: { base: string; md: string } }) => (
  <Icon boxSize={3.5} color="gray.400" flexShrink={0} display={display}>
    <LuArrowRight aria-hidden="true" focusable="false" />
  </Icon>
);
