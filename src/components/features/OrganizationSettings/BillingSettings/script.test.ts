import { describe, expect, it } from "vitest";
import type { BillingProductPlan, OrganizationBillingView } from "../types";
import {
  billingUnavailableMessage,
  formatBillingBoundaryDate,
  formatRenewalInterval,
  getRequiredReductions,
  resolveBillingPlanAction,
} from "./script";

const baseBilling: OrganizationBillingView = {
  state: "standard",
  currentPlan: "standard",
  isComplimentary: false,
  hasTrialContinuation: false,
  stripeBillingAvailable: true,
  hasStripeCustomer: true,
  requiredReductions: { people: 0, shops: 0, managers: 0 },
  peopleUsage: { current: 4, max: 25, pendingInvitations: 0 },
  shopUsage: { current: 1, max: 5, pendingInvitations: 0 },
  managerUsage: { current: 1, max: 5, pendingInvitations: 0 },
  billingEmail: "billing@example.com",
  canManagePlan: true,
  canUpdatePaymentMethod: true,
  canUpdateBillingEmail: true,
  canScheduleFree: true,
};

describe("OrganizationSettings BillingSettings", () => {
  it.each([
    ["month", 1, "毎月"],
    ["month", 3, "3か月ごとに"],
    ["week", 2, "2週間ごとに"],
    ["day", 1, "1日ごとに"],
    ["year", 1, "1年ごとに"],
  ] as const)("料金の請求周期（%s × %i）に合わせて自動更新の周期を示す", (interval, intervalCount, expected) => {
    expect(formatRenewalInterval({ interval, intervalCount })).toBe(expected);
  });

  it.each([
    [{ state: "free", currentPlan: "free" }, "standard", "startPaidPlan"],
    [{ state: "free", currentPlan: "free" }, "pro", "startPaidPlan"],
    [{ state: "trial", currentPlan: "trial" }, "pro", "startPaidPlan"],
    [{ state: "standard", currentPlan: "standard" }, "pro", "changePaidPlanNow"],
    [{ state: "standard", currentPlan: "standard" }, "free", "scheduleServiceStop"],
    [{ state: "pro", currentPlan: "pro" }, "standard", "schedulePlanChange"],
    [{ state: "pro", currentPlan: "pro" }, "free", "scheduleServiceStop"],
    [
      { state: "trial", currentPlan: "trial", hasTrialContinuation: true, targetPlan: "pro" },
      "free",
      "cancelTrialContinuation",
    ],
    [{ state: "scheduledChange", currentPlan: "pro", targetPlan: "standard" }, "pro", "cancelScheduledPlanChange"],
  ] as const)("契約状態%oから%sへの操作を%sへ対応付ける", (overrides, targetPlan, expected) => {
    expect(
      resolveBillingPlanAction(
        { ...baseBilling, ...overrides } as OrganizationBillingView,
        targetPlan as BillingProductPlan,
      )?.kind,
    ).toBe(expected);
  });

  it("支払い不要Proは課金操作を返さない", () => {
    expect(resolveBillingPlanAction({ ...baseBilling, isComplimentary: true }, "free")).toBeNull();
  });

  it("Stripe課金が未準備なら課金操作を返さない", () => {
    expect(resolveBillingPlanAction({ ...baseBilling, stripeBillingAvailable: false }, "pro")).toBeNull();
  });

  it("トライアル終了境界をJSTの請求開始日へ整形する", () => {
    expect(formatBillingBoundaryDate(Date.parse("2026-09-01T00:00:00+09:00"))).toBe("2026年9月1日");
  });

  it("serverが返した現在プランの削減数を使う", () => {
    expect(
      getRequiredReductions({
        ...baseBilling,
        requiredReductions: { people: 1, shops: 0, managers: 1 },
        peopleUsage: { current: 26, max: 25, pendingInvitations: 0 },
        shopUsage: { current: 5, max: 5, pendingInvitations: 0 },
        managerUsage: { current: 6, max: 5, pendingInvitations: 0 },
      }),
    ).toEqual({ people: 1, shops: 0, managers: 1 });
  });

  it("ProからStandardへの変更前は現在のPro上限ではなく変更先上限で削減数を出す", () => {
    expect(
      getRequiredReductions(
        {
          ...baseBilling,
          state: "pro",
          currentPlan: "pro",
          peopleUsage: { current: 26, max: 50, pendingInvitations: 0 },
          requiredReductions: { people: 0, shops: 0, managers: 0 },
        },
        "standard",
      ),
    ).toEqual({ people: 1, shops: 0, managers: 0 });
  });

  it("価格未設定を内部設定値を含まない案内へ変換する", () => {
    expect(billingUnavailableMessage("price_unavailable")).toEqual({
      title: "決済機能は準備中です",
      description: "料金または決済設定の確認が完了してから、もう一度お試しください。",
      type: "info",
    });
  });
});
