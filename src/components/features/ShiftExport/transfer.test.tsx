// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDailyExportFixture, createExportFixture } from "./fixtures";
import {
  channelName,
  createSnapshot,
  opensShiftExportInSameWindow,
  readStoredSnapshot,
  SNAPSHOT_LIFETIME_MS,
  sendSnapshot,
  storeSnapshot,
  TRANSFER_TIMEOUT_MS,
  validateSnapshot,
} from "./transfer";
import { useOpenShiftExport, useReceivedShiftExport } from "./useShiftExportTransfer";

const auth = vi.hoisted(() => ({ userId: "manager" as string | null }));
const router = vi.hoisted(() => ({ navigate: vi.fn() }));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@clerk/react", () => ({ useAuth: () => auth }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => router.navigate }));
vi.mock("@/src/components/ui/toaster", () => ({ toaster: { create: toast } }));
class Channel {
  static channels = new Set<Channel>();
  onmessage: ((event: MessageEvent) => void) | null = null;
  constructor(readonly name: string) {
    Channel.channels.add(this);
  }
  postMessage(value: unknown) {
    for (const target of Channel.channels) {
      if (target !== this && target.name === this.name) {
        const copy = structuredClone(value);
        queueMicrotask(() => {
          if (Channel.channels.has(target)) target.onmessage?.({ data: copy } as MessageEvent);
        });
      }
    }
  }
  close() {
    Channel.channels.delete(this);
  }
}
const scope = { userId: "manager", organizationId: "org", shopId: "shop", recruitmentId: "recruitment" };
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/154.0.0.0 Mobile Safari/537.36";
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
// iPadのPWAとMacのPWAは同じuserAgentを名乗り、タッチ操作の有無だけが違う。
const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";
function stubWindow({
  standalone,
  userAgent,
  maxTouchPoints = 5,
}: {
  standalone: boolean;
  userAgent: string;
  maxTouchPoints?: number;
}) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: standalone && query.includes("standalone") }));
  vi.stubGlobal("navigator", { userAgent, maxTouchPoints });
}
function renderOpener() {
  const { shopId, organizationId, recruitmentId } = scope;
  return renderHook(() => useOpenShiftExport({ organizationId, recruitmentId, shopId, shopName: "シフトリ駅前店" }));
}
beforeEach(() => {
  vi.useFakeTimers();
  router.navigate.mockReset().mockResolvedValue(undefined);
  toast.mockReset();
  vi.stubGlobal("BroadcastChannel", Channel);
  vi.spyOn(window, "open").mockReturnValue(null);
  sessionStorage.clear();
  history.replaceState(null, "", "/shifts/recruitment/export?org=org");
  auth.userId = "manager";
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Channel.channels.clear();
});
const flush = async () => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
};

describe("出力データの受け渡し", () => {
  it("準備完了まで送信せず、受領後は通信を閉じて元の変更から独立する", async () => {
    const fixture = createExportFixture();
    const snapshot = createSnapshot(fixture, scope);
    const failed = vi.fn();
    const finished = vi.fn();
    sendSnapshot(snapshot, failed, finished);
    fixture.assignments[0].endTime = "21:00";
    const receiver = new Channel(channelName(snapshot.transferId));
    const received = vi.fn();
    receiver.onmessage = ({ data }) => received(data);
    await flush();
    expect(received).not.toHaveBeenCalled();
    receiver.postMessage({ type: "ready", userId: "different-user", transferId: snapshot.transferId });
    await flush();
    expect(received).not.toHaveBeenCalled();
    receiver.postMessage({ type: "ready", userId: scope.userId, transferId: snapshot.transferId });
    await flush();
    expect(received).toHaveBeenCalledExactlyOnceWith({ type: "snapshot", snapshot });
    expect(received.mock.calls[0][0].snapshot.data.assignments[0].endTime).toBe("17:00");
    receiver.postMessage({ type: "received", userId: scope.userId, transferId: snapshot.transferId });
    await flush();
    expect(finished).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(TRANSFER_TIMEOUT_MS);
    expect(failed).not.toHaveBeenCalled();
    expect(window.open).toHaveBeenCalledWith(
      expect.stringContaining(`#${snapshot.transferId}`),
      "_blank",
      "noopener,noreferrer",
    );
    receiver.close();
    expect(Channel.channels.size).toBe(0);
  });
  it("受信者が開けない場合は待機を終え、データを解放する", async () => {
    const fail = vi.fn();
    sendSnapshot(createSnapshot(createExportFixture(), scope), fail, vi.fn());
    await vi.advanceTimersByTimeAsync(TRANSFER_TIMEOUT_MS);
    expect(fail).toHaveBeenCalledTimes(1);
    expect(Channel.channels.size).toBe(0);
  });
  it("実際に受け取り、StrictModeでも保持し、元タブ終了後に保存データから復元する", async () => {
    const snapshot = createSnapshot(createExportFixture(), scope);
    history.replaceState(null, "", `#${snapshot.transferId}`);
    const cancel = sendSnapshot(snapshot, vi.fn(), vi.fn());
    const { result } = renderHook(() => useReceivedShiftExport(scope, true), { wrapper: StrictMode });
    await flush();
    expect(result.current?.snapshot?.data).toEqual(snapshot.data);
    expect(location.hash).toBe("");
    cancel();
    expect(readStoredSnapshot(scope)?.data).toEqual(snapshot.data);
    // reloadはReact unmountではない。別のhook起動でブラウザ内の保存データを読む境界を検証する。
    const restored = renderHook(() => useReceivedShiftExport(scope, true));
    expect(restored.result.current?.snapshot?.data).toEqual(snapshot.data);
  });
  it("連続した出力はそれぞれの内容を別のchannelで受信する", async () => {
    const first = createSnapshot(createExportFixture(), scope);
    const second = createSnapshot(createExportFixture({ assignments: [] }), scope);
    sendSnapshot(first, vi.fn(), vi.fn());
    sendSnapshot(second, vi.fn(), vi.fn());
    const received: unknown[] = [];
    const receiver = new Channel(channelName(second.transferId));
    receiver.onmessage = ({ data }) => received.push(data.snapshot.data.assignments);
    receiver.postMessage({ type: "ready", userId: scope.userId, transferId: second.transferId });
    await flush();
    expect(received).toEqual([[]]);
  });
  it.each(["userId", "organizationId", "shopId", "recruitmentId"] as const)("%sが違う保存データを復元しない", (key) => {
    storeSnapshot(createSnapshot(createExportFixture(), scope));
    expect(readStoredSnapshot({ ...scope, [key]: "other" })).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });
  it("期限到来と権限喪失で表示内容・保存データを破棄する", async () => {
    storeSnapshot(createSnapshot(createExportFixture(), scope));
    const renderedSnapshots: unknown[] = [];
    const { result, rerender } = renderHook(
      ({ allowed }) => {
        const received = useReceivedShiftExport(scope, allowed);
        renderedSnapshots.push(received?.snapshot ?? null);
        return received;
      },
      { initialProps: { allowed: true } },
    );
    expect(result.current?.snapshot).toBeTruthy();
    rerender({ allowed: false });
    expect(result.current).toBeNull();
    expect(sessionStorage.length).toBe(0);
    renderedSnapshots.length = 0;
    rerender({ allowed: true });
    expect(renderedSnapshots.every((snapshot) => snapshot === null)).toBe(true);
    expect(result.current?.error).toBeTruthy();
    storeSnapshot(createSnapshot(createExportFixture(), scope));
    const expiry = renderHook(() => useReceivedShiftExport(scope, true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SNAPSHOT_LIFETIME_MS);
    });
    expect(expiry.result.current?.snapshot).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });
  it("型・日付・スタッフ参照・重複を検証し、不正な帳票を作らない", () => {
    const snapshot = createSnapshot(createExportFixture(), scope);
    expect(() => validateSnapshot({ ...snapshot, version: 2 }, scope)).toThrow();
    expect(() => createSnapshot(createExportFixture({ staffs: [] }), scope)).toThrow();
    expect(() =>
      createSnapshot(createExportFixture({ staffs: [snapshot.data.staffs[0], snapshot.data.staffs[0]] }), scope),
    ).toThrow();
    expect(() =>
      createSnapshot(
        createExportFixture({ assignments: [{ ...snapshot.data.assignments[0], staffId: "missing" }] }),
        scope,
      ),
    ).toThrow();
  });
  it("ポジションの色、最初のポジションの印、削除済みの印を受け渡し、これらのない旧形式の一時データも読む", () => {
    const positions = [
      { id: "hall", name: "ホール", color: "#60a5fa", isDefault: true, isDeleted: false },
      { id: "kitchen", name: "キッチン" },
    ];
    const snapshot = createSnapshot(createExportFixture({ positions }), scope);

    expect(snapshot.data.positions).toEqual(positions);
    expect(() =>
      validateSnapshot(
        { ...snapshot, data: { ...snapshot.data, positions: [{ ...positions[0], color: "#".repeat(21) }] } },
        scope,
      ),
    ).toThrow();
  });
  it("勤務のポジションと休憩、表示と並び替えの選択を受け渡し、これらを持たない旧形式の一時データは「シンプル」「勤務時間順」として読む", () => {
    // 受け渡した値と旧形式の既定値を見分けられるよう、並び替えは既定と違う「固定」にする。
    const fixture = createDailyExportFixture({ staffSortMode: "fixed" });
    const snapshot = createSnapshot(fixture, scope);

    // 日別のバーに使う値を、受け渡しで落とさない。
    expect(snapshot.data).toEqual(fixture);
    expect(snapshot.data.assignments[3]).toMatchObject({
      positionId: "kitchen",
      breaks: [{ startTime: "16:00", endTime: "16:30" }],
    });
    expect(snapshot.data).toMatchObject({ isDetailMode: true, staffSortMode: "fixed" });

    const {
      positions: _positions,
      isDetailMode: _isDetailMode,
      staffSortMode: _staffSortMode,
      ...rest
    } = snapshot.data;
    const legacyData = {
      ...rest,
      assignments: rest.assignments.map(({ positionId: _positionId, breaks: _breaks, ...assignment }) => assignment),
    };
    const legacy = validateSnapshot({ ...snapshot, data: legacyData }, scope).data;
    expect(legacy).toEqual({ ...legacyData, positions: [], isDetailMode: false, staffSortMode: "workTime" });

    expect(() => validateSnapshot({ ...snapshot, data: { ...snapshot.data, staffSortMode: "name" } }, scope)).toThrow();
  });
  it("日付メモを件数・長さ・形式で検証し、メモのない旧形式の一時データは空の一覧として読む", () => {
    const snapshot = createSnapshot(
      createExportFixture({ dateNotes: [{ staffId: "staff-1", date: "2026-08-03", note: "17時以降なら入れます" }] }),
      scope,
    );
    expect(snapshot.data.dateNotes).toEqual([{ staffId: "staff-1", date: "2026-08-03", note: "17時以降なら入れます" }]);

    const { dateNotes: _omitted, ...legacyData } = snapshot.data;
    expect(validateSnapshot({ ...snapshot, data: legacyData }, scope).data.dateNotes).toEqual([]);
    expect(() =>
      validateSnapshot(
        {
          ...snapshot,
          data: { ...snapshot.data, dateNotes: [{ ...snapshot.data.dateNotes[0], note: "あ".repeat(101) }] },
        },
        scope,
      ),
    ).toThrow();
    expect(() =>
      validateSnapshot(
        { ...snapshot, data: { ...snapshot.data, dateNotes: [{ ...snapshot.data.dateNotes[0], date: "2026/08/03" }] } },
        scope,
      ),
    ).toThrow();
  });
  it("storageを使えなくても受信済み内容はその場で出力できる", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("unavailable");
    });
    const snapshot = createSnapshot(createExportFixture(), scope);
    history.replaceState(null, "", `#${snapshot.transferId}`);
    sendSnapshot(snapshot, vi.fn(), vi.fn());
    const { result } = renderHook(() => useReceivedShiftExport(scope, true));
    await flush();
    expect(result.current?.snapshot?.data).toEqual(snapshot.data);
    expect(result.current?.storageAvailable).toBe(false);
  });
});

describe("同じ画面での出力", () => {
  const { shopName: _shopName, ...exportData } = createExportFixture();

  it.each([
    { name: "AndroidのPWA", standalone: true, userAgent: ANDROID_UA, maxTouchPoints: 5, expected: true },
    { name: "iPhoneのPWA", standalone: true, userAgent: IPHONE_UA, maxTouchPoints: 5, expected: true },
    { name: "iPadのPWA", standalone: true, userAgent: MAC_UA, maxTouchPoints: 5, expected: true },
    { name: "MacのPWA", standalone: true, userAgent: MAC_UA, maxTouchPoints: 0, expected: false },
    { name: "Androidのブラウザ", standalone: false, userAgent: ANDROID_UA, maxTouchPoints: 5, expected: false },
    { name: "iPhoneのブラウザ", standalone: false, userAgent: IPHONE_UA, maxTouchPoints: 5, expected: false },
  ])("$nameでは同じ画面で開くかを$expectedと判定する", ({ expected, ...environment }) => {
    stubWindow(environment);
    expect(opensShiftExportInSameWindow()).toBe(expected);
  });

  it("スマホのPWAでは別タブを開かず、同じタブへ置いた内容を出力画面が受け取る", async () => {
    stubWindow({ standalone: true, userAgent: ANDROID_UA });
    const opener = renderOpener();
    expect(opener.result.current.leavesPage).toBe(true);

    act(() => opener.result.current.open(exportData));

    expect(window.open).not.toHaveBeenCalled();
    expect(Channel.channels.size).toBe(0);
    expect(router.navigate).toHaveBeenCalledExactlyOnceWith({
      to: "/shifts/$recruitmentId/export",
      params: { recruitmentId: scope.recruitmentId },
      search: { org: scope.organizationId },
    });
    // 送信側のページが残らなくても、受け渡しIDなしで同じタブの保存データを読める。
    opener.unmount();
    const receiver = renderHook(() => useReceivedShiftExport(scope, true), { wrapper: StrictMode });
    await flush();
    // 受け取った内容は、ポジションや表示の既定値を補ったあとの形で比べる。
    const expected = createSnapshot({ ...exportData, shopName: "シフトリ駅前店" }, scope).data;
    expect(receiver.result.current?.snapshot?.data).toEqual(expected);
    expect(receiver.result.current?.error).toBeNull();
  });

  it("同じタブへ保存できない場合は遷移せず、理由を案内する", () => {
    stubWindow({ standalone: true, userAgent: ANDROID_UA });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("unavailable");
    });
    const opener = renderOpener();

    act(() => opener.result.current.open(exportData));

    expect(router.navigate).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: "出力画面を開けませんでした" }));
  });

  it("遷移に失敗した場合は同じタブへ置いた内容を破棄する", async () => {
    stubWindow({ standalone: true, userAgent: ANDROID_UA });
    router.navigate.mockRejectedValue(new Error("navigation failed"));
    const opener = renderOpener();

    act(() => opener.result.current.open(exportData));
    await flush();

    expect(sessionStorage.length).toBe(0);
  });

  it("遷移が止められて出力画面へ移らなかった場合も、同じタブへ置いた内容を破棄する", async () => {
    stubWindow({ standalone: true, userAgent: ANDROID_UA });
    history.replaceState(null, "", "/shifts/recruitment/board?org=org");
    const opener = renderOpener();

    act(() => opener.result.current.open(exportData));
    await flush();

    expect(sessionStorage.length).toBe(0);
  });

  it("ブラウザのタブでは従来どおり別タブへ渡し、同じタブへ保存しない", () => {
    stubWindow({ standalone: false, userAgent: ANDROID_UA });
    const opener = renderOpener();
    expect(opener.result.current.leavesPage).toBe(false);

    act(() => opener.result.current.open(exportData));

    expect(window.open).toHaveBeenCalledTimes(1);
    expect(router.navigate).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
    opener.unmount();
  });
});
