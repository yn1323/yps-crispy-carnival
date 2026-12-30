// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { DELETED_POSITION_COLOR } from "@/src/domains/shift/constants";
import type { ShiftData } from "@/src/domains/shift/types";
import { ManagerShopScopeProvider } from "@/src/providers/ManagerShopScopeProvider";
import type { ShiftBoardData } from "../types";

const mocks = vi.hoisted(() => ({
  saveReference: Symbol("save"),
  confirmReference: Symbol("confirm"),
  applyTemplateReference: Symbol("applyDayTemplateToDates"),
  switchDetailModeReference: Symbol("switchShiftDetailMode"),
  setStaffSortModeReference: Symbol("setShiftStaffSortMode"),
  save: vi.fn(),
  applyDayTemplateToDates: vi.fn(),
  navigate: vi.fn(),
  convexQuery: vi.fn(),
  export: vi.fn(),
  confirm: vi.fn(),
  shopQuery: vi.fn(),
  toast: vi.fn(),
  blocker: { status: "idle", reset: vi.fn(), proceed: vi.fn() },
}));

vi.mock("@tanstack/react-router", () => ({ useBlocker: () => mocks.blocker, useNavigate: () => mocks.navigate }));
vi.mock("convex/react", () => ({ useConvex: () => ({ query: mocks.convexQuery }) }));
vi.mock("@/convex/_generated/api", () => ({
  api: {
    shiftBoard: {
      mutations: {
        saveShiftAssignments: mocks.saveReference,
        confirmRecruitment: mocks.confirmReference,
        switchShiftDetailMode: mocks.switchDetailModeReference,
        setShiftStaffSortMode: mocks.setStaffSortModeReference,
      },
      queries: { getAutoCreateHistory: Symbol("getAutoCreateHistory") },
    },
    shiftSetup: {
      mutations: {
        applyDayTemplateToDates: mocks.applyTemplateReference,
      },
    },
  },
}));
// 前回の確定通知が届いていない人は、通知の前の確認を開いたときだけ読む。
vi.mock("@/src/hooks/useShopQuery", () => ({
  useShopQuery: (_reference: unknown, args: unknown) => (args === "skip" ? undefined : mocks.shopQuery(args)),
}));
vi.mock("@/src/hooks/useShopMutation", () => ({
  useShopMutation: (reference: unknown) => {
    if (reference === mocks.saveReference) return mocks.save;
    if (reference === mocks.confirmReference) return mocks.confirm;
    if (reference === mocks.applyTemplateReference) return mocks.applyDayTemplateToDates;
    if (reference === mocks.switchDetailModeReference) return vi.fn();
    if (reference === mocks.setStaffSortModeReference) return vi.fn();
    throw new Error("unexpected mutation reference");
  },
}));
vi.mock("@/src/components/shared/feedback", () => ({ showErrorToast: vi.fn(), showSuccessToast: vi.fn() }));
vi.mock("@/src/components/ui/toaster", () => ({ toaster: { create: mocks.toast } }));

import { type ShiftBoardDateNotes, useShiftBoardPageController } from "./useShiftBoardPageController";

const recruitmentId = "recruitment-a" as Id<"recruitments">;
const staffId = "staff-a" as Id<"staffs">;
const positionId = "position-a" as Id<"positions">;
const data: ShiftBoardData = {
  shopId: "shop-a" as Id<"shops">,
  exportStaffOrder: [staffId],
  canWriteBusinessData: true,
  businessWriteBlockReason: null,
  recruitment: {
    _id: recruitmentId,
    periodStart: "2099-01-20",
    periodEnd: "2099-01-20",
    deadline: "2099-01-17",
    shopClosedDates: [],
    status: "open",
    confirmedAt: null,
    reminderScheduledAt: null,
    lastReminderSentAt: null,
    draftSavedAt: 1,
    draftAutoCreated: false,
  },
  submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
  staffs: [{ _id: staffId, name: "出力スタッフ", isSubmitted: true, wasSubmittedAtDraft: true }],
  requestedSlots: [],
  requestedDates: [],
  shiftAssignments: [{ staffId, date: "2099-01-20", startTime: "09:00", endTime: "17:00", positionId }],
  positions: [{ _id: positionId, name: "シフト", color: "#3b82f6", isDefault: true }],
  timeRange: { start: 9, end: 22, unit: 30 },
};

function Scope({ children }: { children: ReactNode }) {
  return (
    <ManagerShopScopeProvider shopId={data.shopId} expectedOrganizationId="verified-organization">
      {children}
    </ManagerShopScopeProvider>
  );
}

function changedShifts(shifts: ShiftData[]): ShiftData[] {
  return shifts.map((shift) => ({
    ...shift,
    positions: shift.positions.map((position) => ({ ...position, end: "18:00" })),
  }));
}

function renderInitialized(currentData: ShiftBoardData = data) {
  const hook = renderHook(() => useShiftBoardPageController(currentData, recruitmentId, mocks.export), {
    wrapper: Scope,
  });
  act(() => hook.result.current.intents.onShiftsChange(hook.result.current.viewModel.shiftForm.initialShifts));
  return hook;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.save.mockResolvedValue(null);
  mocks.confirm.mockResolvedValue(null);
  vi.spyOn(window, "open").mockReturnValue(null);
});

afterEach(() => vi.restoreAllMocks());

describe("募集条件の変更検知", () => {
  it("保存・確定には画面を開いた時点の版を送る", async () => {
    const versioned = { ...data, recruitment: { ...data.recruitment, editVersion: 3 } };
    const { result } = renderInitialized(versioned);
    await act(async () => result.current.intents.onConfirmDialogSubmit());
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ expectedEditVersion: 3 }));
    expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({ expectedEditVersion: 3 }));
  });

  it("入力中のquery更新では版を追従せず、保存・確定を止めて再読み込みを案内する", async () => {
    const { result, rerender } = renderHook(({ current }) => useShiftBoardPageController(current, recruitmentId), {
      wrapper: Scope,
      initialProps: { current: data },
    });
    act(() => result.current.intents.onShiftsChange(result.current.viewModel.shiftForm.initialShifts));
    rerender({ current: { ...data, recruitment: { ...data.recruitment, editVersion: 1, periodEnd: "2099-01-21" } } });
    expect(result.current.viewModel.isRecruitmentChanged).toBe(true);
    await act(async () => {
      result.current.intents.onSaveDraft();
      result.current.intents.onConfirmDialogSubmit();
    });
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.confirm).not.toHaveBeenCalled();
  });
});

describe("確定後の変更", () => {
  const confirmedData: ShiftBoardData = {
    ...data,
    recruitment: { ...data.recruitment, status: "confirmed", confirmedAt: 1 },
  };
  // 前回の通知では、09:00-17:00だった。
  const baseline = {
    staffs: [
      {
        staffId,
        assignments: [{ date: "2099-01-20", startTime: "09:00", endTime: "17:00", positionId }],
        isComparable: true,
      },
    ],
    defaultPositionId: positionId,
  };

  it("「シフト」に入っている勤務は、保存で入れる既定のポジションの勤務として比べる", () => {
    // 画面へ届くポジションの一覧には、「シンプル」表示だけが使う「シフト」が入らない。
    const shiftPositionId = "position-shift" as Id<"positions">;
    const simpleData: ShiftBoardData = {
      ...confirmedData,
      shiftAssignments: [
        { staffId, date: "2099-01-20", startTime: "09:00", endTime: "17:00", positionId: shiftPositionId },
      ],
      positions: [{ _id: "position-work" as Id<"positions">, name: "勤務", color: "#14b8a6", isDefault: false }],
    };
    const simpleBaseline = {
      staffs: [
        {
          staffId,
          assignments: [{ date: "2099-01-20", startTime: "09:00", endTime: "17:00", positionId: shiftPositionId }],
          isComparable: true,
        },
      ],
      defaultPositionId: shiftPositionId,
    };
    const { result } = renderHook(
      () => useShiftBoardPageController(simpleData, recruitmentId, mocks.export, undefined, undefined, simpleBaseline),
      { wrapper: Scope },
    );

    act(() => result.current.intents.onShiftsChange(result.current.viewModel.shiftForm.initialShifts));
    expect(result.current.viewModel.shiftForm.confirmationMarks?.changedStaffCount).toBe(0);

    act(() => result.current.intents.onShiftsChange(changedShifts(result.current.viewModel.shiftForm.initialShifts)));
    expect(result.current.viewModel.shiftForm.confirmationMarks?.changedStaffCount).toBe(1);
  });

  it("前回通知した勤務がシフト表を出したあとに届いても、通知していない変更の確認事項を出す", () => {
    // 未提出の人に入れた勤務は、確認事項になる。前回の通知では、この日は休みだった。
    const unsubmittedData: ShiftBoardData = {
      ...confirmedData,
      staffs: [{ ...confirmedData.staffs[0], isSubmitted: false }],
    };
    const lateBaseline = { staffs: [{ staffId, assignments: [], isComparable: true }], defaultPositionId: positionId };
    const { result, rerender } = renderHook(
      ({ confirmationBaseline }: { confirmationBaseline?: typeof lateBaseline }) =>
        useShiftBoardPageController(
          unsubmittedData,
          recruitmentId,
          mocks.export,
          undefined,
          undefined,
          confirmationBaseline,
        ),
      { wrapper: Scope, initialProps: {} },
    );
    act(() => result.current.intents.onShiftsChange(result.current.viewModel.shiftForm.initialShifts));
    // 届くまでは、開いてから変えた勤務がないため出さない。
    expect(result.current.viewModel.shiftForm.validationWarnings).toEqual([]);

    rerender({ confirmationBaseline: lateBaseline });

    expect(result.current.viewModel.shiftForm.validationWarnings).toEqual([
      { code: "NOT_SUBMITTED", date: "2099-01-20", staffId, message: "未提出" },
    ]);
  });

  it("前回通知した内容から変えた人を数え、通知した直後は、記録が追いつく前でも変わった人を出さない", async () => {
    mocks.shopQuery.mockReturnValue({ staffIds: [] });
    const { result } = renderHook(
      () => useShiftBoardPageController(confirmedData, recruitmentId, mocks.export, undefined, undefined, baseline),
      { wrapper: Scope },
    );
    act(() => result.current.intents.onShiftsChange(result.current.viewModel.shiftForm.initialShifts));
    expect(result.current.viewModel.shiftForm.confirmationMarks?.changedStaffCount).toBe(0);

    act(() => result.current.intents.onShiftsChange(changedShifts(result.current.viewModel.shiftForm.initialShifts)));
    expect(result.current.viewModel.shiftForm.confirmationMarks?.changedStaffCount).toBe(1);
    act(() => result.current.intents.onConfirmRequest());
    const changeList = [
      {
        staffId,
        staffName: "出力スタッフ",
        rows: [{ date: "2099-01-20", dateLabel: "1/20(火)", beforeLabel: "09:00-17:00", afterLabel: "09:00-18:00" }],
      },
    ];
    // 本文の最初に、通知が届くのは勤務時間を変えたスタッフだけだと書く。
    expect(result.current.viewModel.confirmDialog).toMatchObject({
      title: "確定してスタッフに通知しますか？",
      submitLabel: "確定する",
      description:
        "勤務日や勤務時間などが変わったスタッフに通知します。\n前回の送信が完了していない人や、前回の記録を確認できない人も対象です。",
    });
    expect(result.current.viewModel.confirmDialog.changes).toEqual(changeList);

    mocks.confirm.mockResolvedValue({ status: "scheduled", notifiedStaffCount: 1 });
    await act(async () => result.current.intents.onConfirmDialogSubmit());

    // 前回通知した内容の記録は古いままでも、送った勤務と同じなので、変わった人はいない。
    expect(result.current.viewModel.shiftForm.confirmationMarks?.changedStaffCount).toBe(0);
    // 閉じる動きの間は、通知する前の内容を出し続ける。
    expect(result.current.viewModel.confirmDialog).toMatchObject({
      isOpen: false,
      title: "確定してスタッフに通知しますか？",
      hasSubmit: true,
      noChangesMessage: null,
      changes: changeList,
    });

    // 開き直すと、送るものがないことを示す。
    act(() => result.current.intents.onConfirmRequest());
    expect(result.current.viewModel.confirmDialog).toMatchObject({
      isOpen: true,
      title: "通知する変更はありません",
      hasSubmit: false,
      noChangesMessage: "前回の通知からシフトが変わったスタッフはいません",
      changes: [],
    });
  });

  it("前回の確定通知が届いていない人を読み終えるまでは、送るものがないと決めない", () => {
    mocks.shopQuery.mockReturnValue(undefined);
    const { result, rerender } = renderHook(
      () => useShiftBoardPageController(confirmedData, recruitmentId, mocks.export, undefined, undefined, baseline),
      { wrapper: Scope },
    );
    act(() => result.current.intents.onShiftsChange(result.current.viewModel.shiftForm.initialShifts));
    act(() => result.current.intents.onConfirmRequest());

    // 読み込んでいる間は、「確定する」を押せないようにして読み込み中を出す。
    expect(result.current.viewModel.confirmDialog).toMatchObject({
      title: "確定してスタッフに通知しますか？",
      hasSubmit: true,
      isCheckingResendTargets: true,
    });

    // 届いていない人がいれば、シフトが変わっていなくても通知する。一覧に出す人がいないため、本文に理由を書く。
    mocks.shopQuery.mockReturnValue({ staffIds: [staffId] });
    rerender();
    expect(result.current.viewModel.confirmDialog).toMatchObject({
      title: "確定してスタッフに通知しますか？",
      hasSubmit: true,
      isCheckingResendTargets: false,
      description: "前回の送信が完了していないスタッフや、前回の記録を確認できないスタッフに、確定シフトを再送します。",
      changes: [],
    });
  });
});

describe("シフトボードからの出力", () => {
  it("画面の勤務内容を出力callbackへ渡し、保存や通知を行わない", () => {
    const { result } = renderInitialized();

    act(() => result.current.intents.onOpenExport());

    expect(mocks.export).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ assignments: [expect.objectContaining({ startTime: "09:00", endTime: "17:00" })] }),
    );
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it("クリック直前の未保存変更をそのまま出力する", () => {
    const { result } = renderInitialized();

    act(() => {
      result.current.intents.onShiftsChange(changedShifts(result.current.viewModel.shiftForm.initialShifts));
      result.current.intents.onOpenExport();
    });

    expect(mocks.export).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ assignments: [expect.objectContaining({ endTime: "18:00" })] }),
    );
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("シフト表を離れて出力する環境では、未保存の変更があるとき保存を求めて出力しない", () => {
    const { result } = renderHook(
      () => useShiftBoardPageController(data, recruitmentId, mocks.export, undefined, undefined, undefined, true),
      { wrapper: Scope },
    );
    act(() => result.current.intents.onShiftsChange(result.current.viewModel.shiftForm.initialShifts));
    expect(result.current.viewModel.exportAction?.opensInNewTab).toBe(false);

    act(() => {
      result.current.intents.onShiftsChange(changedShifts(result.current.viewModel.shiftForm.initialShifts));
      result.current.intents.onOpenExport();
    });

    expect(mocks.export).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledExactlyOnceWith({ title: "変更を保存してから出力してください", type: "info" });
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("シフト表を離れて出力する環境でも、未保存の変更がなければ出力する", () => {
    const { result } = renderHook(
      () => useShiftBoardPageController(data, recruitmentId, mocks.export, undefined, undefined, undefined, true),
      { wrapper: Scope },
    );
    act(() => result.current.intents.onShiftsChange(result.current.viewModel.shiftForm.initialShifts));

    act(() => result.current.intents.onOpenExport());

    expect(mocks.export).toHaveBeenCalledTimes(1);
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it("下書き保存前の希望から表示した勤務も出力する", () => {
    const { result } = renderInitialized({
      ...data,
      recruitment: { ...data.recruitment, draftSavedAt: null },
      shiftAssignments: [],
      requestedSlots: [{ staffId, date: "2099-01-20", startTime: "10:00", endTime: "16:00" }],
    });
    act(() => result.current.intents.onOpenExport());
    expect(mocks.export).toHaveBeenCalledWith(
      expect.objectContaining({ assignments: [expect.objectContaining({ startTime: "10:00", endTime: "16:00" })] }),
    );
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("スタッフのページで決めた並び順で、画面にも出力にも渡し、勤務を取り消したセルも反映する", () => {
    const secondId = "staff-b" as Id<"staffs">;
    const { result } = renderInitialized({
      ...data,
      staffs: [...data.staffs, { ...data.staffs[0], _id: secondId }],
      exportStaffOrder: [secondId, staffId],
    });
    act(() => {
      result.current.intents.onShiftsChange(
        result.current.viewModel.shiftForm.initialShifts.map((shift) => ({ ...shift, positions: [] })),
      );
      result.current.intents.onOpenExport();
    });
    expect(mocks.export.mock.calls[0][0].staffs.map((staff: { id: string }) => staff.id)).toEqual([secondId, staffId]);
    expect(mocks.export.mock.calls[0][0].assignments).toEqual([]);
    // 画面の並びの第2キーにも、同じ並び順を使う。
    expect(
      result.current.viewModel.shiftForm.staffs.map((staff) => ({ id: staff.id, displayOrder: staff.displayOrder })),
    ).toEqual([
      { id: secondId, displayOrder: 0 },
      { id: staffId, displayOrder: 1 },
    ]);
  });
  it("並び順が欠けた場合は部分的な帳票を渡さない", () => {
    const { result } = renderInitialized({ ...data, exportStaffOrder: [] });
    act(() => result.current.intents.onOpenExport());
    expect(mocks.export).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalled();
  });
  it("変更して元に戻した場合は未保存扱いにしない", () => {
    const { result } = renderInitialized();
    const initial = result.current.viewModel.shiftForm.initialShifts;

    act(() => {
      result.current.intents.onShiftsChange(changedShifts(initial));
      result.current.intents.onShiftsChange(structuredClone(initial));
      result.current.intents.onOpenExport();
    });

    expect(mocks.export).toHaveBeenCalledTimes(1);
  });

  it("フォーム初期化前の一時的な空配列では出力しない", () => {
    const { result } = renderHook(() => useShiftBoardPageController(data, recruitmentId, mocks.export), {
      wrapper: Scope,
    });

    act(() => {
      result.current.intents.onShiftsChange([]);
      result.current.intents.onOpenExport();
    });

    expect(mocks.export).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith({
      title: "シフト表の読み込みが完了してから出力してください",
      type: "info",
    });
  });

  it("保存開始と同じイベント内の出力も止め、保存後の明示操作で開く", async () => {
    let completeSave = () => {};
    mocks.save.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          completeSave = resolve;
        }),
    );
    const { result } = renderInitialized();

    act(() => {
      result.current.intents.onShiftsChange(changedShifts(result.current.viewModel.shiftForm.initialShifts));
      result.current.intents.onSaveDraft();
      result.current.intents.onOpenExport();
    });

    expect(mocks.export).not.toHaveBeenCalled();
    expect(result.current.viewModel.exportAction?.isDisabled).toBe(true);
    await act(async () => completeSave());
    expect(mocks.export).not.toHaveBeenCalled();

    act(() => result.current.intents.onOpenExport());
    expect(mocks.export).toHaveBeenCalledTimes(1);
    expect(mocks.save).toHaveBeenCalledTimes(1);
  });

  it("保存が完了しても確定処理中は出力しない", async () => {
    let completeConfirm = () => {};
    mocks.confirm.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          completeConfirm = resolve;
        }),
    );
    const { result } = renderInitialized();

    await act(async () => {
      result.current.intents.onConfirmDialogSubmit();
    });
    expect(mocks.confirm).toHaveBeenCalledTimes(1);
    act(() => result.current.intents.onOpenExport());
    expect(mocks.export).not.toHaveBeenCalled();
    expect(result.current.viewModel.exportAction?.isDisabled).toBe(true);
    await act(async () => completeConfirm());
  });

  it("編集制限中や期間終了後も保存内容の出力を許可する", () => {
    const { result } = renderInitialized({
      ...data,
      canWriteBusinessData: false,
      businessWriteBlockReason: "usageLimitExceeded",
      recruitment: { ...data.recruitment, periodStart: "2020-01-20", periodEnd: "2020-01-20" },
    });

    act(() => result.current.intents.onOpenExport());

    expect(mocks.export).toHaveBeenCalledTimes(1);
    expect(result.current.viewModel.exportAction).toEqual({ isDisabled: false, opensInNewTab: true });
  });

  it("組織・店舗scopeがない利用箇所には出力操作を公開しない", () => {
    const { result } = renderHook(() => useShiftBoardPageController(data, recruitmentId, mocks.export));

    act(() => result.current.intents.onOpenExport());

    expect(result.current.viewModel.exportAction).toBeNull();
    expect(mocks.export).not.toHaveBeenCalled();
  });

  it("出力ボタンを押した時点の日付メモを出力へ渡し、メモの取得中は出力しない", () => {
    const dateNote = { staffId, date: "2099-01-20", note: "17時以降なら入れます" };
    const { result, rerender } = renderHook(
      ({ notes }: { notes: ShiftBoardDateNotes }) =>
        useShiftBoardPageController(data, recruitmentId, mocks.export, notes),
      { wrapper: Scope, initialProps: { notes: "loading" as ShiftBoardDateNotes } },
    );
    act(() => result.current.intents.onShiftsChange(result.current.viewModel.shiftForm.initialShifts));

    expect(result.current.viewModel.exportAction?.isDisabled).toBe(true);
    expect(result.current.viewModel.shiftForm.dateNotes).toEqual([]);
    act(() => result.current.intents.onOpenExport());
    expect(mocks.export).not.toHaveBeenCalled();

    rerender({ notes: [dateNote] });
    expect(result.current.viewModel.exportAction?.isDisabled).toBe(false);
    expect(result.current.viewModel.shiftForm.dateNotes).toEqual([dateNote]);
    act(() => result.current.intents.onOpenExport());
    expect(mocks.export).toHaveBeenCalledWith(expect.objectContaining({ dateNotes: [dateNote] }));
  });

  it("勤務のポジションと休憩、店舗のポジションの一覧を出力へ渡す", () => {
    const kitchenId = "position-b" as Id<"positions">;
    const { result } = renderInitialized({
      ...data,
      positions: [...data.positions, { _id: kitchenId, name: "キッチン", color: "#f97316", isDefault: false }],
      shiftAssignments: [
        {
          staffId,
          date: "2099-01-20",
          startTime: "09:00",
          endTime: "13:00",
          positionId,
          breaks: [{ startTime: "11:00", endTime: "11:15" }],
        },
        { staffId, date: "2099-01-20", startTime: "13:00", endTime: "17:00", positionId: kitchenId },
      ],
    });

    act(() => result.current.intents.onOpenExport());

    expect(mocks.export).toHaveBeenCalledTimes(1);
    expect(mocks.export.mock.calls[0][0].assignments).toEqual([
      {
        staffId,
        date: "2099-01-20",
        startTime: "09:00",
        endTime: "13:00",
        optionId: null,
        positionId,
        breaks: [{ startTime: "11:00", endTime: "11:15" }],
      },
      {
        staffId,
        date: "2099-01-20",
        startTime: "13:00",
        endTime: "17:00",
        optionId: null,
        positionId: kitchenId,
        breaks: [],
      },
    ]);
    expect(mocks.export.mock.calls[0][0].positions).toEqual([
      { id: positionId, name: "シフト", color: "#3b82f6", isDefault: true, isDeleted: false },
      { id: kitchenId, name: "キッチン", color: "#f97316", isDefault: false, isDeleted: false },
    ]);
  });

  it("削除したあとも勤務が使っているポジションは、シフト表では「（削除済み）」付きの灰色で出し、出力へは元の名前と色で渡す", () => {
    const washId = "position-wash" as Id<"positions">;
    const { result } = renderInitialized({
      ...data,
      positions: [
        ...data.positions,
        { _id: washId, name: "洗い場", color: "#a78bfa", isDefault: false, isDeleted: true },
      ],
      shiftAssignments: [{ staffId, date: "2099-01-20", startTime: "09:00", endTime: "17:00", positionId: washId }],
    });
    // シフト表では、印を付けた名前と、決まった灰色で出す。
    expect(result.current.viewModel.shiftForm.positions.map(({ name, color }) => ({ name, color }))).toEqual([
      { name: "シフト", color: "#3b82f6" },
      { name: "洗い場（削除済み）", color: DELETED_POSITION_COLOR },
    ]);

    act(() => result.current.intents.onOpenExport());

    expect(mocks.export).toHaveBeenCalledTimes(1);
    // 削除済みの印も渡す。出力が、ポジションを分けていない店舗かどうかを有効なポジションだけで見分けるためである。
    expect(mocks.export.mock.calls[0][0].positions).toEqual([
      { id: positionId, name: "シフト", color: "#3b82f6", isDefault: true, isDeleted: false },
      { id: washId, name: "洗い場", color: "#a78bfa", isDefault: false, isDeleted: true },
    ]);
    expect(
      mocks.export.mock.calls[0][0].assignments.map((assignment: { positionId: string }) => assignment.positionId),
    ).toEqual([washId]);
  });

  it("開いている表示が「くわしく」かどうかを出力へ渡す", () => {
    const simple = renderInitialized({ ...data, shiftDetailMode: false });
    act(() => simple.result.current.intents.onOpenExport());
    const detail = renderInitialized({ ...data, shiftDetailMode: true });
    act(() => detail.result.current.intents.onOpenExport());

    expect(mocks.export.mock.calls.map(([exported]) => exported.isDetailMode)).toEqual([false, true]);
  });

  it("店舗が選んだスタッフの並び替えを出力へ渡し、まだ選んでいない店舗は「勤務時間順」で渡す", () => {
    const unset = renderInitialized();
    act(() => unset.result.current.intents.onOpenExport());
    const fixed = renderInitialized({ ...data, shiftStaffSortMode: "fixed" });
    act(() => fixed.result.current.intents.onOpenExport());

    // 日別の出力は、この値で行の並びを決める。
    expect(mocks.export.mock.calls.map(([exported]) => exported.staffSortMode)).toEqual(["workTime", "fixed"]);
  });
});
