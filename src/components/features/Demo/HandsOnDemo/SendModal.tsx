import { Badge, Box, Flex, Icon, Image, Text, useBreakpointValue } from "@chakra-ui/react";
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { IconType } from "react-icons";
import { LuCalendarCheck, LuCheck, LuMail, LuPlay, LuPointer, LuUsers } from "react-icons/lu";
import { Button } from "@/src/components/ui/Button";
import { Tour, type TourHandle, type TourStep } from "@/src/components/ui/Tour";
import type { HandsOnScene } from "./flow";
import { HandsOnTourNextContext, HandsOnTourTooltip } from "./HandsOnTourTooltip";
import { HANDS_ON_PRESS_TARGET_ATTRIBUTE } from "./motion";
import {
  CONFIRM_MESSAGE_TOUR_TARGETS,
  LineConfirmScreen,
  LineRecruitScreen,
  PHONE_FRAME_SIZE,
  PhoneFrame,
  RECRUIT_MESSAGE_TOUR_TARGETS,
} from "./PhoneScreens";
import type { ConfirmRow } from "./progress";
import { StaffSubmitFrame } from "./StaffSubmitFrame";
import type { HandsOnStaffSubmitProgress, HandsOnStaffSubmitStep } from "./staffSubmitEmbed";
import { HANDS_ON_TOUR_Z_INDEX, type HandsOnTourStepData } from "./tourSteps";

export type SendScene = Extract<
  HandsOnScene,
  "sent" | "staffMessage" | "staffAnswer" | "collected" | "confirmSent" | "confirmMessage"
>;

const SEND_SCENES: readonly SendScene[] = [
  "sent",
  "staffMessage",
  "staffAnswer",
  "collected",
  "confirmSent",
  "confirmMessage",
];
export const isSendScene = (scene: HandsOnScene): scene is SendScene =>
  (SEND_SCENES as readonly HandsOnScene[]).includes(scene);

type FlightScene = Extract<SendScene, "sent" | "collected" | "confirmSent">;

/**
 * シフトリとスタッフの間をアイコンが飛ぶ場面。見出しはシフトリを主語にして書く。
 * 飛ぶ動きを終えると、見出しの場所が、次の場面へ進むボタン（`next`）に入れ替わる。
 */
const FLIGHT_SCENES: Record<FlightScene, { title: string; next: string; icon: IconType; reverse: boolean }> = {
  sent: { title: "提出依頼を自動で送ります", next: "提出依頼のLINEを見てみる", icon: LuMail, reverse: false },
  collected: { title: "希望シフトが届きました", next: "回収したシフトを見る", icon: LuCalendarCheck, reverse: true },
  confirmSent: { title: "確定したシフトを自動で送ります", next: "確定したシフトを見る", icon: LuMail, reverse: false },
};

const isFlightScene = (scene: SendScene): scene is FlightScene => scene in FLIGHT_SCENES;

/** 送る場面の両端。左はシフトリ（ロゴ）、右はスタッフ（背景のないアイコン）。届いた側にチェックを出す。 */
const Endpoint = ({ icon, label, badge }: { icon?: IconType; label: string; badge: boolean }) => (
  <Flex direction="column" align="center" gap={2} w={{ base: "72px", md: "96px" }} flexShrink={0}>
    <Box position="relative">
      <Flex boxSize={{ base: 14, md: 20 }} align="center" justify="center" color="teal.700">
        {icon ? (
          <Icon as={icon} boxSize={{ base: 10, md: 14 }} strokeWidth={1.6} aria-hidden />
        ) : (
          <Image src="/logo192.webp" alt="" boxSize={{ base: 11, md: 14 }} />
        )}
      </Flex>
      {badge && (
        <Flex
          position="absolute"
          right={-1}
          top={-1}
          boxSize={7}
          borderRadius="full"
          bg="green.500"
          color="white"
          align="center"
          justify="center"
          borderWidth="3px"
          borderColor="white"
          style={{ animation: "hodPop .45s ease-out 2.7s both" }}
          aria-hidden
        >
          <Icon as={LuCheck} boxSize={3.5} strokeWidth={3} />
        </Flex>
      )}
    </Box>
    <Text fontSize="sm" fontWeight="bold" color="gray.700">
      {label}
    </Text>
  </Flex>
);

/** 両端のアイコンの中心の、行の下からの高さ。名前、名前との間、アイコンの半分の合計。 */
const ENDPOINT_CENTER_FROM_BOTTOM = { base: 21 + 8 + 28, md: 21 + 8 + 40 } as const;
const FLYING_ICON_SIZE = 40;

/** アイコンが飛び終える時間（ミリ秒）。0.3秒待ってから、2.4秒かけて飛ぶ。 */
const FLIGHT_END_MS = 2700;

/** シフトリとスタッフの間を、お知らせのアイコンが1つ、大きな放物線を描いてゆっくり飛ぶ。 */
const ArcFlight = ({ icon, reverse }: { icon: IconType; reverse: boolean }) => {
  // スマートフォンでも両端のアイコンが枠に収まるよう、飛ぶ距離と高さを縮める。
  const isWide = useBreakpointValue({ base: false, md: true }) ?? true;
  const lane = isWide ? 320 : 150;
  const height = isWide ? 230 : 170;
  // 線は両端のアイコンの中心の高さに置く。アイコンは線の上から飛び立ち、飛ぶ場所の上の近くまで上がる。
  const lineTop = height - (isWide ? ENDPOINT_CENTER_FROM_BOTTOM.md : ENDPOINT_CENTER_FROM_BOTTOM.base);
  const iconTop = lineTop - FLYING_ICON_SIZE / 2;
  const rise = iconTop - 4;
  const travel = lane - FLYING_ICON_SIZE;
  return (
    <Box position="relative" w={`${lane}px`} h={`${height}px`} flexShrink={0} aria-hidden>
      <Box
        position="absolute"
        left={0}
        right={0}
        top={`${lineTop - 1}px`}
        borderTopWidth="2px"
        borderStyle="dashed"
        borderColor="gray.200"
      />
      <Box
        position="absolute"
        left={0}
        top={`${iconTop}px`}
        style={
          {
            "--travel": `${travel}px`,
            "--rise": `${rise}px`,
            animation: `${reverse ? "hodArcXBack" : "hodArcX"} 2.4s linear .3s both`,
          } as CSSProperties
        }
      >
        <Box style={{ animation: "hodArcY 2.4s .3s both" }}>
          {/* 背景を付けず、アイコンだけを飛ばす。中を白で塗り、下の点線が透けないようにする。 */}
          <Flex boxSize={10} color="teal.600" align="center" justify="center">
            <Icon as={icon} boxSize={10} strokeWidth={1.6} fill="white" />
          </Flex>
        </Box>
      </Box>
    </Box>
  );
};

/** 見出しとボタンを入れ替える場所の高さ。入れ替えても、モーダルの高さを変えない。 */
const FLIGHT_FOOTER_HEIGHT = "52px";

/** 押すと、次の場面へ進むボタン。出したときにフォーカスを移し、キーボードでもすぐ押せるようにする。 */
const focusOnMount = (button: HTMLButtonElement | null) => button?.focus({ preventScroll: true });

/** アイコンが飛ぶ場面。飛び終えたら、見出しの場所に次の場面へ進むボタンを出す。 */
const FlightView = ({ scene, onNext }: { scene: FlightScene; onNext: () => void }) => {
  const [landed, setLanded] = useState(false);
  const { title, next, icon, reverse } = FLIGHT_SCENES[scene];
  useEffect(() => {
    const timer = window.setTimeout(() => setLanded(true), FLIGHT_END_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <Flex direction="column" align="center" gap={{ base: 6, md: 8 }} w="full">
      {/* 線を両端のアイコンの中心にそろえるため、下にそろえる。 */}
      <Flex align="flex-end" justify="center" gap={{ base: 0, md: 2 }} w="full">
        <Endpoint label="シフトリ" badge={scene === "collected"} />
        <ArcFlight icon={icon} reverse={reverse} />
        <Endpoint icon={LuUsers} label="スタッフ" badge={scene === "confirmSent"} />
      </Flex>
      <Flex minH={FLIGHT_FOOTER_HEIGHT} align="center" justify="center">
        {landed ? (
          <Box style={{ animation: "hodFadeUp .35s ease-out both" }}>
            <Button
              ref={focusOnMount}
              colorPalette="teal"
              h={FLIGHT_FOOTER_HEIGHT}
              px={8}
              borderRadius="lg"
              fontSize="md"
              fontWeight="bold"
              onClick={onNext}
              {...{ [HANDS_ON_PRESS_TARGET_ATTRIBUTE]: "" }}
            >
              {next}
            </Button>
          </Box>
        ) : (
          <Text
            role="status"
            fontSize={{ base: "lg", md: "xl" }}
            fontWeight="bold"
            color="gray.900"
            lineHeight="1.4"
            textAlign="center"
            style={{ animation: "hodFadeUp .45s ease-out both" }}
          >
            {title}
          </Text>
        )}
      </Flex>
    </Flex>
  );
};

/** 自動で操作している場面のラベル。スタッフが希望を出す場面で、提出画面を自動で操作している間だけ出す。 */
const AUTO_PLAY_LABEL = "自動で再生中";
const AUTO_PLAY_BADGE_HEIGHT = 28;

const AutoPlayBadge = () => (
  <Badge
    colorPalette="teal"
    variant="subtle"
    size="lg"
    minH={`${AUTO_PLAY_BADGE_HEIGHT}px`}
    bg="teal.50"
    color="teal.700"
    borderRadius="full"
    px={3}
    gap={1.5}
    fontWeight="bold"
    flexShrink={0}
  >
    <Icon as={LuPlay} boxSize={3} fill="currentColor" aria-hidden />
    {AUTO_PLAY_LABEL}
  </Badge>
);

/** 枠の下の線。提出画面の自動操作の進み具合に合わせて、左から伸ばす。 */
const AutoPlayProgress = ({ progress }: { progress: number }) => (
  <Box position="absolute" left={0} right={0} bottom={0} h="4px" bg="gray.100" aria-hidden>
    <Box
      h="full"
      bg="teal.600"
      transformOrigin="left"
      style={{ transform: `scaleX(${progress})`, transition: "transform .6s ease-out" }}
    />
  </Box>
);

type PhoneNoticeProps = {
  /** 画面の上に出すか、下に出すか。 */
  placement: "top" | "bottom";
  /** 説明は白い地、操作を促す知らせはtealの地にする。 */
  tone: "info" | "action";
  /** 文の前に置くアイコンか番号。 */
  lead: ReactNode;
  children: ReactNode;
};

/** スマートフォンの画面に重ねて出す、短い知らせ。見せるだけにし、後ろの画面の操作を妨げない。 */
const PhoneNotice = ({ placement, tone, lead, children }: PhoneNoticeProps) => (
  <Flex
    role="status"
    position="absolute"
    left="10px"
    right="10px"
    top={placement === "top" ? "10px" : undefined}
    bottom={placement === "bottom" ? "18px" : undefined}
    zIndex={1}
    align="center"
    gap="7px"
    px="10px"
    py="9px"
    borderRadius="10px"
    bg={tone === "action" ? "teal.600" : "white"}
    color={tone === "action" ? "white" : "gray.800"}
    borderWidth={tone === "action" ? 0 : "1px"}
    borderColor="gray.200"
    boxShadow="0 8px 20px rgba(0, 0, 0, .18)"
    // いちばん長い説明も1行に収まるよう、お知らせの本文（xs）より少しだけ小さくする。合うトークンがないため、pxで指定する。
    fontSize="11px"
    fontWeight="bold"
    lineHeight="1.45"
    wordBreak="auto-phrase"
    pointerEvents="none"
    style={{ animation: "hodFadeUp .3s ease-out both" }}
  >
    {lead}
    <Text>{children}</Text>
  </Flex>
);

const PointerLead = () => <Icon as={LuPointer} boxSize="15px" strokeWidth={2.4} flexShrink={0} aria-hidden />;

const NumberLead = ({ no }: { no: number }) => (
  <Flex
    boxSize="18px"
    borderRadius="full"
    bg="teal.600"
    color="white"
    align="center"
    justify="center"
    fontSize="2xs"
    flexShrink={0}
  >
    {no}
  </Flex>
);

/** 押す場所を光の輪で示したあとに出す、操作を促す知らせ。 */
const PressPrompt = () => (
  <PhoneNotice placement="bottom" tone="action" lead={<PointerLead />}>
    ボタンをクリックしてみよう
  </PhoneNotice>
);

/** スタッフが希望を出す場面で、自動の操作の手順に合わせて画面の上に出す説明。 */
const STAFF_ANSWER_NOTES: Partial<Record<HandsOnStaffSubmitStep, { no: number; text: string }>> = {
  choose: { no: 1, text: "希望する日と時間を選びます" },
  memo: { no: 2, text: "管理者に伝えたいことはメモに書きます" },
  remove: { no: 3, text: "×で休みに戻します" },
};

/**
 * 自動で操作している間は、いまの手順の説明を画面の上に出す。自動の操作を終えたら、説明の代わりに、
 * 提出を押すよう画面の下で促す。提出したあとの完了の画面には、何も重ねない。
 */
const StaffAnswerNotice = ({ step }: { step: HandsOnStaffSubmitStep }) => {
  if (step === "submit") return <PressPrompt />;
  const note = STAFF_ANSWER_NOTES[step];
  if (!note) return null;
  return (
    <PhoneNotice key={step} placement="top" tone="info" lead={<NumberLead no={note.no} />}>
      {note.text}
    </PhoneNotice>
  );
};

/**
 * お知らせで照らして説明する場所と文。「次へ」で1つずつ進める。
 * 文が1文だけのときは見出しを付けず、見出しと同じ強さで見せる。
 * press：「次へ」を出さず、照らしたボタンを押して次の場面へ進む。添える文で、押すよう促す。
 * note：本文の下に、小さめの灰色の文字で添える注記。
 */
type PhoneTourNote = { target: string; text: string; press?: string; note?: string };

/** スタッフに届いた提出依頼のお知らせ。最後の「希望シフトを提出する」は、照らしている間は押しても進める。 */
const RECRUIT_MESSAGE_NOTES: PhoneTourNote[] = [
  { target: RECRUIT_MESSAGE_TOUR_TARGETS.staff, text: "スタッフごとに専用のお知らせが届きます" },
  { target: RECRUIT_MESSAGE_TOUR_TARGETS.deadline, text: "お知らせには提出期限が入ります" },
  { target: RECRUIT_MESSAGE_TOUR_TARGETS.cta, text: "リンクから提出画面へ進みます" },
];

/**
 * スタッフに届いた確定のお知らせ。最後は「全員のシフトを確認する」を押してもらい、閲覧だけのシフト画面へ進む。
 * くわしく表示では、お知らせにポジションが出ないことを、勤務の説明に添える。
 */
const buildConfirmMessageNotes = (showsPositionNote: boolean): PhoneTourNote[] => [
  { target: CONFIRM_MESSAGE_TOUR_TARGETS.staff, text: "スタッフごとにシフトが届きます" },
  {
    target: CONFIRM_MESSAGE_TOUR_TARGETS.shifts,
    text: "自分の勤務日と勤務時間が表示されます。",
    note: showsPositionNote ? "ポジションは「全員のシフトを確認する」から見られます。" : undefined,
  },
  {
    target: CONFIRM_MESSAGE_TOUR_TARGETS.all,
    text: "このボタンから全員の確定シフトを確認できます。",
    press: "ボタンを押してみましょう。",
  },
];

/**
 * 吹き出しと照らす場所の間。PCでは吹き出しをスマートフォンの枠の右に出すため、照らす場所から枠の外まで離し、枠に重ねない。
 * 右に入らない幅では、吹き出しは上か下に出るため、離さない。
 */
const PHONE_TOUR_OFFSET = { base: 10, lg: 56 } as const;

const buildPhoneTourSteps = (notes: PhoneTourNote[], offset: number): TourStep[] =>
  notes.map(({ target, text, press, note }) => ({
    target: `[data-tour="${target}"]`,
    placement: "right",
    offset,
    // 押すよう促す文を添えるときは、説明を見出しにして、促す文を本文にする。
    ...(press ? { title: text, content: press } : { content: text }),
    data: { showsNext: !press, note } satisfies HandsOnTourStepData,
  }));

/** 枠を開く動きを終えてから照らす。動きの途中で照らすと、照らす場所がずれる。 */
const PHONE_TOUR_DELAY_MS = 600;

/** お知らせを照らす案内。シフト表の吹き出しと同じく、照らした所のほかは暗くし、押しても反応しない。 */
const PhoneTour = ({ notes, onNext }: { notes: PhoneTourNote[]; onNext: () => void }) => {
  const tourRef = useRef<TourHandle>(null);
  const [isReady, setReady] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const offset = useBreakpointValue(PHONE_TOUR_OFFSET) ?? PHONE_TOUR_OFFSET.base;
  const steps = useMemo(() => buildPhoneTourSteps(notes, offset), [notes, offset]);
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), PHONE_TOUR_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const handleNext = useCallback(() => {
    if (stepIndex < steps.length - 1) {
      setStepIndex(stepIndex + 1);
      return;
    }
    // 吹き出しの部品を片付けてから、次の場面へ進める。
    tourRef.current?.skip();
    onNext();
  }, [stepIndex, steps.length, onNext]);
  if (!isReady) return null;
  return (
    <HandsOnTourNextContext.Provider value={handleNext}>
      <Tour
        ref={tourRef}
        run
        steps={steps}
        stepIndex={stepIndex}
        tooltipComponent={HandsOnTourTooltip}
        options={{ zIndex: HANDS_ON_TOUR_Z_INDEX }}
        blocksOverlayClicks
      />
    </HandsOnTourNextContext.Provider>
  );
};

/** モーダルの外の余白と内側の余白の合計（縦と横）。スマートフォンの枠を、残りいっぱいまで大きくする。 */
const PHONE_RESERVED = { height: 16 * 2 + 24 * 2, width: 16 * 2 + 20 * 2 } as const;
/** 「自動で再生中」のラベルと、枠との間の高さ。 */
const AUTO_PLAY_BADGE_RESERVED_HEIGHT = AUTO_PLAY_BADGE_HEIGHT + 16;
const MIN_PHONE_SCALE = 0.6;

const usePhoneScale = (area: RefObject<HTMLElement | null>, showsBadge: boolean) => {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const element = area.current;
    if (!element) return;
    const reservedHeight = PHONE_RESERVED.height + (showsBadge ? AUTO_PLAY_BADGE_RESERVED_HEIGHT : 0);
    const update = () => {
      const byHeight = (element.clientHeight - reservedHeight) / PHONE_FRAME_SIZE.height;
      const byWidth = (element.clientWidth - PHONE_RESERVED.width) / PHONE_FRAME_SIZE.width;
      setScale(Math.max(MIN_PHONE_SCALE, Math.min(byHeight, byWidth)));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [area, showsBadge]);
  return scale;
};

type PhoneScene = Exclude<SendScene, FlightScene>;

type PhoneViewProps = {
  scene: PhoneScene;
  area: RefObject<HTMLElement | null>;
  shopName: string;
  staffName: string;
  periodLabel: string;
  deadlineLabel: string;
  periodStart: string;
  confirmRows: ConfirmRow[];
  showsPositionNote: boolean;
  onNext: () => void;
};

/** スタッフのスマートフォンに届いたお知らせと、スタッフの提出画面を、見出しを付けずに大きく見せる。 */
const PhoneView = ({
  scene,
  area,
  shopName,
  staffName,
  periodLabel,
  deadlineLabel,
  periodStart,
  confirmRows,
  showsPositionNote,
  onNext,
}: PhoneViewProps) => {
  const [staffProgress, setStaffProgress] = useState<HandsOnStaffSubmitProgress>({ progress: 0, step: "choose" });
  const confirmMessageNotes = useMemo(() => buildConfirmMessageNotes(showsPositionNote), [showsPositionNote]);
  // 提出画面を自動で操作している間だけ、「自動で再生中」と下の線を出す。提出を押す番になったら外す。
  const isAutoPlaying = scene === "staffAnswer" && staffProgress.step !== "submit" && staffProgress.step !== "update";
  const scale = usePhoneScale(area, isAutoPlaying);

  return (
    <Box position="relative" overflow="hidden" bg="white" borderRadius="2xl" boxShadow="2xl" px={5} py={6}>
      <Flex direction="column" align="center" gap={4} style={{ animation: "hodFadeUp .4s ease-out both" }}>
        {isAutoPlaying && <AutoPlayBadge />}
        {/* 提出を押す番になると「自動で再生中」を外し、空いた分だけ枠をなめらかに大きくする。 */}
        <PhoneFrame scale={scale} animatesResize={scene === "staffAnswer"}>
          {scene === "staffMessage" && (
            <LineRecruitScreen
              shopName={shopName}
              staffName={staffName}
              periodLabel={periodLabel}
              deadlineLabel={deadlineLabel}
              onCtaClick={onNext}
            />
          )}
          {scene === "staffAnswer" && (
            <>
              <StaffSubmitFrame
                periodStart={periodStart}
                interactive={staffProgress.step === "submit"}
                onProgress={setStaffProgress}
                onDone={onNext}
              />
              <StaffAnswerNotice step={staffProgress.step} />
            </>
          )}
          {scene === "confirmMessage" && (
            <LineConfirmScreen
              shopName={shopName}
              staffName={staffName}
              periodLabel={periodLabel}
              rows={confirmRows}
              onCtaClick={onNext}
            />
          )}
        </PhoneFrame>
      </Flex>
      {isAutoPlaying && <AutoPlayProgress progress={staffProgress.progress} />}
      {scene === "staffMessage" && <PhoneTour notes={RECRUIT_MESSAGE_NOTES} onNext={onNext} />}
      {scene === "confirmMessage" && <PhoneTour notes={confirmMessageNotes} onNext={onNext} />}
    </Box>
  );
};

type Props = {
  scene: SendScene;
  shopName: string;
  staffName: string;
  periodLabel: string;
  deadlineLabel: string;
  periodStart: string;
  confirmRows: ConfirmRow[];
  /** 確定のお知らせの説明に、ポジションは「全員のシフトを確認する」から見られることを添えるか。くわしく表示で添える。 */
  showsPositionNote: boolean;
  /** 場面の中で、次へ進む操作をした。 */
  onNext: () => void;
};

/**
 * 送る場面とお知らせを、中央のモーダルで見せる。どの場面も、利用者の操作で次の場面へ進む。
 * アイコンが飛ぶ場面は、飛び終えると見出しの場所にボタンを出す。お知らせは、押す場所を光の輪で示す。
 */
export const SendModal = ({ scene, ...props }: Props) => {
  const areaRef = useRef<HTMLDivElement | null>(null);

  return (
    <Flex
      ref={areaRef}
      position="absolute"
      inset={0}
      zIndex={20}
      align="center"
      justify="center"
      bg="blackAlpha.500"
      backdropFilter="blur(2px)"
      px={4}
      style={{ animation: "hodSceneIn .3s ease-out both" }}
    >
      {isFlightScene(scene) ? (
        <Box
          position="relative"
          overflow="hidden"
          w="full"
          maxW="680px"
          bg="white"
          borderRadius="2xl"
          boxShadow="2xl"
          px={{ base: 5, md: 10 }}
          py={{ base: 8, md: 12 }}
        >
          <FlightView key={scene} scene={scene} onNext={props.onNext} />
        </Box>
      ) : (
        <PhoneView key={scene} scene={scene} area={areaRef} {...props} />
      )}
    </Flex>
  );
};
