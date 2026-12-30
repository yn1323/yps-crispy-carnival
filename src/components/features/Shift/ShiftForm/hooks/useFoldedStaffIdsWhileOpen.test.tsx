// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { confirmationMarksAtom } from "../stores";
import { useFoldedStaffIdsWhileOpen } from "./useFoldedStaffIdsWhileOpen";

type Props = { date: string; foldedNow: string[] };

const renderFoldedStaffIds = (initialProps: Props) => {
  const store = createStore();
  const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;
  const result = renderHook(
    ({ date, foldedNow }: Props) => useFoldedStaffIdsWhileOpen([date], () => new Set(foldedNow)),
    { wrapper, initialProps },
  );
  return { ...result, store };
};

describe("useFoldedStaffIdsWhileOpen", () => {
  it("開いている間は、勤務を入れても外しても、まとまりに入れる人を変えない", () => {
    const { result, rerender } = renderFoldedStaffIds({ date: "2026-12-09", foldedNow: ["a", "b"] });
    expect([...result.current]).toEqual(["a", "b"]);

    // aに勤務を入れ、cの勤務を外した。
    rerender({ date: "2026-12-09", foldedNow: ["b", "c"] });

    expect([...result.current]).toEqual(["a", "b"]);
  });

  it("ほかの日を開くと、そのときの勤務で決め直す。戻ったときも決め直す", () => {
    const { result, rerender } = renderFoldedStaffIds({ date: "2026-12-09", foldedNow: ["a", "b"] });
    rerender({ date: "2026-12-09", foldedNow: ["b"] });

    rerender({ date: "2026-12-10", foldedNow: ["c"] });
    expect([...result.current]).toEqual(["c"]);

    rerender({ date: "2026-12-09", foldedNow: ["b"] });
    expect([...result.current]).toEqual(["b"]);
  });

  it("確定後に前回の通知を読み終えたときは、同じ日でも決め直す。そのあとの変更では決め直さない", () => {
    const { result, rerender, store } = renderFoldedStaffIds({ date: "2026-12-09", foldedNow: ["a", "b"] });

    // 前回の通知を読み終えると、aはシフトが変わった人になり、たたまない。
    rerender({ date: "2026-12-09", foldedNow: ["b"] });
    act(() => {
      store.set(confirmationMarksAtom, { changedStaffCount: 1, changedStaffIdsByDate: new Map() });
    });
    expect([...result.current]).toEqual(["b"]);

    act(() => {
      store.set(confirmationMarksAtom, { changedStaffCount: 2, changedStaffIdsByDate: new Map() });
    });
    rerender({ date: "2026-12-09", foldedNow: [] });
    expect([...result.current]).toEqual(["b"]);
  });
});
