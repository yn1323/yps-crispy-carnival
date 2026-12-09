import { Box } from "@chakra-ui/react";
import { splitJapaneseSentences } from "@/src/lib/japaneseSentences";

/**
 * 1文ずつ改行して表示する。スマホで単語の途中から次の行へ送られるのを防ぐ。
 * 体言止めの短い文を並べる場所では、withoutPeriodで文末の句点を表示しない。
 */
export function SentenceLines({ text, withoutPeriod = false }: { text: string; withoutPeriod?: boolean }) {
  return splitJapaneseSentences(text).map((sentence) => (
    <Box key={sentence} as="span" display="block">
      {withoutPeriod ? sentence.replace(/。$/, "") : sentence}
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
