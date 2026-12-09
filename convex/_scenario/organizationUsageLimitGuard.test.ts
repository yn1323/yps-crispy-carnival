import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import { resetResendEmailQueueForTest } from "../_lib/resend";
import {
  deliverPendingNotifications,
  runDueScheduledFunctions,
  stubNotificationProviders,
} from "../_test/notificationScenario.test-helper";
import { SCENARIO_NOW, scenarioDate, seedStaff } from "../_test/scenarioBuilders";
import { createScenario } from "../_test/scenarioFixtures";
import { seedOrganizationManagerShop } from "../_test/seed";
import { modules, schema } from "../_test/setup.test-helper";
import { DAY_MS } from "../constants";

const MANAGER = "usage_limit_guard_manager";

describe("プランの上限を超えたときの業務の停止と復帰シナリオ", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(SCENARIO_NOW);
    vi.stubEnv("DEBUG_MODE", "false");
    vi.stubEnv("DEBUG_NOTIFICATION_DELIVERY_MODE", "");
    resetResendEmailQueueForTest();
  });
  afterEach(() => {
    resetResendEmailQueueForTest();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("お試し期間が終わって店舗数が上限を超えると、シフトの保存、希望の提出、送信待ちの通知が止まり、店舗を減らすとすぐに再開できる", async () => {
    const providers = stubNotificationProviders();
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER);
    const staff = scenario.staff();

    // Arrange: お試し期間中の2店舗のグループで、1号店がシフトを募集し、募集の通知が送信待ちになっている。
    const trialEndsAt = SCENARIO_NOW + DAY_MS;
    const ids = await t.run(async (ctx) => {
      const seeded = await seedOrganizationManagerShop(ctx, {
        subject: MANAGER,
        email: "usage-limit-manager@example.com",
        shopName: "上限確認1号店",
        plan: "pro",
      });
      const billingState = await ctx.db
        .query("organizationBillingStates")
        .withIndex("by_organizationId", (q) => q.eq("organizationId", seeded.organizationId))
        .unique();
      if (!billingState) throw new Error("billing state not found");
      await ctx.db.patch(billingState._id, {
        state: { kind: "trial", trialEndsAt },
        freeManagerPersonId: undefined,
        freeShopId: undefined,
        version: 2,
        updatedAt: SCENARIO_NOW,
      });
      const secondShopId = await ctx.db.insert("shops", {
        organizationId: seeded.organizationId,
        name: "上限確認2号店",
        submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
        regularClosedDays: [],
        isDeleted: false,
      });
      const staffId = await seedStaff(ctx, {
        shopId: seeded.shopId,
        name: "上限確認スタッフ",
        email: "usage-limit-staff@example.com",
      });
      return { ...seeded, secondShopId, staffId };
    });
    asManager.selectShop(ids.shopId);
    const day1 = scenarioDate(7);
    const recruitmentId = await asManager.createRecruitment({
      periodStart: day1,
      periodEnd: scenarioDate(9),
      deadline: scenarioDate(3),
    });
    await runDueScheduledFunctions(t);
    const submitLink = await t.run(async (ctx) =>
      (await ctx.db.query("magicLinks").collect()).find(
        (link) => link.recruitmentId === recruitmentId && link.staffId === ids.staffId,
      ),
    );
    if (!submitLink) throw new Error("submit link is missing");
    const verified = await staff.verifyMagicLink(submitLink.token);
    if (verified.status !== "ok") throw new Error("submit link was not accepted");

    // Act: お試し期間が終わり、無料プランの店舗数（1店舗）を超えた状態になる。そのまま通知の配送が走る。
    vi.setSystemTime(trialEndsAt);
    await expect(
      t.mutation(internal.organizationBilling.mutations.processDeadline, {
        organizationId: ids.organizationId,
        expectedVersion: 2,
        expectedDeadlineAt: trialEndsAt,
      }),
    ).resolves.toMatchObject({ changed: true, stateKind: "free" });
    await t.action(internal.notificationOutbox.actions.processPending, {});
    await runDueScheduledFunctions(t);

    // Assert: 送信待ちだった募集の通知は、送信の直前に上限超過を理由に止まり、1通も送られない。
    const describeOutbox = async () =>
      (await t.run(async (ctx) => await ctx.db.query("notificationOutbox").collect())).map((job) => ({
        context: job.notificationContext,
        purpose: job.purpose,
        to: job.payload.kind === "email" ? job.payload.to : null,
        status: job.status,
        cancelReason: job.cancelReason,
      }));
    const stoppedRecruitmentNotice = {
      context: "notification.sendRecruitmentNotificationEmails",
      purpose: "business",
      to: "usage-limit-staff@example.com",
      status: "cancelled",
      cancelReason: "organization_usage_limit_exceeded",
    };
    await expect(describeOutbox()).resolves.toEqual([stoppedRecruitmentNotice]);
    expect(providers.emails).toEqual([]);

    // Act / Assert: 上限を超えている間は、シフトの保存、確定、募集の再送、スタッフの希望の提出を受け付けない。
    const shiftOfStaff = { staffId: ids.staffId, date: day1, startTime: "10:00", endTime: "18:00" };
    const submission = {
      sessionToken: verified.sessionToken,
      recruitmentId,
      acceptedLegal: true,
      submission: { kind: "time" as const, requests: [{ date: day1, startTime: "10:00", endTime: "18:00" }] },
    };
    const usageLimitError = "現在のプラン上限を超えているため";
    await expect(asManager.saveShiftAssignments({ recruitmentId, assignments: [shiftOfStaff] })).rejects.toThrowError(
      usageLimitError,
    );
    await expect(asManager.confirmRecruitment(recruitmentId)).rejects.toThrowError(usageLimitError);
    await expect(asManager.sendOpenRecruitmentNotifications(ids.staffId)).rejects.toThrowError(usageLimitError);
    await expect(staff.submitShiftRequests(submission)).rejects.toThrowError(usageLimitError);
    await expect(staff.getSubmissionPageData({ sessionToken: verified.sessionToken, recruitmentId })).resolves.toEqual({
      status: "unavailable",
      reason: "usage_limit_exceeded",
    });
    const boardWhileOverLimit = await asManager.getShiftBoardData(recruitmentId);
    expect(boardWhileOverLimit).toMatchObject({
      canWriteBusinessData: false,
      shiftAssignments: [],
      requestedSlots: [],
    });
    expect(boardWhileOverLimit?.recruitment.status).toBe("open");

    // Act: 上限を超えている間に、支払いのお知らせ先を変える。
    await expect(asManager.updateBillingEmail("usage-limit-billing@example.com")).resolves.toEqual({ changed: true });
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);

    // Assert: 支払いのお知らせ先の変更を知らせるメールだけは、上限を超えていても管理者へ届く。
    await expect(describeOutbox()).resolves.toEqual([
      stoppedRecruitmentNotice,
      {
        context: "organizationBilling.billingEmailChanged",
        purpose: "billing",
        to: "usage-limit-manager@example.com",
        status: "sent",
        cancelReason: undefined,
      },
    ]);
    expect(providers.emails.map((email) => email.to)).toEqual(["usage-limit-manager@example.com"]);

    // Act: 2号店を削除して上限内に戻し、希望の提出、シフトの保存、確定をもう一度行う。
    providers.emails.length = 0;
    vi.setSystemTime(Date.now() + 60_000);
    await expect(asManager.deleteShop(ids.secondShopId)).resolves.toEqual({ shopId: ids.secondShopId, changed: true });
    await runDueScheduledFunctions(t);
    await expect(staff.submitShiftRequests(submission)).resolves.toBeNull();
    await expect(asManager.saveShiftAssignments({ recruitmentId, assignments: [shiftOfStaff] })).resolves.toBeNull();
    await expect(asManager.confirmRecruitment(recruitmentId)).resolves.toEqual({
      status: "scheduled",
      notifiedStaffCount: 1,
    });
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);

    // Assert: 店舗を減らした直後から業務を再開でき、確定の通知がスタッフへ届く。止まっていた募集の通知は送り直されない。
    const boardAfterRecovery = await asManager.getShiftBoardData(recruitmentId);
    expect(boardAfterRecovery).toMatchObject({
      canWriteBusinessData: true,
      requestedSlots: [shiftOfStaff],
    });
    expect(boardAfterRecovery?.recruitment.status).toBe("confirmed");
    expect(
      boardAfterRecovery?.shiftAssignments.map(({ staffId, date, startTime, endTime }) => ({
        staffId,
        date,
        startTime,
        endTime,
      })),
    ).toEqual([shiftOfStaff]);
    await expect(describeOutbox()).resolves.toEqual([
      stoppedRecruitmentNotice,
      {
        context: "organizationBilling.billingEmailChanged",
        purpose: "billing",
        to: "usage-limit-manager@example.com",
        status: "sent",
        cancelReason: undefined,
      },
      {
        context: "notification.sendConfirmationEmail",
        purpose: "business",
        to: "usage-limit-staff@example.com",
        status: "sent",
        cancelReason: undefined,
      },
    ]);
    expect(providers.emails.map((email) => email.to)).toEqual(["usage-limit-staff@example.com"]);
  });
});
