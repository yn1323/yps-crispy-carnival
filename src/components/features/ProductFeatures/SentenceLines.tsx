import { Box } from "@chakra-ui/react";
import { splitJapaneseSentences } from "@/src/lib/japaneseSentences";

/** 句点を残し、文ごとに改行して表示する。 */
export function SentenceLines({ text }: { text: string }) {
  return splitJapaneseSentences(text).map((sentence) => (
    <Box key={sentence} as="span" display="block" wordBreak="auto-phrase">
      {sentence}
    </Box>
  ));
}

/** 文節ごとにinline-blockで並べ、文節の途中で折り返さないようにする。 */
export function PhraseLines({ phrases }: { phrases: string[] }) {
  return phrases.map((phrase) => (
    <Box key={phrase} as="span" display="inline-block">
      {phrase}
    </Box>
  ));
}
