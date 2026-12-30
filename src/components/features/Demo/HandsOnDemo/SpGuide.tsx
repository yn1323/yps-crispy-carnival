import { Box, chakra, Flex, Portal, Text } from "@chakra-ui/react";
import { type ReactNode, useEffect, useState } from "react";
import { Button } from "@/src/components/ui/Button";
import { HANDS_ON_ROOT_ATTRIBUTE } from "./motion";
import { StepCircle } from "./StepCircle";
import { HANDS_ON_TOUR_Z_INDEX, type HandsOnSpGuideStep } from "./tourSteps";

/**
 * 暗くする面の重なり順。照らす場所が、シフト表、メニュー、ダイアログのどこにあるかで変える。
 * シフト表では見出しの行より下に置き、案内の間も、上の段の手順と「最初からやり直す」を押せるようにする。
 * メニュー（1000）とダイアログ（1400）の中を照らすときは、その上に置き、メニューやダイアログのほかの所も暗くする。
 */
const DIM_Z_INDEX = { board: HANDS_ON_TOUR_Z_INDEX, menu: 1100, dialog: 1450 } as const;
/** 下の案内は、暗くした面とダイアログの上に出す。 */
const BAR_Z_INDEX = 1460;
/** PCの吹き出しで暗くする面と同じ濃さ。 */
const DIM_COLOR = "rgba(0, 0, 0, 0.45)";
/** 照らす場所のまわりにあける余白と、角の丸み。 */
const SPOT_PADDING_PX = 6;
const SPOT_RADIUS_PX = 12;
/** 下の案内と、画面の下端の間。 */
const BAR_BOTTOM_PX = 12;
/** 下の案内の上に空ける間。シフト表とダイアログの下に、案内の高さとこの間を足し、最後のカードとボタンを案内に隠さない。 */
const BAR_GAP_PX = 12;
/** 暗くした面と下の案内に付ける目印。ここで押した操作を、メニューとダイアログへ伝えないために使う。 */
const GUIDE_ATTRIBUTE = "data-hands-on-sp-guide";
/** 隠した上の行を表示するために、表を上端へ戻し直す間隔と回数。 */
const REVEAL_RETRY_MS = 400;
const REVEAL_RETRY_LIMIT = 5;
const OPEN_SELECT = '[data-scope="select"][data-part="content"][data-state="open"]';
const SHIFT_LIST = `[${HANDS_ON_ROOT_ATTRIBUTE}] [data-tour="shift-grid"]`;

type Layer = keyof typeof DIM_Z_INDEX;
type Spot = { x: number; y: number; width: number; height: number; layer: Layer };

/** 照らす場所。見つからないとき、隠れているとき、時刻の一覧を開いているときはnullにして、暗くしない。 */
const readSpot = (selector: string): Spot | null => {
  // 時刻の一覧はダイアログの中に開くため、暗くした面の下に入る。開いている間は暗くせず、一覧から選べるようにする。
  if (document.querySelector(OPEN_SELECT)) return null;
  const target = document.querySelector(selector);
  // スクロールで隠した上の行の中にあるときは、表を上端へ戻して表示するまで待つ。
  if (!target || target.closest("[data-chrome-hidden]")) return null;
  const rect = target.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  const layer: Layer = target.closest('[role="dialog"]')
    ? "dialog"
    : target.closest('[data-scope="menu"][data-part="content"]')
      ? "menu"
      : "board";
  return { x: rect.left, y: rect.top, width: rect.width, height: rect.height, layer };
};

const isSameSpot = (a: Spot | null, b: Spot | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height &&
    a.layer === b.layer);

/** 画面全体を覆い、照らす場所だけを角の丸い四角でくり抜く形。くり抜いた所は押した操作が後ろへ届く。 */
const buildDimPath = ({ x, y, width, height }: Spot) => {
  const left = x - SPOT_PADDING_PX;
  const top = y - SPOT_PADDING_PX;
  const right = x + width + SPOT_PADDING_PX;
  const bottom = y + height + SPOT_PADDING_PX;
  const r = Math.min(SPOT_RADIUS_PX, (right - left) / 2, (bottom - top) / 2);
  const hole = `M${left + r} ${top}H${right - r}A${r} ${r} 0 0 1 ${right} ${top + r}V${bottom - r}A${r} ${r} 0 0 1 ${right - r} ${bottom}H${left + r}A${r} ${r} 0 0 1 ${left} ${bottom - r}V${top + r}A${r} ${r} 0 0 1 ${left + r} ${top}Z`;
  return `M0 0H99999V99999H0Z ${hole}`;
};

/** シフト表をスクロールしている入れ物。表示によって、表そのものか、そのすぐ外側の入れ物がスクロールする。 */
const findScroller = (list: Element) => {
  for (let node: Element | null = list; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
};

/** 照らす場所を、スクロールやダイアログの動きに合わせて追う。 */
const useSpot = (selector: string, enabled: boolean) => {
  const [spot, setSpot] = useState<Spot | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    const track = () => {
      const next = readSpot(selector);
      setSpot((current) => (isSameSpot(current, next) ? current : next));
      frame = window.requestAnimationFrame(track);
    };
    track();
    return () => window.cancelAnimationFrame(frame);
  }, [selector, enabled]);
  return enabled ? spot : null;
};

type Props = {
  step: HandsOnSpGuideStep;
  todoCount: number;
  /** まわりを暗くして、照らす場所だけを押せるようにするか。案内を終えて自由に操作するときは暗くしない。 */
  dims: boolean;
  /** 案内のすぐ上に出す知らせ。 */
  notice: ReactNode;
  onNext: () => void;
};

/**
 * スマートフォンの案内。画面の下に浮かせて、いまの手順を1つだけ出す。ダイアログやメニューを開いている間も同じ場所に出す。
 * 押す場所は、まわりを暗くして照らす。暗くした所は押しても反応しない。
 */
export const SpGuide = ({ step, todoCount, dims, notice, onNext }: Props) => {
  const spot = useSpot(step.target, dims);
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const [barHeight, setBarHeight] = useState(0);

  useEffect(() => {
    if (!bar) return;
    const observer = new ResizeObserver(() => setBarHeight(bar.offsetHeight));
    observer.observe(bar);
    return () => observer.disconnect();
  }, [bar]);

  // 暗くした面と案内を押しても、開いているメニューやダイアログを閉じない。どちらも外側の押下で閉じるため、
  // 押下をここで止めて伝えない。「次へ」は押下のあとのclickで動く。
  useEffect(() => {
    const keepLayersOpen = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(`[${GUIDE_ATTRIBUTE}]`)) event.stopPropagation();
    };
    window.addEventListener("pointerdown", keepLayersOpen, true);
    return () => window.removeEventListener("pointerdown", keepLayersOpen, true);
  }, []);

  // 手順が変わったら、押す場所を見える位置へ移す。
  useEffect(() => {
    if (!dims) return;
    let timer = 0;
    let revealCount = 0;
    const bringIntoView = () => {
      const target = document.querySelector(step.target);
      const list = document.querySelector(SHIFT_LIST);
      if (!target || !list) return;
      // スクロールで隠した上の行は、表を上端まで戻すと表示される。
      // ダイアログを閉じると、開く前に押したカードへフォーカスが戻り、表がまた下へスクロールすることがある。
      // そのため、表示されるまで、間を置いて確かめ直す。
      if (target.closest("[data-chrome-hidden]")) {
        findScroller(list)?.scrollTo({ top: 0, behavior: "smooth" });
        revealCount += 1;
        if (revealCount < REVEAL_RETRY_LIMIT) timer = window.setTimeout(bringIntoView, REVEAL_RETRY_MS);
        return;
      }
      if (revealCount === 0 && list.contains(target)) target.scrollIntoView({ block: "center", behavior: "smooth" });
    };
    bringIntoView();
    return () => window.clearTimeout(timer);
  }, [step.target, dims]);

  const reservedSpace = `calc(${barHeight + BAR_BOTTOM_PX + BAR_GAP_PX}px + env(safe-area-inset-bottom))`;

  return (
    <Portal>
      {/* シフト表とダイアログの下に、案内の分の余白を足す。 */}
      <style>{`${SHIFT_LIST}, [data-scope="dialog"][data-part="positioner"] { padding-bottom: ${reservedSpace}; }`}</style>
      {spot && (
        <chakra.svg
          {...{ [GUIDE_ATTRIBUTE]: "" }}
          aria-hidden
          position="fixed"
          inset={0}
          w="100%"
          h="100%"
          zIndex={DIM_Z_INDEX[spot.layer]}
          pointerEvents="none"
          touchAction="none"
        >
          {/* 暗くした所だけが押下を受け、くり抜いた所は後ろの操作へ通す。 */}
          <path d={buildDimPath(spot)} fill={DIM_COLOR} fillRule="evenodd" style={{ pointerEvents: "auto" }} />
        </chakra.svg>
      )}
      <Box
        ref={setBar}
        {...{ [GUIDE_ATTRIBUTE]: "" }}
        as="section"
        aria-label="やること"
        position="fixed"
        left={3}
        right={3}
        bottom={`calc(${BAR_BOTTOM_PX}px + env(safe-area-inset-bottom))`}
        zIndex={BAR_Z_INDEX}
        // ダイアログを開いている間は画面全体の押下が止まるため、案内では押下を受け直し、後ろのダイアログの外側へ通さない。
        pointerEvents="auto"
      >
        {notice && (
          // 知らせは見せるだけにし、重なったカードやボタンを押せるようにする。
          <Box
            position="absolute"
            bottom="calc(100% + 8px)"
            left="50%"
            transform="translateX(-50%)"
            pointerEvents="none"
          >
            {notice}
          </Box>
        )}
        <Flex
          align="center"
          gap={3}
          px={3.5}
          py={3}
          bg="white"
          borderRadius="2xl"
          boxShadow="0 10px 30px rgba(0, 0, 0, .25)"
        >
          <StepCircle no={step.todo + 1} state="current" />
          <Box flex={1} minW={0} aria-live="polite">
            <Box key={step.title} animation="hodFadeUp .3s ease-out both" _motionReduce={{ animation: "none" }}>
              <Text textStyle="sm" fontWeight={700} color="gray.900" lineHeight="1.5" wordBreak="auto-phrase">
                {step.title}
              </Text>
              {step.content && (
                <Text mt={0.5} textStyle="xs" color="gray.600">
                  {step.content}
                </Text>
              )}
            </Box>
          </Box>
          {step.showsNext ? (
            <Button size="sm" colorPalette="teal" minH="44px" flexShrink={0} onClick={onNext}>
              次へ
            </Button>
          ) : (
            <Text
              textStyle="caption"
              fontWeight={600}
              color="gray.400"
              fontVariantNumeric="tabular-nums"
              flexShrink={0}
            >
              {step.todo + 1} / {todoCount}
            </Text>
          )}
        </Flex>
      </Box>
    </Portal>
  );
};
