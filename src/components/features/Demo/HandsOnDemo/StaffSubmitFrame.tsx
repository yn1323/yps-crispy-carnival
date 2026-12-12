import { Box, chakra } from "@chakra-ui/react";
import { useEffect, useRef } from "react";
import { PHONE_SCREEN_SIZE } from "./PhoneScreens";
import {
  buildStaffSubmitSrc,
  HANDS_ON_STAFF_SUBMIT_VIEWPORT,
  type HandsOnStaffSubmitProgress,
  isStaffSubmitDoneMessage,
  readStaffSubmitProgress,
} from "./staffSubmitEmbed";

type Props = {
  periodStart: string;
  /** 利用者が枠の中を操作できるか。自動で操作している間は操作できないようにする。 */
  interactive: boolean;
  /** 枠の中の自動操作が進んだ。終えた割合（0から1）と、いまの手順を受け取る。 */
  onProgress: (progress: HandsOnStaffSubmitProgress) => void;
  /** 枠の中で、利用者が提出し、完了の画面を見せ終えた。 */
  onDone: () => void;
};

const SCALE = PHONE_SCREEN_SIZE.width / HANDS_ON_STAFF_SUBMIT_VIEWPORT.width;

/**
 * スマートフォンの枠の中に、本物の提出画面を読み込む。
 * 中の操作は自動で進むため、その間は利用者が触れないようにし、自動の操作を終えたら提出を押せるようにする。
 */
export const StaffSubmitFrame = ({ periodStart, interactive, onProgress, onDone }: Props) => {
  const frameRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      // 同じoriginで、このiframeから届いた知らせだけを受け取る。
      if (event.origin !== window.location.origin) return;
      if (event.source !== frameRef.current?.contentWindow) return;
      const progress = readStaffSubmitProgress(event.data);
      if (progress !== null) {
        onProgress(progress);
        return;
      }
      if (!isStaffSubmitDoneMessage(event.data)) return;
      onDone();
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [onProgress, onDone]);

  return (
    <Box position="absolute" inset={0} overflow="hidden" bg="gray.50" pointerEvents={interactive ? "auto" : "none"}>
      <chakra.iframe
        ref={frameRef}
        src={buildStaffSubmitSrc(periodStart)}
        title="スタッフが希望を出す画面"
        tabIndex={interactive ? undefined : -1}
        border={0}
        display="block"
        width={`${HANDS_ON_STAFF_SUBMIT_VIEWPORT.width}px`}
        height={`${HANDS_ON_STAFF_SUBMIT_VIEWPORT.height}px`}
        style={{ transform: `scale(${SCALE})`, transformOrigin: "top left" }}
      />
    </Box>
  );
};
