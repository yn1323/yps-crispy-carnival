import {
  Box,
  chakra,
  Flex,
  Icon,
  Popover,
  Portal,
  Spinner,
  Stack,
  type SystemStyleObject,
  Text,
  VisuallyHidden,
} from "@chakra-ui/react";
import { createContext, type KeyboardEvent, type ReactNode, type SyntheticEvent, useContext, useId } from "react";
import { LuCircleCheck, LuFileDown, LuPencil, LuSave, LuSend, LuTriangleAlert } from "react-icons/lu";
import { Button } from "@/src/components/ui/Button";
import { Tooltip } from "@/src/components/ui/tooltip";
import type { StaffType, ViewMode } from "@/src/domains/shift/types";

// エラー（赤）と確認事項（オレンジ）で色を切り替える。色規約: red=エラー / orange=要対応・警告
export type IssueTone = "error" | "warning";
const TONE_DOT_BG: Record<IssueTone, string> = { error: "red.500", warning: "orange.400" };
const TONE_BADGE_BG: Record<IssueTone, string> = { error: "red.500", warning: "orange.400" };
const TONE_NOUN: Record<IssueTone, string> = { error: "エラー", warning: "確認事項" };

// スタッフ行・カードを強調するトーンごとの配色（bg=淡色 / border=枠 / borderBoxShadow=inset枠）。
const TONE_EMPHASIS: Record<IssueTone, { bg: string; border: string; borderColorToken: string }> = {
  error: { bg: "red.50", border: "red.300", borderColorToken: "red-300" },
  warning: { bg: "orange.50", border: "orange.300", borderColorToken: "orange-300" },
};

// エラー（赤）を優先し、なければ確認事項（オレンジ）を選ぶ。どちらもなければnull。
export const resolveIssueTone = (hasError: boolean, hasWarning: boolean): IssueTone | null =>
  hasError ? "error" : hasWarning ? "warning" : null;

// 強調トーンの配色を引く。toneがnullなら配色なし（通常表示）。
export const issueToneEmphasis = (tone: IssueTone | null) => (tone ? TONE_EMPHASIS[tone] : null);

// 日付チップ右上のバッジ。エラー件数を優先し、なければ確認事項件数を表示する。両方0ならnull。
export const DateIssueBadge = ({ issueCount, warningCount }: { issueCount: number; warningCount: number }) => {
  if (issueCount > 0) return <IssueCountBadge count={issueCount} tone="error" />;
  if (warningCount > 0) return <IssueCountBadge count={warningCount} tone="warning" />;
  return null;
};

// 日付チップの枠色。エラー（赤）優先 → 確認事項（オレンジ）。件数がなければfallback、選択中はactiveを優先。
export const dateIssueBorderColor = (args: {
  active: boolean;
  issueCount: number;
  warningCount: number;
  activeColor: string;
  fallbackColor: string;
}): string => {
  if (args.active) return args.activeColor;
  if (args.issueCount > 0) return "red.200";
  if (args.warningCount > 0) return "orange.200";
  return args.fallbackColor;
};

// 日付チップ（DateRail / SP日付ピッカー）右上に重ねる件数バッジ。
export const IssueCountBadge = ({
  count,
  tone = "error",
  top = "-6px",
  right = "-6px",
}: {
  count: number;
  tone?: IssueTone;
  top?: string;
  right?: string;
}) => (
  <Flex
    aria-label={`${TONE_NOUN[tone]}${count}件`}
    position="absolute"
    top={top}
    right={right}
    zIndex={2}
    minW="16px"
    h="16px"
    px="4px"
    align="center"
    justify="center"
    borderRadius="full"
    bg={TONE_BADGE_BG[tone]}
    color="white"
    fontSize="10px"
    fontWeight={700}
    lineHeight={1}
  >
    {count}
  </Flex>
);

// スタッフ行・カードの印（赤＝エラー / オレンジ＝確認事項のドット）。
export const IssueDot = ({ tone = "error" }: { tone?: IssueTone }) => (
  <Box boxSize="6px" borderRadius="full" bg={TONE_DOT_BG[tone]} flexShrink={0} aria-label={`${TONE_NOUN[tone]}あり`} />
);

// 名前のクリックやカードの編集、行の操作を始めないよう、イベントをアイコンで止める。
const stopPropagation = (event: SyntheticEvent) => event.stopPropagation();
const stopEnterAndSpace = (event: KeyboardEvent) => {
  if (event.key === "Enter" || event.key === " ") event.stopPropagation();
};

const STAFF_ICON_BASE_STYLE: SystemStyleObject = {
  flexShrink: 0,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  boxSize: "22px",
  borderRadius: "full",
};

/**
 * スタッフ名の横に置く、補足をツールチップで開く小さなアイコン。
 * タッチ操作ではツールチップが開かないため、SPでは`openOn="tap"`でタップで開閉するPopoverにする。
 */
export const StaffIconTip = ({
  label,
  openOn,
  content,
  iconStyle,
  children,
}: {
  label: string;
  openOn: "hover" | "tap";
  content: ReactNode;
  iconStyle: SystemStyleObject;
  children: ReactNode;
}) => {
  const css = { ...STAFF_ICON_BASE_STYLE, ...iconStyle };

  if (openOn === "tap") {
    return (
      <Popover.Root positioning={{ placement: "bottom-end", gutter: 6 }}>
        <Popover.Trigger asChild>
          <chakra.button
            type="button"
            aria-label={label}
            css={css}
            position="relative"
            // 見た目は小さく保ち、押せる範囲だけを高さ44pxまで広げる。
            _before={{ content: '""', position: "absolute", insetX: "-4px", insetY: "-11px" }}
            onClick={stopPropagation}
            onKeyDown={stopEnterAndSpace}
          >
            {children}
          </chakra.button>
        </Popover.Trigger>
        <Portal>
          <Popover.Positioner>
            <Popover.Content
              w="max-content"
              maxW="min(280px, calc(100vw - 24px))"
              px={3}
              py={2}
              color="white"
              css={{ "--popover-bg": "colors.gray.800" }}
              // Portalの中でもReactのイベントはカードへ伝わるため、カードの編集を開かないよう止める。
              onClick={stopPropagation}
            >
              <Popover.Arrow>
                <Popover.ArrowTip />
              </Popover.Arrow>
              {content}
            </Popover.Content>
          </Popover.Positioner>
        </Portal>
      </Popover.Root>
    );
  }

  return (
    <Tooltip
      showArrow
      openDelay={80}
      contentProps={{ maxW: "280px", bg: "gray.800", color: "white" }}
      content={content}
    >
      <Box
        role="button"
        tabIndex={0}
        aria-label={label}
        css={css}
        onClick={stopPropagation}
        onMouseDown={stopPropagation}
        onKeyDown={stopEnterAndSpace}
      >
        {children}
      </Box>
    </Tooltip>
  );
};

const WarningTipContent = ({ messages }: { messages: string[] }) => (
  <Stack gap={1}>
    <Text textStyle="xs" fontWeight={700}>
      確認事項
    </Text>
    {messages.map((message, index) => (
      <Text key={`${message}-${index}`} textStyle="xs" lineHeight={1.6}>
        {message}
      </Text>
    ))}
  </Stack>
);

/**
 * PCの時間指定で、勤務のバーの右上に重ねる確認事項の橙の点。マウスを乗せるかフォーカスすると理由を出す。
 * パターン選択と日付選択のピルの点と同じ見た目にする。名前の横には確認事項のアイコンを出さない。
 * バーの端を伸ばす操作を優先するため、カーソルは行で決めたものを受け継ぎ、マウスの操作も止めずに行へ渡す。
 */
export const WorkNoticeDot = ({ messages }: { messages: string[] }) => {
  if (messages.length === 0) return null;

  return (
    <Tooltip
      showArrow
      openDelay={80}
      // 点の下のバーや隣の行を隠さないよう、点の上に出す。
      positioning={{ placement: "top" }}
      contentProps={{ maxW: "280px", bg: "gray.800", color: "white" }}
      content={<WarningTipContent messages={messages} />}
    >
      <Box
        role="button"
        tabIndex={0}
        aria-label={`確認事項${messages.length}件`}
        display="inline-flex"
        alignItems="center"
        justifyContent="center"
        boxSize="16px"
        borderRadius="full"
        cursor="inherit"
        _focusVisible={{ outline: "2px solid", outlineColor: "orange.400", outlineOffset: "1px" }}
      >
        <Box
          as="span"
          boxSize="8px"
          borderRadius="full"
          bg="orange.400"
          boxShadow="0 0 0 1.5px white"
          data-assignment-dot="orange"
        />
      </Box>
    </Tooltip>
  );
};

export const StaffWarningIcon = ({ messages, openOn = "hover" }: { messages: string[]; openOn?: "hover" | "tap" }) => {
  if (messages.length === 0) return null;

  return (
    <StaffIconTip
      label={`確認事項${messages.length}件`}
      openOn={openOn}
      content={<WarningTipContent messages={messages} />}
      iconStyle={{
        color: "orange.600",
        bg: "orange.50",
        borderWidth: "1px",
        borderColor: "orange.200",
        cursor: "help",
        transitionProperty: "colors",
        transitionDuration: "faster",
        _hover: { bg: "orange.100", color: "orange.700" },
        _active: { bg: "orange.200", transitionDuration: "0ms" },
        _focusVisible: { outline: "2px solid", outlineColor: "orange.400", outlineOffset: "1px" },
      }}
    >
      <Icon boxSize={3.5}>
        <LuTriangleAlert />
      </Icon>
    </StaffIconTip>
  );
};

/** 前回スタッフに通知した内容から変わった日と人に出す、緑の点の説明。PCではマウスを乗せると出す。 */
export const CONFIRMATION_CHANGE_LABEL = "変更あり";
const CONFIRMATION_CHANGE_DOT_BG = "teal.600";

/**
 * 前回スタッフに通知した内容から変わったことを示す緑の点。置く場所の左上か右上に重ねる。
 * 重ねる先は`position: relative`にする。押せる要素の中に置くため、点そのものは押せず、読み上げもしない。
 */
export const ConfirmationChangeDot = ({
  placement,
  onDarkBackground = false,
  size = 6,
}: {
  placement: { top: string; left?: string; right?: string };
  /** 選んでいる日付のように、緑の地に置くときは白い点にする。 */
  onDarkBackground?: boolean;
  size?: number;
}) => (
  <Box
    as="span"
    aria-hidden="true"
    data-confirmation-change-dot=""
    position="absolute"
    zIndex={1}
    boxSize={`${size}px`}
    borderRadius="full"
    bg={onDarkBackground ? "white" : CONFIRMATION_CHANGE_DOT_BG}
    pointerEvents="none"
    {...placement}
  />
);

export const Avatar = ({
  staff,
  size = 28,
  isChanged = false,
}: {
  staff: StaffType;
  size?: number;
  isChanged?: boolean;
}) => {
  const avatar = (
    <Box
      position="relative"
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        background: "#f4f4f5",
        color: "#52525b",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        // Avatar initials scale with the configured avatar box size.
        fontSize: Math.round(size * 0.42),
        fontWeight: 600,
        flexShrink: 0,
      }}
    >
      {staff.name.slice(0, 1)}
      {isChanged && <ConfirmationAvatarDot />}
    </Box>
  );
  if (!isChanged) return avatar;

  // 緑の点と頭文字の丸にマウスを乗せると、確認事項の点と同じ形のツールチップで、点の上に「変更あり」と出す。
  return (
    <Tooltip
      showArrow
      openDelay={80}
      positioning={{ placement: "top" }}
      contentProps={{ bg: "gray.800", color: "white" }}
      content={<Text textStyle="xs">{CONFIRMATION_CHANGE_LABEL}</Text>}
    >
      {avatar}
    </Tooltip>
  );
};

/**
 * 頭文字の丸がない表（スマートフォンのパターン選択と日付選択）で、名前の左上に重ねる点。名前の開始位置は変えない。
 * 名前の文字は長い名前を省略するために外側を隠すので、点は名前を囲む要素（`position: relative`）の先頭に置く。
 */
export const ConfirmationNameDot = () => <ConfirmationChangeDot placement={{ top: "-3px", left: "-9px" }} size={7} />;

/**
 * スマートフォンで、前回スタッフに通知した内容からシフトが変わった人の名前の右に出すアイコン。
 * マウスを乗せられないため、緑の点に加えてアイコンを出し、タップすると「変更あり」と出す。点と同じ緑で塗り、連絡事項のアイコンと見分ける。
 */
export const ConfirmationChangeIcon = () => (
  <StaffIconTip
    label={CONFIRMATION_CHANGE_LABEL}
    openOn="tap"
    content={<Text textStyle="xs">{CONFIRMATION_CHANGE_LABEL}</Text>}
    iconStyle={{
      color: "white",
      bg: CONFIRMATION_CHANGE_DOT_BG,
      transitionProperty: "colors",
      transitionDuration: "faster",
      _active: { bg: "teal.700", transitionDuration: "0ms" },
      _focusVisible: { outline: "2px solid", outlineColor: "teal.600", outlineOffset: "1px" },
    }}
  >
    <Icon boxSize={3}>
      <LuPencil aria-hidden />
    </Icon>
  </StaffIconTip>
);

/** 頭文字の丸の右上に重ねる点。白い縁で丸と分ける。 */
export const ConfirmationAvatarDot = () => (
  <Box
    as="span"
    aria-hidden="true"
    data-confirmation-change-dot=""
    position="absolute"
    top="-2px"
    right="-2px"
    boxSize="8px"
    borderRadius="full"
    bg={CONFIRMATION_CHANGE_DOT_BG}
    boxShadow="0 0 0 2px white"
    pointerEvents="none"
  />
);

/** シフトが変わった人数。「変更を通知」の横に出す。読み上げは、置く側が説明として渡す。 */
export const ChangedStaffCountPill = ({ count }: { count: number }) => (
  <Box
    as="span"
    aria-hidden="true"
    display="inline-flex"
    alignItems="center"
    flexShrink={0}
    h="18px"
    px="6px"
    borderRadius="full"
    bg={CONFIRMATION_CHANGE_DOT_BG}
    color="white"
    fontSize="11px"
    fontWeight={700}
    lineHeight={1}
    fontVariantNumeric="tabular-nums"
  >
    {count}名
  </Box>
);

/** 「変更を通知」の読み上げに添える説明。 */
export const changedStaffCountDescription = (count: number) => `シフトが変わったスタッフ ${count}名`;

export const ViewTabs = ({
  value,
  onChange,
  compactSpacing = false,
}: {
  value: ViewMode;
  onChange: (v: ViewMode) => void;
  compactSpacing?: boolean;
}) => {
  const tabs: { k: ViewMode; label: string }[] = [
    { k: "daily", label: "日別" },
    { k: "overview", label: "一覧" },
  ];
  return (
    <Flex gap={0} role="tablist" aria-label="表示切替" data-tour="view-tabs">
      {tabs.map((t) => {
        const active = value === t.k;
        return (
          <Box
            key={t.k}
            role="tab"
            aria-selected={active}
            data-tour={`view-tab-${t.k}`}
            onClick={() => onChange(t.k)}
            cursor="pointer"
            py="10px"
            px={compactSpacing ? "6px" : { base: "14px", lg: "18px" }}
            textStyle="sm"
            fontWeight={active ? 700 : 500}
            color={active ? "teal.700" : "gray.500"}
            bg="transparent"
            borderBottomWidth="2px"
            borderColor={active ? "teal.600" : "transparent"}
            mb="-1px"
            transitionProperty="colors"
            transitionDuration="faster"
            _active={{ bg: "gray.100", transitionDuration: "0ms" }}
          >
            {t.label}
          </Box>
        );
      })}
    </Flex>
  );
};

// 表のスクロールするいちばん下に置くもの（未提出の帯）。
// 表のスクロールする入れ物は表示ごとに違うため、置く側（Shell）が渡し、各表示が入れ物の末尾で受け取る。
const ShiftFormScrollEndContext = createContext<ReactNode>(null);

export const ShiftFormScrollEndProvider = ShiftFormScrollEndContext.Provider;

/**
 * 表のスクロールする入れ物の末尾に置く。表が入れ物より高いときは、表の最後までスクロールすると見える。
 * 低いときは、入れ物の下端に置く。そのため、入れ物（またはその内側の高さいっぱいの入れ物）を縦並びのflexにする。
 * 表が横にはみ出す表示でも、帯は見えている幅に留める。
 */
export const ShiftFormScrollEnd = () => {
  const content = useContext(ShiftFormScrollEndContext);
  if (!content) return null;
  return (
    <Box mt="auto" flexShrink={0} position="sticky" left={0}>
      {content}
    </Box>
  );
};

type UnsubmittedStripProps = {
  names: string[];
  reminderStatus: ReminderStatus;
  onOpenDetails?: () => void;
};

export type ReminderStatus =
  | {
      kind: "scheduled" | "sent" | "none";
      label: string;
    }
  | { kind: "unconfirmed" };

export const UnsubmittedStrip = ({ names, reminderStatus, onOpenDetails }: UnsubmittedStripProps) => {
  const statusColor =
    reminderStatus.kind === "sent" ? "#047857" : reminderStatus.kind === "scheduled" ? "#92400e" : "#78716c";
  return (
    <>
      <Flex
        display={{ base: "none", lg: "flex" }}
        align="center"
        gap={3}
        px={5}
        py="10px"
        flexShrink={0}
        style={{ background: "#fffbeb", borderTop: "1px solid #fde68a" }}
      >
        <Box textStyle="caption" fontWeight={600} flexShrink={0} style={{ color: "#b45309" }}>
          未提出 {names.length}人
        </Box>
        <Flex gap={2} overflow="auto" flex={1}>
          {names.map((n) => (
            <Box
              key={n}
              textStyle="caption"
              flexShrink={0}
              px={2}
              py="2px"
              style={{
                color: "#b45309",
                background: "white",
                border: "1px solid #fde68a",
                borderRadius: 999,
              }}
            >
              {n}
            </Box>
          ))}
        </Flex>
        {reminderStatus.kind !== "unconfirmed" && (
          <Box textStyle="caption" flexShrink={0} style={{ color: statusColor }}>
            {reminderStatus.label}
          </Box>
        )}
      </Flex>
      <Box display={{ base: "block", lg: "none" }} flexShrink={0}>
        <chakra.button
          type="button"
          onClick={onOpenDetails}
          w="100%"
          display="flex"
          alignItems="center"
          gap="8px"
          p="12px 16px"
          textAlign="left"
          bg="#fffbeb"
          borderTop="1px solid #fde68a"
          borderLeft="none"
          borderRight="none"
          borderBottom="none"
          cursor={onOpenDetails ? "pointer" : "default"}
          fontFamily="inherit"
          transitionProperty="colors"
          transitionDuration="faster"
          _active={onOpenDetails ? { bg: "#fef3c7", transitionDuration: "0ms" } : undefined}
        >
          <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#d97706", flexShrink: 0 }} />
          <span style={{ fontSize: "var(--chakra-font-sizes-sm)", fontWeight: 700, color: "#b45309" }}>
            未提出 {names.length}人
          </span>
          {reminderStatus.kind !== "unconfirmed" && (
            <span style={{ fontSize: "var(--chakra-font-sizes-xs)", color: "#b45309", opacity: 0.8 }}>
              {reminderStatus.label}
            </span>
          )}
          {onOpenDetails && (
            <span
              style={{ marginLeft: "auto", fontSize: "var(--chakra-font-sizes-md)", color: "#b45309", flexShrink: 0 }}
            >
              ›
            </span>
          )}
        </chakra.button>
      </Box>
    </>
  );
};

export type ShiftFormExportAction = {
  onClick: () => void;
  isDisabled: boolean;
  /** 出力画面を別タブで開くか。同じ画面で開く環境では、別タブの案内を出さない。 */
  opensInNewTab: boolean;
};

export const ExportButton = ({ onClick, isDisabled, opensInNewTab }: ShiftFormExportAction) => (
  <Button
    size="sm"
    variant="outline"
    onClick={onClick}
    disabled={isDisabled}
    aria-label={opensInNewTab ? "エクスポート（別タブで開きます）" : "エクスポート"}
    h={{ base: "28px", lg: "32px" }}
    minW={{ base: "28px", lg: "auto" }}
    px={{ base: 2, lg: 3 }}
  >
    <Icon boxSize={4} aria-hidden="true">
      <LuFileDown focusable="false" />
    </Icon>
    <Text as="span" display={{ base: "none", lg: "inline" }}>
      エクスポート
    </Text>
  </Button>
);

type SaveButtonProps = { compact?: boolean; isSaving?: boolean; onClick?: () => void };

export const SaveButton = ({ compact = false, isSaving = false, onClick }: SaveButtonProps) => (
  <chakra.button
    type="button"
    onClick={isSaving ? undefined : onClick}
    disabled={isSaving}
    aria-busy={isSaving}
    aria-label="下書き保存"
    bg="white"
    transitionProperty="colors"
    transitionDuration="faster"
    _active={isSaving ? undefined : { bg: "gray.100", transitionDuration: "0ms" }}
    style={{
      height: compact ? 28 : 32,
      padding: compact ? "0 8px" : "0 14px",
      color: "#3f3f46",
      border: "1px solid #d4d4d8",
      borderRadius: 6,
      cursor: isSaving ? "wait" : "pointer",
      fontSize: compact ? "var(--chakra-font-sizes-xs)" : "var(--chakra-font-sizes-sm)",
      fontWeight: 500,
      fontFamily: "inherit",
      display: "inline-flex",
      alignItems: "center",
      gap: compact ? 4 : 6,
      position: "relative",
    }}
  >
    {/* 保存中も中身を見えないまま残し、ボタンの幅を変えずにローディングを重ねる。 */}
    <Box as="span" display="inline-flex" alignItems="center" gap="inherit" visibility={isSaving ? "hidden" : "visible"}>
      <LuSave size={compact ? 14 : 16} aria-hidden="true" focusable="false" />
      {!compact && "下書き保存"}
    </Box>
    {isSaving && (
      <Box as="span" position="absolute" inset={0} display="flex" alignItems="center" justifyContent="center">
        <Spinner size="sm" color="gray.500" />
      </Box>
    )}
  </chakra.button>
);

type ConfirmButtonProps = {
  compact?: boolean;
  isConfirmed?: boolean;
  isConfirming?: boolean;
  onClick?: () => void;
  /** 確定済みの募集で、前回の通知からシフトが変わった人数。1人以上のときだけ、ボタンの右に出す。 */
  changedStaffCount?: number;
};

export const ConfirmButton = ({
  compact = false,
  isConfirmed = false,
  isConfirming = false,
  onClick,
  changedStaffCount = 0,
}: ConfirmButtonProps) => {
  const countDescriptionId = useId();
  const showsChangedStaffCount = isConfirmed && changedStaffCount > 0;
  const label = isConfirming
    ? compact
      ? "処理中"
      : "処理中"
    : compact
      ? isConfirmed
        ? "変更を通知"
        : "確定"
      : isConfirmed
        ? "変更を通知"
        : "確定";
  // 確定済みの募集では、確定ではなく通知を送り直すため、送るアイコンにする。
  const LabelIcon = isConfirmed ? LuSend : LuCircleCheck;
  return (
    <>
      <chakra.button
        type="button"
        data-tour="confirm-button"
        onClick={isConfirming ? undefined : onClick}
        disabled={isConfirming}
        aria-busy={isConfirming}
        aria-describedby={showsChangedStaffCount ? countDescriptionId : undefined}
        bg={isConfirmed ? "white" : "#0d9488"}
        transitionProperty="colors"
        transitionDuration="faster"
        _active={isConfirming ? undefined : { bg: isConfirmed ? "gray.100" : "#0f766e", transitionDuration: "0ms" }}
        style={{
          height: compact ? 28 : 32,
          padding: compact ? "0 12px" : "0 16px",
          color: isConfirmed ? "#0f766e" : "white",
          border: isConfirmed ? "1px solid #0d9488" : "none",
          borderRadius: 6,
          cursor: isConfirming ? "wait" : "pointer",
          fontSize: compact ? "var(--chakra-font-sizes-xs)" : "var(--chakra-font-sizes-sm)",
          fontWeight: 600,
          fontFamily: "inherit",
          boxShadow: isConfirmed ? "none" : "0 1px 2px rgba(13,148,136,0.25)",
          display: "inline-flex",
          alignItems: "center",
          gap: compact ? 4 : 6,
        }}
      >
        <LabelIcon size={compact ? 14 : 16} aria-hidden="true" focusable="false" />
        {label}
        {showsChangedStaffCount && <ChangedStaffCountPill count={changedStaffCount} />}
      </chakra.button>
      {/* ボタンの名前は「変更を通知」のままにし、人数は説明として読み上げる。 */}
      {showsChangedStaffCount && (
        <VisuallyHidden id={countDescriptionId}>{changedStaffCountDescription(changedStaffCount)}</VisuallyHidden>
      )}
    </>
  );
};
