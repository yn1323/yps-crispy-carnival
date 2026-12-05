// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import type { ShiftData } from "@/src/domains/shift/types";
import { ManagerShopScopeProvider } from "@/src/providers/ManagerShopScopeProvider";
import type { ShiftBoardData, ShiftBoardStaffingData } from "../types";

const mocks = vi.hoisted(() => ({
  saveReference: Symbol("save"),
  confirmReference: Symbol("confirm"),
  applyTemplateReference: Symbol("applyDayTemplateToDates"),
  switchDetailModeReference: Symbol("switchShiftDetailMode"),
  setStaffSortModeReference: Symbol("setShiftStaffSortMode"),
  autoCreateHistoryQueryReference: Symbol("getAutoCreateHistory"),
  createAiDraftReference: Symbol("createAiDraft"),
  save: vi.fn(),
  confirm: vi.fn(),
  applyDayTemplateToDates: vi.fn(),
  switchShiftDetailMode: vi.fn(),
  setShiftStaffSortMode: vi.fn(),
  navigate: vi.fn(),
  convexQuery: vi.fn(),
  convexAction: vi.fn(),
  toast: vi.fn(),
  showErrorToast: vi.fn(),
  showSuccessToast: vi.fn(),
  trackProductEvent: vi.fn(),
  blocker: { status: "idle", reset: vi.fn(), proceed: vi.fn() },
}));

vi.mock("@tanstack/react-router", () => ({ useBlocker: () => mocks.blocker, useNavigate: () => mocks.navigate }));
vi.mock("convex/react", () => ({
  useConvex: () => ({ query: mocks.convexQuery, action: mocks.convexAction }),
}));
vi.mock("@/convex/_generated/api", () => ({
  api: {
    shiftBoard: {
      mutations: {
        saveShiftAssignments: mocks.saveReference,
        confirmRecruitment: mocks.confirmReference,
        switchShiftDetailMode: mocks.switchDetailModeReference,
        setShiftStaffSortMode: mocks.setStaffSortModeReference,
      },
      actions: { createAiDraft: mocks.createAiDraftReference },
      queries: { getAutoCreateHistory: mocks.autoCreateHistoryQueryReference },
    },
    shiftSetup: {
      mutations: {
        applyDayTemplateToDates: mocks.applyTemplateReference,
      },
    },
  },
}));
// 前回の確定通知が届いていない人は、通知の前の確認を開いたときだけ読む。このテストでは読まない。
vi.mock("@/src/hooks/useShopQuery", () => ({ useShopQuery: () => undefined }));
vi.mock("@/src/hooks/useShopMutation", () => ({
  useShopMutation: (reference: unknown) => {
    if (reference === mocks.saveReference) return mocks.save;
    if (reference === mocks.confirmReference) return mocks.confirm;
    if (reference === mocks.applyTemplateReference) return mocks.applyDayTemplateToDates;
    if (reference === mocks.switchDetailModeReference) return mocks.switchShiftDetailMode;
    if (reference === mocks.setStaffSortModeReference) return mocks.setShiftStaffSortMode;
    throw new Error("unexpected mutation reference");
  },
}));
vi.mock("@/src/lib/webMeasurement", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/src/lib/webMeasurement")>()),
  trackProductEvent: mocks.trackProductEvent,
}));
vi.mock("@/src/components/shared/feedback", () => ({
  showErrorToast: mocks.showErrorToast,
  showSuccessToast: mocks.showSuccessToast,
}));
vi.mock("@/src/components/ui/toaster", () => ({ toaster: { create: mocks.toast } }));

import { useShiftBoardPageController } from "./useShiftBoardPageController";

const shopId = "shop-a" as Id<"shops">;
const organizationId = "organization-a";
const recruitmentId = "recruitment-a" as Id<"recruitments">;
const submittedStaffId = "staff-submitted" as Id<"staffs">;
const unsubmittedStaffId = "staff-unsubmitted" as Id<"staffs">;
const hallId = "position-hall" as Id<"positions">;
const kitchenId = "position-kitchen" as Id<"positions">;
const templateId = "template-weekday" as Id<"shiftDayTemplates">;
const date = "2099-01-20";

const hall = { _id: hallId, name: "ホール", color: "#0d9488", isDefault: true };
const kitchen = { _id: kitchenId, name: "キッチン", color: "#f97316", isDefault: false };

// 何も設定していない店舗。ポジションは既定の1つだけで、未提出のスタッフが1人いる。
const data: ShiftBoardData = {
  shopId,
  canWriteBusinessData: true,
  businessWriteBlockReason: null,
  recruitment: {
    _id: recruitmentId,
    periodStart: date,
    periodEnd: date,
    deadline: "2099-01-17",
    shopClosedDates: [],
    status: "open",
    confirmedAt: null,
    reminderScheduledAt: null,
    lastReminderSentAt: null,
    draftSavedAt: null,
    draftAutoCreated: false,
  },
  submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
  staffs: [
    { _id: submittedStaffId, name: "提出済み", isSubmitted: true, wasSubmittedAtDraft: false },
    { _id: unsubmittedStaffId, name: "未提出", isSubmitted: false, wasSubmittedAtDraft: false },
  ],
  requestedSlots: [{ staffId: submittedStaffId, date, startTime: "10:00", endTime: "18:00" }],
  requestedDates: [],
  shiftAssignments: [],
  positions: [hall],
  timeRange: { start: 9, end: 22, unit: 30 },
};

const emptyStaffing: ShiftBoardStaffingData = {
  breakRule: null,
  staffProfiles: [],
  isAiDraftConfigured: false,
  aiDraftRemainingCount: 3,
  isLocked: false,
  templates: [],
  days: [{ date, source: "none", templateId: null, templateName: null, requirements: null }],
};

const template = { _id: templateId, name: "平日" };
// 曜日のテンプレートが当たり、ホールに9:00〜22:00で2人が必要な日。
const weekdayDay: ShiftBoardStaffingData["days"][number] = {
  date,
  source: "weekday",
  templateId,
  templateName: "平日",
  requirements: {
    kind: "time",
    bars: [
      { positionId: hallId, startTime: "09:00", endTime: "22:00" },
      { positionId: hallId, startTime: "09:00", endTime: "22:00" },
    ],
  },
};
const templateStaffing: ShiftBoardStaffingData = { ...emptyStaffing, templates: [template], days: [weekdayDay] };

function Scope({ children }: { children: ReactNode }) {
  return (
    <ManagerShopScopeProvider shopId={shopId} expectedOrganizationId={organizationId}>
      {children}
    </ManagerShopScopeProvider>
  );
}

function OtherShopScope({ children }: { children: ReactNode }) {
  return (
    <ManagerShopScopeProvider shopId="shop-other" expectedOrganizationId={organizationId}>
      {children}
    </ManagerShopScopeProvider>
  );
}

type RenderOptions = {
  data?: ShiftBoardData;
  staffing?: ShiftBoardStaffingData;
  wrapper?: (props: { children: ReactNode }) => ReactNode;
};

function renderController({ data: currentData = data, staffing, wrapper = Scope }: RenderOptions = {}) {
  return renderHook(() => useShiftBoardPageController(currentData, recruitmentId, undefined, undefined, staffing), {
    wrapper,
  });
}

/** ShiftFormのマウント後と同じく、初期の勤務を受け取った状態にする。 */
function renderInitialized(options: RenderOptions = {}) {
  const hook = renderController(options);
  act(() => hook.result.current.intents.onShiftsChange(hook.result.current.viewModel.shiftForm.initialShifts));
  return hook;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.save.mockResolvedValue(null);
  mocks.switchShiftDetailMode.mockResolvedValue(null);
  mocks.setShiftStaffSortMode.mockResolvedValue(null);
  mocks.confirm.mockResolvedValue(null);
  mocks.applyDayTemplateToDates.mockResolvedValue(null);
  mocks.convexQuery.mockResolvedValue([]);
});

afterEach(() => vi.restoreAllMocks());

describe("店舗の設定をシフト表へ渡す", () => {
  it("日ごとの必要人数、当てられるテンプレート、休憩の決まりをShiftFormの形へ変換して渡す", () => {
    const { result } = renderController({
      staffing: { ...templateStaffing, breakRule: { minWorkMinutes: 360, breakMinutes: 60 } },
    });

    expect(result.current.viewModel.shiftForm.staffing).toEqual({
      breakRule: { minWorkMinutes: 360, breakMinutes: 60 },
      isLocked: false,
      templates: [{ id: templateId, name: "平日" }],
      days: [weekdayDay],
    });
  });

  it.each([
    [
      "パターン選択",
      {
        kind: "shiftType",
        options: [{ id: "early", name: "早番", startTime: "09:00", endTime: "17:00", sortOrder: 0 }],
      },
    ],
    ["日付選択", { kind: "dateOnly" }],
  ] satisfies Array<[string, ShiftBoardData["submissionPattern"]]>)(
    "%sは休憩を扱わないため、店舗に休憩の決まりがあっても渡さない",
    (_label, submissionPattern) => {
      const { result } = renderController({
        data: { ...data, submissionPattern },
        staffing: { ...emptyStaffing, breakRule: { minWorkMinutes: 360, breakMinutes: 60 } },
      });

      expect(result.current.viewModel.shiftForm.staffing?.breakRule).toBeNull();
    },
  );

  it("何も設定していない店舗の設定は、未設定の日と、空のテンプレートの一覧と、決まりなしで渡す", () => {
    const { result } = renderController({ staffing: emptyStaffing });

    expect(result.current.viewModel.shiftForm.staffing).toEqual({
      breakRule: null,
      isLocked: false,
      templates: [],
      days: [{ date, source: "none", templateId: null, templateName: null, requirements: null }],
    });
  });

  it("ポジションごとの値を、値のあるスタッフにだけ付ける", () => {
    const leadId = "staff-lead" as Id<"staffs">;
    const { result } = renderController({
      data: {
        ...data,
        positions: [hall, kitchen],
        staffs: [...data.staffs, { _id: leadId, name: "リーダー", isSubmitted: true, wasSubmittedAtDraft: false }],
      },
      staffing: {
        ...emptyStaffing,
        staffProfiles: [
          {
            staffId: submittedStaffId,
            positionSkills: [
              { positionId: hallId, level: "newcomer" },
              { positionId: kitchenId, level: "unavailable" },
            ],
          },
          { staffId: leadId, positionSkills: [{ positionId: kitchenId, level: "lead" }] },
        ],
      },
    });

    const staffs = result.current.viewModel.shiftForm.staffs;
    expect(
      staffs.map((staff) => ({
        id: staff.id,
        positionSkills: staff.positionSkills,
        hasPositionSkills: Object.hasOwn(staff, "positionSkills"),
      })),
    ).toEqual([
      {
        id: submittedStaffId,
        positionSkills: [
          { positionId: hallId, level: "newcomer" },
          { positionId: kitchenId, level: "unavailable" },
        ],
        hasPositionSkills: true,
      },
      { id: unsubmittedStaffId, positionSkills: undefined, hasPositionSkills: false },
      { id: leadId, positionSkills: [{ positionId: kitchenId, level: "lead" }], hasPositionSkills: true },
    ]);
  });

  it("くわしくで開くと、希望から勤務の候補を作らず、希望の時間だけを持つ", () => {
    const { result } = renderController({
      staffing: { ...emptyStaffing, breakRule: { minWorkMinutes: 360, breakMinutes: 60 } },
    });
    const { shiftForm } = result.current.viewModel;

    expect(shiftForm.initialDetailMode).toBe(true);
    expect(
      shiftForm.initialShifts.map((shift) => [shift.staffId, shift.positions, shift.requestedTime, shift.breaks]),
    ).toEqual([
      [submittedStaffId, [], { start: "10:00", end: "18:00" }, undefined],
      [unsubmittedStaffId, [], null, undefined],
    ]);
  });

  it("シンプルで開くと、希望から勤務の候補を作る", () => {
    const { result } = renderController({ staffing: emptyStaffing });
    const { shiftForm } = result.current.viewModel;

    expect(shiftForm.initialDetailMode).toBe(false);
    expect(
      shiftForm.initialShifts.map((shift) => [
        shift.staffId,
        shift.positions.map((position) => [position.start, position.end]),
      ]),
    ).toEqual([
      [submittedStaffId, [["10:00", "18:00"]]],
      [unsubmittedStaffId, []],
    ]);
  });

  it("担当外のポジションへの割当を、ポジション名の入った確認事項として出す", () => {
    const { result } = renderInitialized({
      data: {
        ...data,
        positions: [hall, kitchen],
        shiftAssignments: [
          { staffId: submittedStaffId, date, startTime: "10:00", endTime: "18:00", positionId: kitchenId },
        ],
      },
      staffing: {
        ...emptyStaffing,
        staffProfiles: [
          { staffId: submittedStaffId, positionSkills: [{ positionId: kitchenId, level: "unavailable" }] },
        ],
      },
    });

    expect(result.current.viewModel.shiftForm.validationWarnings).toEqual([
      {
        code: "POSITION_UNAVAILABLE",
        date,
        staffId: submittedStaffId,
        message: "担当外のポジションあり（キッチン）",
        positionNames: ["キッチン"],
      },
    ]);
  });
});

describe("店舗の設定を渡さない利用箇所", () => {
  it("設定、スタッフの属性、休憩の初期値を足さず、表示の初期状態をシンプルにする", () => {
    const { result } = renderInitialized();
    const { shiftForm } = result.current.viewModel;

    expect(shiftForm.staffing).toBeUndefined();
    expect(shiftForm.staffs).toStrictEqual([
      { id: submittedStaffId, name: "提出済み", isSubmitted: true, isRemoved: undefined, createdAt: undefined },
      { id: unsubmittedStaffId, name: "未提出", isSubmitted: false, isRemoved: undefined, createdAt: undefined },
    ]);
    expect(shiftForm.initialShifts.map((shift) => Object.hasOwn(shift, "breaks"))).toEqual([false, false]);
    expect(shiftForm.initialDetailMode).toBe(false);
    expect(shiftForm.validationWarnings).toEqual([]);
  });
});

describe("表示の初期状態", () => {
  const configuredCases: Array<[string, RenderOptions]> = [
    ["ポジションが2つ以上ある", { data: { ...data, positions: [hall, kitchen] }, staffing: emptyStaffing }],
    ["当てられるテンプレートがある", { staffing: templateStaffing }],
    ["休憩の決まりがある", { staffing: { ...emptyStaffing, breakRule: { minWorkMinutes: 360, breakMinutes: 45 } } }],
    [
      "ポジションごとの値を持つスタッフがいる",
      {
        staffing: {
          ...emptyStaffing,
          staffProfiles: [{ staffId: submittedStaffId, positionSkills: [{ positionId: hallId, level: "lead" }] }],
        },
      },
    ],
  ];

  it("何も設定していない店舗は、まだ表示を選んでいなければシンプルで開く", () => {
    const { result } = renderController({ staffing: emptyStaffing });

    expect(result.current.viewModel.shiftForm.initialDetailMode).toBe(false);
  });

  it.each(configuredCases)("%s店舗は、まだ表示を選んでいなければくわしくで開く", (_label, options) => {
    const { result } = renderController(options);

    expect(result.current.viewModel.shiftForm.initialDetailMode).toBe(true);
  });

  it.each(configuredCases)(
    "%s店舗でも、サーバーが開く表示をシンプルに決めていれば（募集の記録、保存済みの勤務、店舗が最後に選んだ表示）シンプルで開く",
    (_label, options) => {
      const { result } = renderController({ ...options, data: { ...(options.data ?? data), shiftDetailMode: false } });

      expect(result.current.viewModel.shiftForm.initialDetailMode).toBe(false);
    },
  );

  it("何も設定していない店舗でも、サーバーが開く表示をくわしくに決めていればくわしくで開く", () => {
    const { result } = renderController({ data: { ...data, shiftDetailMode: true }, staffing: emptyStaffing });

    expect(result.current.viewModel.shiftForm.initialDetailMode).toBe(true);
  });

  it("開いたあとで店舗の設定が変わっても、表示の初期状態を変えない", () => {
    const { result, rerender } = renderHook(
      ({ staffing }: { staffing: ShiftBoardStaffingData }) =>
        useShiftBoardPageController(data, recruitmentId, undefined, undefined, staffing),
      { wrapper: Scope, initialProps: { staffing: emptyStaffing } },
    );

    rerender({ staffing: templateStaffing });

    expect(result.current.viewModel.shiftForm.initialDetailMode).toBe(false);
    expect(result.current.viewModel.shiftForm.staffing?.templates).toEqual([{ id: templateId, name: "平日" }]);
  });
});

describe("スタッフの並び替え", () => {
  it("店舗が選んだ並び替えを渡し、まだ選んでいない店舗は「勤務時間順」にする", () => {
    const unset = renderInitialized({ staffing: emptyStaffing });
    expect(unset.result.current.viewModel.shiftForm.staffSortMode).toBe("workTime");

    const fixed = renderInitialized({ data: { ...data, shiftStaffSortMode: "fixed" }, staffing: emptyStaffing });
    expect(fixed.result.current.viewModel.shiftForm.staffSortMode).toBe("fixed");
  });

  it("表示設定で変えると、保存を待たずに画面を切り替え、選んだ並び替えを店舗へ保存する", async () => {
    const { result } = renderInitialized({ data: { ...data, shiftStaffSortMode: "fixed" }, staffing: emptyStaffing });

    await act(async () => result.current.viewModel.shiftForm.detailActions.requestStaffSortModeChange?.("workTime"));

    expect(result.current.viewModel.shiftForm.staffSortMode).toBe("workTime");
    expect(mocks.setShiftStaffSortMode.mock.calls).toEqual([[{ mode: "workTime" }]]);
    // 勤務や下書きには触れない。
    expect(mocks.switchShiftDetailMode).not.toHaveBeenCalled();
  });

  it("ほかの管理者や端末が並び替えを変えたら、届いた店舗の並び替えへ画面を合わせる", () => {
    const { result, rerender } = renderHook(
      ({ current }: { current: ShiftBoardData }) =>
        useShiftBoardPageController(current, recruitmentId, undefined, undefined, emptyStaffing),
      { wrapper: Scope, initialProps: { current: { ...data, shiftStaffSortMode: "fixed" } } },
    );
    expect(result.current.viewModel.shiftForm.staffSortMode).toBe("fixed");

    rerender({ current: { ...data, shiftStaffSortMode: "workTime" } });

    expect(result.current.viewModel.shiftForm.staffSortMode).toBe("workTime");
    // 届いた値へ合わせるだけで、この画面からは保存しない。
    expect(mocks.setShiftStaffSortMode).not.toHaveBeenCalled();
  });

  it("保存できなければ、元の並び替えへ戻して誤りを伝える", async () => {
    mocks.setShiftStaffSortMode.mockRejectedValue(new Error("failed"));
    const { result } = renderInitialized({ data: { ...data, shiftStaffSortMode: "fixed" }, staffing: emptyStaffing });

    await act(async () => result.current.viewModel.shiftForm.detailActions.requestStaffSortModeChange?.("workTime"));

    expect(result.current.viewModel.shiftForm.staffSortMode).toBe("fixed");
    expect(mocks.showErrorToast).toHaveBeenCalledTimes(1);
  });
});

describe("表示の切り替え", () => {
  const savedDraftData: ShiftBoardData = { ...data, recruitment: { ...data.recruitment, draftSavedAt: 1 } };
  const editedShift = (shifts: ShiftData[]): ShiftData[] =>
    shifts.map((shift, index) =>
      index === 0 ? { ...shift, positions: shift.positions.map((position) => ({ ...position, end: "17:00" })) } : shift,
    );

  it("下書きも未保存の編集もなければ、確認せずに、選んだ表示を保存して下書きを消す処理を呼ぶ", async () => {
    const { result } = renderInitialized({ staffing: emptyStaffing });

    await act(async () => result.current.viewModel.shiftForm.detailActions.requestDetailModeChange?.(true));

    expect(result.current.viewModel.detailModeSwitchDialog.isOpen).toBe(false);
    expect(mocks.switchShiftDetailMode.mock.calls).toEqual([
      [{ recruitmentId, expectedEditVersion: 0, isDetailMode: true }],
    ]);
  });

  it("保存済みの下書きがあれば、確認を出し、キャンセルでは何も呼ばない", async () => {
    const { result } = renderInitialized({ data: savedDraftData, staffing: emptyStaffing });

    await act(async () => result.current.viewModel.shiftForm.detailActions.requestDetailModeChange?.(true));
    expect(result.current.viewModel.detailModeSwitchDialog.isOpen).toBe(true);

    act(() => result.current.intents.onCancelDetailModeSwitch());

    expect(result.current.viewModel.detailModeSwitchDialog.isOpen).toBe(false);
    expect(mocks.switchShiftDetailMode).not.toHaveBeenCalled();
  });

  it("保存済みの下書きがなくても、未保存の編集があれば確認を出し、確認で切り替えるまで何も呼ばない", async () => {
    const { result } = renderInitialized({ staffing: emptyStaffing });
    act(() => result.current.intents.onShiftsChange(editedShift(result.current.viewModel.shiftForm.initialShifts)));

    await act(async () => result.current.viewModel.shiftForm.detailActions.requestDetailModeChange?.(false));

    expect(result.current.viewModel.detailModeSwitchDialog.isOpen).toBe(true);
    expect(mocks.switchShiftDetailMode).not.toHaveBeenCalled();

    await act(async () => result.current.intents.onConfirmDetailModeSwitch());

    expect(mocks.switchShiftDetailMode.mock.calls).toEqual([
      [{ recruitmentId, expectedEditVersion: 0, isDetailMode: false }],
    ]);
  });

  it("保存済みの下書きがあれば、確認で切り替えると選んだ表示で処理を呼ぶ", async () => {
    const { result } = renderInitialized({ data: savedDraftData, staffing: emptyStaffing });

    await act(async () => result.current.viewModel.shiftForm.detailActions.requestDetailModeChange?.(true));
    expect(mocks.switchShiftDetailMode).not.toHaveBeenCalled();

    await act(async () => result.current.intents.onConfirmDetailModeSwitch());

    expect(mocks.switchShiftDetailMode.mock.calls).toEqual([
      [{ recruitmentId, expectedEditVersion: 0, isDetailMode: true }],
    ]);
  });

  it("切り替えに失敗したら、確認を閉じて誤りを伝える", async () => {
    mocks.switchShiftDetailMode.mockRejectedValue(new Error("failed"));
    const { result } = renderInitialized({ data: savedDraftData, staffing: emptyStaffing });
    await act(async () => result.current.viewModel.shiftForm.detailActions.requestDetailModeChange?.(true));

    await act(async () => result.current.intents.onConfirmDetailModeSwitch());

    expect(result.current.viewModel.detailModeSwitchDialog.isOpen).toBe(false);
    expect(mocks.showErrorToast).toHaveBeenCalledTimes(1);
  });

  it("確定済みの募集、期間が終わった募集、変更できない画面では、切り替えを出さない", () => {
    const confirmed = renderController({
      data: { ...data, recruitment: { ...data.recruitment, status: "confirmed", confirmedAt: 1 } },
      staffing: emptyStaffing,
    });
    // 期間が終わった、確定していない募集。保存できないため、切り替えで消した下書きを入れ直せない。
    const past = renderController({
      data: { ...data, recruitment: { ...data.recruitment, periodStart: "2020-01-20", periodEnd: "2020-01-26" } },
      staffing: emptyStaffing,
    });
    const readOnly = renderController({
      data: { ...data, canWriteBusinessData: false, businessWriteBlockReason: "usageLimitExceeded" },
      staffing: emptyStaffing,
    });

    for (const { result } of [confirmed, past, readOnly]) {
      expect(result.current.viewModel.shiftForm.canSwitchDetailMode).toBe(false);
      expect(result.current.viewModel.shiftForm.detailActions.requestDetailModeChange).toBeUndefined();
    }
  });
});

describe("自動作成の操作を出す条件", () => {
  it("店舗の設定を読めて、未確定で、書き込める場合に出す", () => {
    const { result } = renderController({ staffing: emptyStaffing });

    expect(result.current.viewModel.shiftForm.detailActions.autoCreateAction).toEqual({
      onCreate: expect.any(Function),
      isLoading: false,
      // AIを使えない環境では、AIで作れない理由を渡す。
      aiUnavailableReason: "notConfigured",
      aiRemainingCount: 3,
    });
  });

  it.each<[string, RenderOptions]>([
    ["店舗の設定が渡されない", {}],
    [
      "募集が確定済み",
      {
        data: { ...data, recruitment: { ...data.recruitment, status: "confirmed", confirmedAt: 1 } },
        staffing: emptyStaffing,
      },
    ],
    [
      "閲覧専用",
      {
        data: { ...data, canWriteBusinessData: false, businessWriteBlockReason: "usageLimitExceeded" },
        staffing: emptyStaffing,
      },
    ],
    ["組織・店舗scopeがない", { staffing: emptyStaffing, wrapper: ({ children }) => children }],
    ["組織・店舗scopeが別の店舗を指す", { staffing: emptyStaffing, wrapper: OtherShopScope }],
  ])("%s場合は出さない", (_label, options) => {
    const { result } = renderController(options);

    expect(Object.hasOwn(result.current.viewModel.shiftForm.detailActions, "autoCreateAction")).toBe(false);
  });
});

describe("希望シフトから自動で作成する", () => {
  const noHistory = { recruitmentCount: 0, staffs: [] };

  function renderWithApply(staffing: ShiftBoardStaffingData = templateStaffing) {
    const hook = renderInitialized({ staffing });
    const apply = vi.fn<(update: (current: ShiftData[]) => ShiftData[]) => void>();
    hook.result.current.viewModel.shiftForm.applyShiftsRef.current = apply;
    return { ...hook, apply };
  }

  const create = async (
    result: { current: ReturnType<typeof useShiftBoardPageController> },
    method: "rule" | "ai" = "rule",
    options: { includesBreaks: boolean } = { includesBreaks: true },
  ) => {
    await act(async () => {
      await result.current.viewModel.shiftForm.detailActions.autoCreateAction?.onCreate(method, options);
    });
  };

  it("この店舗と募集の過去の集計を1回読み、提出済みのスタッフの希望の内側へ勤務と休憩を入れて、下書きを置き換える", async () => {
    mocks.convexQuery.mockResolvedValue(noHistory);
    const { result, apply } = renderWithApply();
    // 未提出のスタッフに、手で入れた勤務がある状態から作る。
    const edited = result.current.viewModel.shiftForm.initialShifts.map((shift) =>
      shift.staffId === unsubmittedStaffId
        ? {
            ...shift,
            positions: [
              {
                id: "seg-manual",
                positionId: hallId,
                positionName: "ホール",
                color: "#0d9488",
                start: "09:00",
                end: "12:00",
              },
            ],
          }
        : shift,
    );
    act(() => result.current.intents.onShiftsChange(edited));

    await create(result);

    expect(mocks.convexQuery).toHaveBeenCalledExactlyOnceWith(mocks.autoCreateHistoryQueryReference, {
      shopId,
      expectedOrganizationId: organizationId,
      recruitmentId,
    });
    expect(apply).toHaveBeenCalledTimes(1);
    const initialShifts = result.current.viewModel.shiftForm.initialShifts;
    expect(apply.mock.calls[0][0](edited)).toEqual([
      {
        ...initialShifts[0],
        positions: [
          {
            id: `seg-${submittedStaffId}-${date}`,
            positionId: hallId,
            positionName: "ホール",
            color: "#0d9488",
            start: "10:00",
            end: "18:00",
          },
        ],
        // 8時間の勤務には、45分の休憩が勤務の中央に入る。
        breaks: [{ start: "13:30", end: "14:15" }],
      },
      // 未提出のスタッフには入れず、手で入れた勤務も残さない。
      initialShifts[1],
    ]);
    // ホールは9:00から22:00まで2人が必要で、1人しか入れない。作ったのは下書きなので、不足は知らせに足さない。
    expect(mocks.showSuccessToast).toHaveBeenCalledExactlyOnceWith({ title: "シフトを自動作成しました" });
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("休憩時間を作らない指定では、同じ勤務を休憩なしで入れる", async () => {
    mocks.convexQuery.mockResolvedValue(noHistory);
    const { result, apply } = renderWithApply();
    const initialShifts = result.current.viewModel.shiftForm.initialShifts;

    await create(result, "rule", { includesBreaks: false });

    expect(apply).toHaveBeenCalledTimes(1);
    const created = apply.mock.calls[0][0](initialShifts)[0];
    // 休憩を作る指定では、この8時間の勤務に45分の休憩が入る。
    expect(created.positions.map((position) => [position.start, position.end])).toEqual([["10:00", "18:00"]]);
    expect(Object.hasOwn(created, "breaks")).toBe(false);
  });

  it("店舗に休憩の決まりがあっても使わず、6時間ちょうどの勤務には休憩を入れない", async () => {
    mocks.convexQuery.mockResolvedValue(noHistory);
    const { result, apply } = renderWithApply({
      ...templateStaffing,
      // 「6時間以上の勤務に60分」の決まりが残っている店舗。
      breakRule: { minWorkMinutes: 360, breakMinutes: 60 },
      days: [
        {
          ...weekdayDay,
          requirements: { kind: "time", bars: [{ positionId: hallId, startTime: "12:00", endTime: "18:00" }] },
        },
      ],
    });
    const initialShifts = result.current.viewModel.shiftForm.initialShifts;

    await create(result);

    expect(apply).toHaveBeenCalledTimes(1);
    const created = apply.mock.calls[0][0](initialShifts)[0];
    expect(created.positions.map((position) => [position.start, position.end])).toEqual([["12:00", "18:00"]]);
    expect(Object.hasOwn(created, "breaks")).toBe(false);
  });

  it("作れる勤務が1件もない場合は、下書きを変えずに案内だけを出す", async () => {
    mocks.convexQuery.mockResolvedValue(noHistory);
    // どの日にも必要人数がない。
    const { result, apply } = renderWithApply(emptyStaffing);

    await create(result);

    expect(apply).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledExactlyOnceWith({ title: "作成できるシフトがありませんでした", type: "info" });
    expect(mocks.showSuccessToast).not.toHaveBeenCalled();
  });

  it("募集を確認できず集計がnullで返る場合は、下書きを変えずにエラーを知らせる", async () => {
    mocks.convexQuery.mockResolvedValue(null);
    const { result, apply } = renderWithApply();

    await create(result);

    expect(apply).not.toHaveBeenCalled();
    expect(mocks.showErrorToast).toHaveBeenCalledTimes(1);
    expect(mocks.showSuccessToast).not.toHaveBeenCalled();
  });

  it("集計の取得に失敗した場合は、下書きを変えずにエラーを知らせる", async () => {
    const error = new Error("network");
    mocks.convexQuery.mockRejectedValue(error);
    const { result, apply } = renderWithApply();

    await create(result);

    expect(apply).not.toHaveBeenCalled();
    expect(mocks.showErrorToast).toHaveBeenCalledExactlyOnceWith(error);
    expect(mocks.showSuccessToast).not.toHaveBeenCalled();
  });

  it("AIで作る処理はまだないため、AIを選んでも何も読まず、下書きを変えない", async () => {
    const { result, apply } = renderWithApply();

    await create(result, "ai");

    expect(mocks.convexQuery).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });

  it("シフト表が取り込みを受け付ける前は、集計を読まない", async () => {
    const { result } = renderInitialized({ staffing: templateStaffing });

    await create(result);

    expect(mocks.convexQuery).not.toHaveBeenCalled();
    expect(mocks.showSuccessToast).not.toHaveBeenCalled();
  });
});

describe("その日の必要人数の変更と設定ページへの導線", () => {
  type Controller = { current: ReturnType<typeof useShiftBoardPageController> };
  const actionsOf = (result: Controller) => {
    const actions = result.current.viewModel.shiftForm.detailActions.dayStaffingActions;
    if (!actions) throw new Error("dayStaffingActions is not provided");
    return actions;
  };

  it("選んだ日へテンプレートを当てる操作は、この募集と日付とテンプレートを1回で送り、成功を返す", async () => {
    const { result } = renderController({ staffing: templateStaffing });

    let applied: boolean | undefined;
    await act(async () => {
      applied = await actionsOf(result).onApplyTemplate([date], templateId);
    });

    expect(applied).toBe(true);
    expect(mocks.applyDayTemplateToDates.mock.calls).toEqual([[{ recruitmentId, dates: [date], templateId }]]);
    // 1日だけの変更は、帯が変わることで伝わるため、成功の通知を出さない。
    expect(mocks.showSuccessToast).not.toHaveBeenCalled();
  });

  it("複数の日へまとめて当てた場合は、1回の呼び出しで送り、日数を成功の通知で伝える", async () => {
    const { result } = renderController({ staffing: templateStaffing });

    await act(async () => {
      await actionsOf(result).onApplyTemplate(["2099-01-20", "2099-01-21", "2099-01-24"], templateId);
    });

    expect(mocks.applyDayTemplateToDates.mock.calls).toEqual([
      [{ recruitmentId, dates: ["2099-01-20", "2099-01-21", "2099-01-24"], templateId }],
    ]);
    expect(mocks.showSuccessToast).toHaveBeenCalledExactlyOnceWith({ title: "3日のテンプレートを変更しました" });
  });

  it("曜日の設定に戻す操作は、テンプレートをnullで送る", async () => {
    const { result } = renderController({ staffing: templateStaffing });

    await act(async () => {
      await actionsOf(result).onApplyTemplate([date], null);
    });

    expect(mocks.applyDayTemplateToDates.mock.calls).toEqual([[{ recruitmentId, dates: [date], templateId: null }]]);
  });

  it("テンプレートを当てる操作に失敗した場合は、エラーを知らせて失敗を返す", async () => {
    const error = new Error("rejected");
    mocks.applyDayTemplateToDates.mockRejectedValue(error);
    const { result } = renderController({ staffing: templateStaffing });

    let applied: boolean | undefined;
    await act(async () => {
      applied = await actionsOf(result).onApplyTemplate([date], templateId);
    });

    expect(applied).toBe(false);
    expect(mocks.showErrorToast).toHaveBeenCalledExactlyOnceWith(error);
    expect(mocks.showSuccessToast).not.toHaveBeenCalled();
  });

  it("処理中にもう一度当てても、2回目は送らずに失敗を返す", async () => {
    let resolveFirst: (value: null) => void = () => {};
    mocks.applyDayTemplateToDates.mockReturnValue(
      new Promise<null>((resolve) => {
        resolveFirst = resolve;
      }),
    );
    const { result } = renderController({ staffing: templateStaffing });

    let first: Promise<boolean> | undefined;
    let second: boolean | undefined;
    await act(async () => {
      first = actionsOf(result).onApplyTemplate([date], templateId);
      second = await actionsOf(result).onApplyTemplate([date], null);
    });
    expect(second).toBe(false);
    expect(actionsOf(result).isPending).toBe(true);

    await act(async () => {
      resolveFirst(null);
      await first;
    });

    expect(mocks.applyDayTemplateToDates).toHaveBeenCalledTimes(1);
    expect(actionsOf(result).isPending).toBe(false);
  });

  it("テンプレートを当て直して必要人数が変わっても、編集中の勤務を消さず、そのまま保存する", async () => {
    const { result, rerender } = renderHook(
      ({ staffing }: { staffing: ShiftBoardStaffingData }) =>
        useShiftBoardPageController(data, recruitmentId, undefined, undefined, staffing),
      { wrapper: Scope, initialProps: { staffing: emptyStaffing } },
    );
    const initialShifts = result.current.viewModel.shiftForm.initialShifts;
    act(() => result.current.intents.onShiftsChange(initialShifts));
    // 未提出のスタッフへ、保存していない勤務を入れる。
    const edited = initialShifts.map((shift) =>
      shift.staffId === unsubmittedStaffId
        ? {
            ...shift,
            positions: [
              {
                id: "seg-manual",
                positionId: hallId,
                positionName: "ホール",
                color: "#0d9488",
                start: "09:00",
                end: "12:00",
              },
            ],
          }
        : shift,
    );
    act(() => result.current.intents.onShiftsChange(edited));

    await act(async () => {
      await actionsOf(result).onApplyTemplate([date], templateId);
    });
    // テンプレートを当てたあとの必要人数が、queryの更新で届く。
    rerender({ staffing: templateStaffing });

    expect(mocks.save).not.toHaveBeenCalled();
    expect(result.current.viewModel.shiftForm.staffing?.days).toEqual([weekdayDay]);

    await act(async () => {
      result.current.intents.onSaveDraft();
    });

    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(
      mocks.save.mock.calls[0][0].assignments.map(
        (assignment: { staffId: string; startTime: string; endTime: string }) => [
          assignment.staffId,
          assignment.startTime,
          assignment.endTime,
        ],
      ),
    ).toEqual([
      [submittedStaffId, "10:00", "18:00"],
      [unsubmittedStaffId, "09:00", "12:00"],
    ]);
  });

  it("確定済みで必要人数を変えられない募集には、必要人数の操作を出さず、設定ページへの導線だけを出す", () => {
    const { result } = renderController({
      data: { ...data, recruitment: { ...data.recruitment, status: "confirmed", confirmedAt: 1 } },
      staffing: {
        ...templateStaffing,
        isLocked: true,
        days: [{ ...weekdayDay, source: "confirmed", templateId: null }],
      },
    });

    expect(result.current.viewModel.shiftForm.staffing?.isLocked).toBe(true);
    expect(Object.keys(result.current.viewModel.shiftForm.detailActions)).toEqual([
      "onOpenSetup",
      "requestStaffSortModeChange",
    ]);
  });

  it.each<[string, Partial<ShiftBoardData>]>([
    ["利用制限で書き込めない", { canWriteBusinessData: false, businessWriteBlockReason: "usageLimitExceeded" }],
    [
      "支払い結果の確認中で書き込めない",
      { canWriteBusinessData: false, businessWriteBlockReason: "paymentResultPending" },
    ],
  ])("%s場合は、必要人数の操作を出さず、設定ページへの導線だけを出す", (_label, overrides) => {
    const { result } = renderController({ data: { ...data, ...overrides }, staffing: emptyStaffing });

    expect(result.current.viewModel.isReadOnly).toBe(true);
    expect(Object.keys(result.current.viewModel.shiftForm.detailActions)).toEqual([
      "onOpenSetup",
      "requestStaffSortModeChange",
    ]);
  });

  it("募集条件が変わって再読み込みを案内している間は、必要人数の操作を出さない", () => {
    const { result, rerender } = renderHook(
      ({ current }: { current: ShiftBoardData }) =>
        useShiftBoardPageController(current, recruitmentId, undefined, undefined, emptyStaffing),
      { wrapper: Scope, initialProps: { current: data } },
    );
    expect(Object.keys(result.current.viewModel.shiftForm.detailActions).sort()).toEqual([
      "autoCreateAction",
      "dayStaffingActions",
      "onOpenSetup",
      "requestDetailModeChange",
      "requestStaffSortModeChange",
    ]);

    rerender({ current: { ...data, recruitment: { ...data.recruitment, editVersion: 1 } } });

    expect(result.current.viewModel.isRecruitmentChanged).toBe(true);
    expect(Object.keys(result.current.viewModel.shiftForm.detailActions)).toEqual([
      "onOpenSetup",
      "requestStaffSortModeChange",
    ]);
  });

  it("設定ページへの導線は、この店舗の「必要人数設定」を組織を指定して開く", () => {
    const { result } = renderController({ staffing: emptyStaffing });

    act(() => result.current.viewModel.shiftForm.detailActions.onOpenSetup?.());

    expect(mocks.navigate).toHaveBeenCalledExactlyOnceWith({
      to: "/manage/shops/$shopId/shift-setup",
      params: { shopId },
      search: { org: organizationId },
    });
  });

  it.each<[string, RenderOptions["wrapper"]]>([
    ["組織・店舗scopeがない", ({ children }) => children],
    ["組織・店舗scopeが別の店舗を指す", OtherShopScope],
  ])("%s利用箇所には、くわしく表示の操作を1つも出さない", (_label, wrapper) => {
    const { result } = renderController({ staffing: emptyStaffing, wrapper });

    expect(result.current.viewModel.shiftForm.detailActions).toEqual({});
  });
});

describe("見習いだけの時間帯の確認事項", () => {
  const newcomerId = "staff-newcomer" as Id<"staffs">;
  // 提出済みの見習いが10:00〜18:00にホール、提出済みの一人前スタッフが10:00〜14:00にホールへ入る。
  const newcomerData: ShiftBoardData = {
    ...data,
    positions: [hall, kitchen],
    staffs: [
      { _id: submittedStaffId, name: "提出済み", isSubmitted: true, wasSubmittedAtDraft: false },
      { _id: newcomerId, name: "見習い", isSubmitted: true, wasSubmittedAtDraft: false },
    ],
    requestedSlots: [
      { staffId: submittedStaffId, date, startTime: "10:00", endTime: "14:00" },
      { staffId: newcomerId, date, startTime: "10:00", endTime: "18:00" },
    ],
    shiftAssignments: [
      { staffId: submittedStaffId, date, startTime: "10:00", endTime: "14:00", positionId: hallId },
      { staffId: newcomerId, date, startTime: "10:00", endTime: "18:00", positionId: hallId },
    ],
  };
  const newcomerStaffing: ShiftBoardStaffingData = {
    ...emptyStaffing,
    // ホールでは見習い、キッチンでは一人前。
    staffProfiles: [{ staffId: newcomerId, positionSkills: [{ positionId: hallId, level: "newcomer" }] }],
  };
  const period = { date, positionId: hallId, scope: { kind: "time", start: "14:00", end: "18:00" } };
  const item = {
    key: `newcomer-${date}-${hallId}-14:00`,
    date,
    dateLabel: "1/20(火)",
    label: "14:00〜18:00 ホールが見習いだけ",
  };
  const openConfirm = (result: { current: ReturnType<typeof useShiftBoardPageController> }) =>
    act(() => result.current.intents.onConfirmRequest());

  it("見習いだけが残る時間帯を、日、ポジション、時間帯の単位で、シフト表と確定の確認へ渡す", () => {
    const { result } = renderInitialized({ data: newcomerData, staffing: newcomerStaffing });

    expect(result.current.viewModel.shiftForm.newcomerOnlyPeriods).toEqual([period]);
    // スタッフ1人に結び付く確認事項とは別に持つ。
    expect(result.current.viewModel.shiftForm.validationWarnings).toEqual([]);

    openConfirm(result);

    // 見習いだけの時間帯があっても、確定の確認を開ける。
    expect(result.current.viewModel.shiftForm.validationIssues).toEqual([]);
    expect(result.current.viewModel.confirmDialog.isOpen).toBe(true);
    expect(result.current.viewModel.confirmDialog.staffingItems).toEqual([item]);
  });

  it("見習いだけの時間帯があっても、下書きを保存できる", async () => {
    const { result } = renderInitialized({ data: newcomerData, staffing: newcomerStaffing });

    await act(async () => {
      result.current.intents.onSaveDraft();
    });

    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.showSuccessToast).toHaveBeenCalledExactlyOnceWith({ title: "下書きを保存しました" });
  });

  it("勤務を編集すると、見習いだけの時間帯を数え直す", () => {
    const { result } = renderInitialized({ data: newcomerData, staffing: newcomerStaffing });
    const withoutStandard = result.current.viewModel.shiftForm.initialShifts.map((shift) =>
      shift.staffId === submittedStaffId ? { ...shift, positions: [] } : shift,
    );

    act(() => result.current.intents.onShiftsChange(withoutStandard));
    openConfirm(result);

    expect(result.current.viewModel.confirmDialog.staffingItems.map((entry) => entry.label)).toEqual([
      "10:00〜18:00 ホールが見習いだけ",
    ]);
  });

  it("ホールで見習いのスタッフが、一人前のキッチンに1人で入る時間帯は出さない", () => {
    const { result } = renderInitialized({
      data: {
        ...newcomerData,
        shiftAssignments: [
          { staffId: submittedStaffId, date, startTime: "10:00", endTime: "14:00", positionId: hallId },
          { staffId: newcomerId, date, startTime: "10:00", endTime: "18:00", positionId: kitchenId },
        ],
      },
      staffing: newcomerStaffing,
    });
    openConfirm(result);

    expect(result.current.viewModel.shiftForm.newcomerOnlyPeriods).toEqual([]);
    expect(result.current.viewModel.confirmDialog.staffingItems).toEqual([]);
  });

  it("見習いの印がないスタッフだけの店舗では、何も出さない", () => {
    const { result } = renderInitialized({ data: newcomerData, staffing: emptyStaffing });
    openConfirm(result);

    expect(result.current.viewModel.shiftForm.newcomerOnlyPeriods).toEqual([]);
    expect(result.current.viewModel.confirmDialog.staffingItems).toEqual([]);
  });

  it("確定済みのシフトを開き直しただけでは出さず、勤務を変えた日のものだけを出す", () => {
    const { result } = renderInitialized({
      data: { ...newcomerData, recruitment: { ...newcomerData.recruitment, status: "confirmed", confirmedAt: 1 } },
      staffing: newcomerStaffing,
    });
    expect(result.current.viewModel.shiftForm.newcomerOnlyPeriods).toEqual([]);

    const edited = result.current.viewModel.shiftForm.initialShifts.map((shift) =>
      shift.staffId === submittedStaffId
        ? { ...shift, positions: shift.positions.map((position) => ({ ...position, end: "13:00" })) }
        : shift,
    );
    act(() => result.current.intents.onShiftsChange(edited));
    openConfirm(result);

    expect(result.current.viewModel.confirmDialog.staffingItems.map((entry) => entry.label)).toEqual([
      "13:00〜18:00 ホールが見習いだけ",
    ]);
  });
});

describe("確定の前の確認の一覧", () => {
  const openConfirm = (result: { current: ReturnType<typeof useShiftBoardPageController> }) =>
    act(() => result.current.intents.onConfirmRequest());

  it("本文の最初に、届く期間と届け方を書き、未提出の人を渡す", () => {
    const { result } = renderInitialized();
    openConfirm(result);

    expect(result.current.viewModel.confirmDialog).toMatchObject({
      description: "スタッフに、1/20(火)〜1/20(火)のシフトがメール・LINEで届きます",
      unsubmittedNames: ["未提出"],
    });
  });

  it("希望と違う勤務を、人ごとに、希望と、変更後と同じ書き方の勤務を添えて渡す", () => {
    const { result } = renderInitialized({
      data: {
        ...data,
        shiftDetailMode: false,
        // 提出済みの人は希望の10:00〜18:00より早く入り、未提出の人にも勤務がある。
        shiftAssignments: [
          { staffId: submittedStaffId, date, startTime: "09:00", endTime: "18:00", positionId: hallId },
          { staffId: unsubmittedStaffId, date, startTime: "10:00", endTime: "15:00", positionId: hallId },
        ],
      },
    });
    openConfirm(result);

    expect(
      result.current.viewModel.confirmDialog.requestMismatches.toSorted((a, b) => a.staffId.localeCompare(b.staffId)),
    ).toEqual([
      {
        staffId: submittedStaffId,
        staffName: "提出済み",
        rows: [{ date, dateLabel: "1/20(火)", requestLabel: "10:00-18:00", workLabel: "09:00-18:00" }],
      },
      {
        staffId: unsubmittedStaffId,
        staffName: "未提出",
        rows: [{ date, dateLabel: "1/20(火)", requestLabel: "未提出", workLabel: "10:00-15:00" }],
      },
    ]);
  });

  it("「くわしく」では、必要人数より人が足りない時間帯を渡す", () => {
    const { result } = renderInitialized({
      data: {
        ...data,
        shiftDetailMode: true,
        shiftAssignments: [
          { staffId: submittedStaffId, date, startTime: "10:00", endTime: "18:00", positionId: hallId },
        ],
      },
      staffing: templateStaffing,
    });
    openConfirm(result);

    // ホールは9:00〜22:00に2人が必要で、10:00〜18:00だけ1人いる。ポジションが1つの店舗では、ポジション名を省く。
    expect(result.current.viewModel.confirmDialog.staffingItems.map((entry) => entry.label)).toEqual([
      "09:00〜10:00 2人足りない",
      "10:00〜18:00 1人足りない",
      "18:00〜22:00 2人足りない",
    ]);
  });

  it("「シンプル」では、必要人数があっても人が足りない時間帯を渡さない", () => {
    const { result } = renderInitialized({
      data: {
        ...data,
        shiftDetailMode: false,
        shiftAssignments: [
          { staffId: submittedStaffId, date, startTime: "10:00", endTime: "18:00", positionId: hallId },
        ],
      },
      staffing: templateStaffing,
    });
    openConfirm(result);

    expect(result.current.viewModel.confirmDialog.staffingItems).toEqual([]);
  });
});

describe("AIで作成する", () => {
  const aiStaffing: ShiftBoardStaffingData = { ...templateStaffing, isAiDraftConfigured: true };

  function renderWithApply(staffing: ShiftBoardStaffingData = aiStaffing) {
    const hook = renderInitialized({ staffing });
    const apply = vi.fn<(update: (current: ShiftData[]) => ShiftData[]) => void>();
    hook.result.current.viewModel.shiftForm.applyShiftsRef.current = apply;
    return { ...hook, apply };
  }

  const createWithAi = async (result: { current: ReturnType<typeof useShiftBoardPageController> }) => {
    let isDone: boolean | undefined;
    await act(async () => {
      isDone = await result.current.viewModel.shiftForm.detailActions.autoCreateAction?.onCreate("ai", {
        includesBreaks: false,
      });
    });
    return isDone;
  };

  it("AIを使える環境の時間指定の募集では、AIで作れない理由を渡さない", () => {
    const { result } = renderController({ staffing: aiStaffing });

    expect(result.current.viewModel.shiftForm.detailActions.autoCreateAction).toEqual({
      onCreate: expect.any(Function),
      isLoading: false,
      aiRemainingCount: 3,
    });
  });

  it("この募集でAIを使える残りの回数を、そのまま渡す", () => {
    const { result } = renderController({ staffing: { ...aiStaffing, aiDraftRemainingCount: 0 } });

    expect(result.current.viewModel.shiftForm.detailActions.autoCreateAction?.aiRemainingCount).toBe(0);
  });

  it("時間指定でない募集では、AIを使える環境でも、AIで作れない理由を渡す", () => {
    const { result } = renderController({
      data: { ...data, submissionPattern: { kind: "dateOnly" } },
      staffing: aiStaffing,
    });

    expect(result.current.viewModel.shiftForm.detailActions.autoCreateAction?.aiUnavailableReason).toBe("unsupported");
  });

  it("この店舗と募集を指定してAIの作成を1回呼び、返った勤務で下書きを置き換える", async () => {
    mocks.convexAction.mockResolvedValue({
      status: "ok",
      shifts: [
        {
          staffId: submittedStaffId,
          date,
          segments: [{ startTime: "10:00", endTime: "15:30", positionId: hallId }],
          breaks: [],
        },
      ],
    });
    const { result, apply } = renderWithApply();
    const initialShifts = result.current.viewModel.shiftForm.initialShifts;

    await expect(createWithAi(result)).resolves.toBe(true);

    expect(mocks.convexAction).toHaveBeenCalledExactlyOnceWith(mocks.createAiDraftReference, {
      shopId,
      expectedOrganizationId: organizationId,
      recruitmentId,
      includesBreaks: false,
    });
    // 画面の中では作らないため、過去の集計は読まない。
    expect(mocks.convexQuery).not.toHaveBeenCalled();
    expect(apply).toHaveBeenCalledTimes(1);
    const created = apply.mock.calls[0][0](initialShifts)[0];
    expect(created.positions.map((position) => [position.positionId, position.start, position.end])).toEqual([
      [hallId, "10:00", "15:30"],
    ]);
    expect(mocks.showSuccessToast).toHaveBeenCalledExactlyOnceWith({ title: "シフトを自動作成しました" });
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it.each<[string, { title: string; description?: string }]>([
    ["rateLimited", { title: "少し時間をおいて、もう一度お試しください" }],
    ["limitReached", { title: "回数の上限に達しました" }],
    ["busy", { title: "混み合っています", description: "少し時間をおいて、もう一度お試しください。" }],
    ["declined", { title: "エラー", description: "少し時間をおいて、もう一度お試しください。" }],
    ["billing", { title: "エラー", description: "少し時間をおいて、もう一度お試しください。" }],
    ["unavailable", { title: "エラー", description: "少し時間をおいて、もう一度お試しください。" }],
    ["notConfigured", { title: "エラー", description: "少し時間をおいて、もう一度お試しください。" }],
    ["unsupported", { title: "エラー", description: "少し時間をおいて、もう一度お試しください。" }],
  ])(
    "作成できなかった理由が%sなら、下書きを変えずに知らせを出し、ダイアログを閉じさせない",
    async (reason, message) => {
      mocks.convexAction.mockResolvedValue({ status: "failed", reason });
      const { result, apply } = renderWithApply();

      await expect(createWithAi(result)).resolves.toBe(false);

      expect(apply).not.toHaveBeenCalled();
      expect(mocks.toast).toHaveBeenCalledExactlyOnceWith({
        ...message,
        type: "error",
        duration: Number.POSITIVE_INFINITY,
      });
      expect(mocks.showSuccessToast).not.toHaveBeenCalled();
    },
  );

  it("作れる勤務が1件もない場合は、下書きを変えずに案内だけを出す", async () => {
    mocks.convexAction.mockResolvedValue({ status: "ok", shifts: [] });
    const { result, apply } = renderWithApply();

    await expect(createWithAi(result)).resolves.toBe(true);

    expect(apply).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledExactlyOnceWith({ title: "作成できるシフトがありませんでした", type: "info" });
  });

  it("呼び出しが失敗した場合は、下書きを変えずにエラーを出し、ダイアログを閉じさせない", async () => {
    const error = new Error("network");
    mocks.convexAction.mockRejectedValue(error);
    const { result, apply } = renderWithApply();

    await expect(createWithAi(result)).resolves.toBe(false);

    expect(apply).not.toHaveBeenCalled();
    expect(mocks.showErrorToast).toHaveBeenCalledExactlyOnceWith(error);
  });
});

describe("自動作成と確定の計測", () => {
  const aiStaffing: ShiftBoardStaffingData = { ...templateStaffing, isAiDraftConfigured: true };
  const noHistory = { recruitmentCount: 0, staffs: [] };

  function renderWithApply(options: RenderOptions = {}) {
    const hook = renderInitialized({ staffing: aiStaffing, ...options });
    hook.result.current.viewModel.shiftForm.applyShiftsRef.current = vi.fn();
    return hook;
  }
  const autoCreate = async (
    result: { current: ReturnType<typeof useShiftBoardPageController> },
    method: "rule" | "ai",
  ) => {
    await act(async () => {
      await result.current.viewModel.shiftForm.detailActions.autoCreateAction?.onCreate(method, {
        includesBreaks: false,
      });
    });
  };
  const saveDraft = async (result: { current: ReturnType<typeof useShiftBoardPageController> }) => {
    await act(async () => {
      result.current.intents.onSaveDraft();
    });
  };
  const confirm = async (result: { current: ReturnType<typeof useShiftBoardPageController> }) => {
    await act(async () => {
      result.current.intents.onConfirmDialogSubmit();
    });
  };
  const trackedEvents = (kind: string) =>
    mocks.trackProductEvent.mock.calls.map(([event]) => event).filter((event) => event.kind === kind);

  it("希望シフトから作ると、作った勤務の件数を送り、AIを呼んでいないものとして数える", async () => {
    mocks.convexQuery.mockResolvedValue(noHistory);
    const { result } = renderWithApply();

    await autoCreate(result, "rule");

    expect(trackedEvents("shift_auto_create")).toEqual([
      {
        kind: "shift_auto_create",
        method: "rule",
        result: "created",
        includesBreaks: false,
        submissionPattern: "time",
        aiCalled: false,
        changedCount: 0,
        createdCount: 1,
      },
    ]);
  });

  it("AIで作ると、AIを呼んだかと、AIが変えた件数を、サーバーの返事のまま送る", async () => {
    mocks.convexAction.mockResolvedValue({
      status: "ok",
      shifts: [
        {
          staffId: submittedStaffId,
          date,
          segments: [{ startTime: "10:00", endTime: "15:30", positionId: hallId }],
          breaks: [],
        },
      ],
      aiCalled: true,
      changedCount: 1,
    });
    const { result } = renderWithApply();

    await autoCreate(result, "ai");

    expect(trackedEvents("shift_auto_create")).toEqual([
      {
        kind: "shift_auto_create",
        method: "ai",
        result: "created",
        includesBreaks: false,
        submissionPattern: "time",
        aiCalled: true,
        changedCount: 1,
        createdCount: 1,
      },
    ]);
  });

  it("自動作成してから保存すると、自動作成した勤務を含む下書きとして保存し、確定も自動作成を経たものとして数える", async () => {
    mocks.convexQuery.mockResolvedValue(noHistory);
    const { result } = renderWithApply();

    await saveDraft(result);
    expect(mocks.save.mock.calls.at(-1)?.[0]).toMatchObject({ includesAutoCreated: false });

    await autoCreate(result, "rule");
    await saveDraft(result);
    expect(mocks.save.mock.calls.at(-1)?.[0]).toMatchObject({ includesAutoCreated: true });

    await confirm(result);
    expect(mocks.save.mock.calls.at(-1)?.[0]).toMatchObject({ includesAutoCreated: true });
    expect(trackedEvents("shift_confirm")).toEqual([
      { kind: "shift_confirm", intent: "confirm", detailMode: true, usedAutoCreate: true },
    ]);
  });

  it("別の端末や別の管理者が自動作成した下書きを保存していれば、この画面で作っていなくても、自動作成を経た確定として数える", async () => {
    const { result } = renderWithApply({
      data: { ...data, recruitment: { ...data.recruitment, draftSavedAt: 1, draftAutoCreated: true } },
    });

    await confirm(result);

    expect(mocks.save.mock.calls.at(-1)?.[0]).toMatchObject({ includesAutoCreated: false });
    expect(trackedEvents("shift_confirm")).toEqual([
      { kind: "shift_confirm", intent: "confirm", detailMode: true, usedAutoCreate: true },
    ]);
  });

  it("表示を切り替えて下書きを消したあとは、自動作成した勤務を含まない下書きとして保存する", async () => {
    mocks.convexQuery.mockResolvedValue(noHistory);
    const { result } = renderWithApply();
    await autoCreate(result, "rule");

    await act(async () => result.current.viewModel.shiftForm.detailActions.requestDetailModeChange?.(false));
    await act(async () => result.current.intents.onConfirmDetailModeSwitch());
    await saveDraft(result);

    expect(mocks.switchShiftDetailMode).toHaveBeenCalledTimes(1);
    expect(mocks.save.mock.calls.at(-1)?.[0]).toMatchObject({ includesAutoCreated: false });
  });
});
