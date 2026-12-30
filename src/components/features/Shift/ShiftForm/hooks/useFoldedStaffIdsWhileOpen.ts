import { useAtomValue } from "jotai";
import { useState } from "react";
import { confirmationMarksAtom } from "../stores";

const isSameKeys = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

/** たたんだまとまりの行から、まとまりに入れた人を取り出す。 */
export const toFoldedStaffIds = (rows: ReadonlyArray<{ key: string }> | undefined): ReadonlySet<string> =>
  new Set(rows?.map((row) => row.key) ?? []);

/**
 * 「休み希望」のまとまりに入れる人を、日（PCの日付選択は週）を開いたときに決め、開いている間は変えない。
 * 休み希望の人に勤務を入れても、まとまりから動かさず、次に開いたときに勤務する人の側へ移す。勤務を外したときも、次に開くまで動かさない。
 * 前回の通知は、開いたあとに読み終わることがある。読み終えたときは決め直す。
 *
 * @param openKeys 開いている日や週など。どれかが変わると決め直す。
 * @param collectFoldedStaffIds いまの勤務で、まとまりに入れる人。決め直すときだけ呼ぶ。
 */
export const useFoldedStaffIdsWhileOpen = (
  openKeys: readonly unknown[],
  collectFoldedStaffIds: () => ReadonlySet<string>,
): ReadonlySet<string> => {
  // 確定前の募集ではずっとnull。確定後は、前回の通知を読み終えるとnullでなくなる。
  const hasConfirmationMarks = useAtomValue(confirmationMarksAtom) !== null;
  const keys = [...openKeys, hasConfirmationMarks];
  const [decided, setDecided] = useState(() => ({ keys, staffIds: collectFoldedStaffIds() }));
  if (isSameKeys(decided.keys, keys)) return decided.staffIds;
  const next = { keys, staffIds: collectFoldedStaffIds() };
  setDecided(next);
  return next.staffIds;
};
