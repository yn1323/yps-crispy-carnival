// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import type { MouseEvent, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createExportFixture } from "@/src/components/features/ShiftExport/fixtures";

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  receive: vi.fn(),
  sameWindow: vi.fn(),
  history: { canGoBack: vi.fn(), back: vi.fn() },
}));
vi.mock("convex/react", () => ({ useQuery: mocks.query }));
vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({ history: mocks.history }),
  Link: ({
    to,
    params,
    search,
    onClick,
    children,
  }: {
    to: string;
    params: object;
    search: object;
    onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
    children: ReactNode;
  }) => (
    <a
      href={`${to}|${JSON.stringify(params)}|${JSON.stringify(search)}`}
      onClick={(event) => {
        onClick?.(event);
        // jsdomは遷移を実装していないため、Linkが遷移するかどうかはdefaultPreventedで確かめる。
        followedLink = !event.defaultPrevented;
        event.preventDefault();
      }}
    >
      {children}
    </a>
  ),
}));
vi.mock("@/src/components/features/ShiftExport", () => ({
  opensShiftExportInSameWindow: mocks.sameWindow,
  useReceivedShiftExport: mocks.receive,
  ShiftExportPage: ({ data, backAction }: { data: { shopName: string }; backAction?: ReactNode }) => (
    <div>
      {backAction}
      {data.shopName}
    </div>
  ),
}));
vi.mock("@/src/components/ui/Empty", () => ({
  Empty: ({ title, description, action }: { title: string; description: string; action?: ReactNode }) => (
    <section>
      <h1>{title}</h1>
      <p>{description}</p>
      {action}
    </section>
  ),
}));
vi.mock("@/src/components/ui/ShiftoriLoading", () => ({
  ShiftoriLoading: ({ message }: { message: string }) => <output>{message}</output>,
}));
vi.mock("@/src/components/ui/Button", () => ({
  Button: ({ children, asChild }: { children: ReactNode; asChild?: boolean }) =>
    asChild ? children : <button type="button">{children}</button>,
}));

import { ShiftExportRoutePage } from ".";

const props = { organizationId: "org", recruitmentId: "recruitment" };
let followedLink = false;
beforeEach(() => {
  vi.clearAllMocks();
  followedLink = false;
  mocks.history.canGoBack.mockReturnValue(false);
  mocks.sameWindow.mockReturnValue(false);
  mocks.query.mockReturnValue({ shopId: "shop" });
  mocks.receive.mockReturnValue({ snapshot: { data: createExportFixture() }, storageAvailable: true, error: null });
});
describe("受信したシフト表の出力ページ", () => {
  it("勤務内容をqueryせず、検証した店舗scopeと受信データを使う", () => {
    render(<ShiftExportRoutePage {...props} />);
    expect(screen.getByText("シフトリ駅前店")).toBeTruthy();
    expect(mocks.query).toHaveBeenCalledTimes(1);
    expect(mocks.receive).toHaveBeenCalledWith({ ...props, shopId: "shop" }, true);
  });
  it.each([null, undefined])("scopeが%sなら受信済み内容も表示しない", (scope) => {
    mocks.query.mockReturnValue(scope);
    render(<ShiftExportRoutePage {...props} />);
    expect(screen.queryByText("シフトリ駅前店")).toBeNull();
    expect(mocks.receive).toHaveBeenCalledWith({ ...props, shopId: undefined }, scope === null ? false : undefined);
  });
  it("受信失敗では開き直しを案内し、DBの内容へ戻さない", () => {
    mocks.receive.mockReturnValue({ snapshot: null, error: "シフト表から出力画面を開き直してください。" });
    render(<ShiftExportRoutePage {...props} />);
    expect(screen.getByText("シフト表から出力画面を開き直してください。")).toBeTruthy();
    expect(mocks.query).toHaveBeenCalledTimes(1);
  });
  it("別タブで開く環境には、シフト表へ戻るリンクを置かない", () => {
    render(<ShiftExportRoutePage {...props} />);
    expect(screen.queryByRole("link", { name: "シフト表へ戻る" })).toBeNull();
  });
  it.each([
    { name: "出力画面", received: undefined },
    { name: "受信失敗の案内", received: { snapshot: null, error: "シフト表から出力画面を開き直してください。" } },
    { name: "シフトが見つからない案内", scope: null },
  ])("同じ画面で開く環境では、$nameに同じ組織・募集のシフト表へ戻るリンクを置く", ({ received, scope }) => {
    mocks.sameWindow.mockReturnValue(true);
    if (received) mocks.receive.mockReturnValue(received);
    if (scope === null) mocks.query.mockReturnValue(null);
    render(<ShiftExportRoutePage {...props} />);
    expect(screen.getByRole("link", { name: "シフト表へ戻る" }).getAttribute("href")).toBe(
      '/shifts/$recruitmentId/board|{"recruitmentId":"recruitment"}|{"org":"org"}',
    );
  });
  it("シフト表から開いた出力画面では、戻るリンクで履歴を戻し、新しい履歴を積まない", () => {
    mocks.sameWindow.mockReturnValue(true);
    mocks.history.canGoBack.mockReturnValue(true);
    render(<ShiftExportRoutePage {...props} />);

    fireEvent.click(screen.getByRole("link", { name: "シフト表へ戻る" }));

    expect(mocks.history.back).toHaveBeenCalledTimes(1);
    expect(followedLink).toBe(false);
  });
  it("戻れる履歴がない出力画面では、戻るリンクでシフト表へ遷移する", () => {
    mocks.sameWindow.mockReturnValue(true);
    render(<ShiftExportRoutePage {...props} />);

    fireEvent.click(screen.getByRole("link", { name: "シフト表へ戻る" }));

    expect(mocks.history.back).not.toHaveBeenCalled();
    expect(followedLink).toBe(true);
  });
  it("表示中の権限喪失で生成画面を外す", () => {
    const { rerender } = render(<ShiftExportRoutePage {...props} />);
    mocks.query.mockReturnValue(null);
    rerender(<ShiftExportRoutePage {...props} />);
    expect(screen.queryByText("シフトリ駅前店")).toBeNull();
  });
});
