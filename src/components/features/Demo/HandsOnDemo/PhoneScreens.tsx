import { Box, chakra, Flex, Text } from "@chakra-ui/react";
import type { ReactNode } from "react";
import type { ConfirmRow } from "./progress";

/** スマートフォンの枠。中の画面は幅280px、高さ540pxで描き、`scale`で全体を拡大する。 */
export const PHONE_FRAME_SIZE = { width: 300, height: 560 } as const;
export const PHONE_SCREEN_SIZE = { width: 280, height: 540 } as const;

/** 枠の大きさを変えるときに、なめらかに変える時間。 */
const RESIZE_TRANSITION = ".35s ease";

type PhoneFrameProps = {
  scale: number;
  /** 場面の途中で大きさを変えるときに、なめらかに変える。場面を開いたときの大きさには使わない。 */
  animatesResize?: boolean;
  children: ReactNode;
};

export const PhoneFrame = ({ scale, animatesResize = false, children }: PhoneFrameProps) => (
  <Box
    w={`${PHONE_FRAME_SIZE.width * scale}px`}
    h={`${PHONE_FRAME_SIZE.height * scale}px`}
    flexShrink={0}
    position="relative"
    style={animatesResize ? { transition: `width ${RESIZE_TRANSITION}, height ${RESIZE_TRANSITION}` } : undefined}
  >
    <Box
      position="absolute"
      top={0}
      left={0}
      w={`${PHONE_FRAME_SIZE.width}px`}
      h={`${PHONE_FRAME_SIZE.height}px`}
      borderRadius="36px"
      bg="gray.900"
      p="10px"
      boxShadow="xl"
      style={{
        transform: `scale(${scale})`,
        transformOrigin: "top left",
        transition: animatesResize ? `transform ${RESIZE_TRANSITION}` : undefined,
      }}
    >
      <Box w="full" h="full" borderRadius="28px" overflow="hidden" bg="white" position="relative">
        {children}
      </Box>
    </Box>
  </Box>
);

const LINE_BACKGROUND = "#8aa6c8";
const LINE_HEADER_BACKGROUND = "#7690b3";

/** お知らせの下のボタンの見た目。押せるボタンにするときも、見せるだけのときも同じにする。 */
const CTA_STYLE = {
  w: "full",
  bg: "teal.600",
  color: "white",
  borderRadius: "md",
  py: 2,
  textAlign: "center",
  fontSize: "xs",
  fontWeight: "bold",
} as const;

type LineChatProps = {
  title: string;
  children: ReactNode;
  cta: string;
  /** 渡すと、下のボタンを押せるボタンにする。 */
  onCtaClick?: () => void;
  /** 下のボタンを照らすときの目印（`data-tour`）。 */
  ctaTour: string;
};

/** LINEのトークに届いたお知らせ。文面は製品が送るお知らせと同じにする。 */
const LineChat = ({ title, children, cta, onCtaClick, ctaTour }: LineChatProps) => (
  <Box h="full" bg={LINE_BACKGROUND}>
    <Flex align="center" justify="space-between" px={4} py={3} bg={LINE_HEADER_BACKGROUND} color="white">
      <Text fontSize="sm" fontWeight="bold">
        シフトリ
      </Text>
      <Text fontSize="2xs" fontWeight="bold" px={1.5} py={0.5} borderRadius="sm" bg="green.500">
        LINE
      </Text>
    </Flex>
    <Box px={3} pt={4}>
      <Box bg="white" borderRadius="xl" boxShadow="sm">
        <Box px={4} pt={4} pb={3}>
          <Text fontSize="sm" fontWeight="bold" color="gray.900" whiteSpace="pre-line" lineHeight="1.5">
            {title}
          </Text>
          <Box h="1px" bg="gray.200" my={3} />
          {children}
        </Box>
        <Box borderTopWidth="1px" borderColor="gray.200" px={4} py={3}>
          {onCtaClick ? (
            <chakra.button
              type="button"
              {...CTA_STYLE}
              data-tour={ctaTour}
              cursor="pointer"
              _hover={{ bg: "teal.700" }}
              _focusVisible={{
                outlineWidth: "2px",
                outlineStyle: "solid",
                outlineColor: "teal.500",
                outlineOffset: "2px",
              }}
              onClick={onCtaClick}
            >
              {cta}
            </chakra.button>
          ) : (
            <Box {...CTA_STYLE} data-tour={ctaTour}>
              {cta}
            </Box>
          )}
        </Box>
      </Box>
    </Box>
  </Box>
);

type RecruitProps = {
  shopName: string;
  staffName: string;
  periodLabel: string;
  deadlineLabel: string;
  /** 「希望シフトを提出する」を押した。 */
  onCtaClick: () => void;
};

/** 提出依頼のお知らせで照らす場所の目印（`data-tour`）。スタッフの名前、提出期限、提出画面へ進むボタン。 */
export const RECRUIT_MESSAGE_TOUR_TARGETS = {
  staff: "recruit-message-staff",
  deadline: "recruit-message-deadline",
  cta: "recruit-message-cta",
} as const;

/** 募集を開始すると、スタッフに届くお知らせ。「希望シフトを提出する」を押すと、提出画面へ進む。 */
export const LineRecruitScreen = ({ shopName, staffName, periodLabel, deadlineLabel, onCtaClick }: RecruitProps) => (
  <LineChat
    title={`${shopName}\n📩 シフト提出のお願い`}
    cta="希望シフトを提出する"
    onCtaClick={onCtaClick}
    ctaTour={RECRUIT_MESSAGE_TOUR_TARGETS.cta}
  >
    <Text fontSize="xs" color="gray.900" data-tour={RECRUIT_MESSAGE_TOUR_TARGETS.staff}>
      {staffName}さん
    </Text>
    <Text fontSize="xs" color="gray.900" mt={1.5}>
      {periodLabel}の希望シフトを提出してください。
    </Text>
    <Text fontSize="xs" fontWeight="bold" color="gray.900" mt={2} data-tour={RECRUIT_MESSAGE_TOUR_TARGETS.deadline}>
      提出期限：{deadlineLabel}
    </Text>
    <Text fontSize="2xs" color="gray.500" mt={2}>
      提出後も提出期限まではリンクから訂正が可能です。
    </Text>
  </LineChat>
);

type ConfirmProps = {
  shopName: string;
  staffName: string;
  periodLabel: string;
  rows: ConfirmRow[];
};

/** 確定のお知らせで照らす場所の目印（`data-tour`）。スタッフの名前、その人の勤務、全員のシフトを見るボタン。 */
export const CONFIRM_MESSAGE_TOUR_TARGETS = {
  staff: "confirm-message-staff",
  shifts: "confirm-message-shifts",
  all: "confirm-message-all",
} as const;

/** 確定すると、スタッフに届くお知らせ。その人の勤務を日ごとに並べる。 */
export const LineConfirmScreen = ({ shopName, staffName, periodLabel, rows }: ConfirmProps) => (
  <LineChat
    title={`${shopName}\n✅ シフト確定`}
    cta="全員のシフトを確認する"
    ctaTour={CONFIRM_MESSAGE_TOUR_TARGETS.all}
  >
    <Text fontSize="xs" color="gray.900" data-tour={CONFIRM_MESSAGE_TOUR_TARGETS.staff}>
      {staffName}さん
    </Text>
    <Text fontSize="xs" color="gray.900" mt={1.5}>
      {periodLabel}のシフトが確定しました。
    </Text>
    <Box mt={3} data-tour={CONFIRM_MESSAGE_TOUR_TARGETS.shifts}>
      <Text fontSize="xs" fontWeight="bold" color="gray.900">
        ▼あなたのシフト
      </Text>
      <Flex direction="column" gap={1} mt={1.5}>
        {rows.map((row) => (
          <Flex key={row.dateLabel} justify="space-between" fontSize="xs">
            <Text color={row.timeLabel ? "gray.900" : "gray.500"}>{row.dateLabel}</Text>
            <Text fontWeight={row.timeLabel ? "bold" : "normal"} color={row.timeLabel ? "gray.900" : "gray.500"}>
              {row.timeLabel ?? "休み"}
            </Text>
          </Flex>
        ))}
      </Flex>
    </Box>
  </LineChat>
);
