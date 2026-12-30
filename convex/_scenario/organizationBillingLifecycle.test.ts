import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { resetResendEmailQueueForTest } from "../_lib/resend";
import {
  deliverPendingNotifications,
  runDueScheduledFunctions,
  stubNotificationProviders,
} from "../_test/notificationScenario.test-helper";
import { getTestOrganizationId, seedOrganizationManagerShop, seedUser } from "../_test/seed";
import { modules, schema } from "../_test/setup.test-helper";

const stripeProviderMock = vi.hoisted(() => ({
  retrieveSubscription: vi.fn(),
  cancelSubscription: vi.fn(),
  retrieveInvoice: vi.fn(),
  listInvoices: vi.fn(),
  updateInvoice: vi.fn(),
}));

vi.mock("stripe", () => {
  class MockStripe {
    static errors = { StripeError: Error };
    static createFetchHttpClient = vi.fn();
    static createSubtleCryptoProvider = vi.fn();
    subscriptions = {
      retrieve: stripeProviderMock.retrieveSubscription,
      cancel: stripeProviderMock.cancelSubscription,
    };
    invoices = {
      retrieve: stripeProviderMock.retrieveInvoice,
      list: stripeProviderMock.listInvoices,
      update: stripeProviderMock.updateInvoice,
    };
  }
  return { default: MockStripe };
});

async function addManager(ctx: MutationCtx, organizationId: Id<"organizations">, subject: string) {
  const userId = await seedUser(ctx, subject);
  const now = Date.now();
  const personId = await ctx.db.insert("organizationPeople", {
    organizationId,
    userId,
    name: `管理者 ${subject}`,
    email: `${subject}@example.com`,
    emailNormalized: `${subject}@example.com`,
    status: "active",
    createdAt: now,
    updatedAt: now,
  });
  const memberId = await ctx.db.insert("organizationMembers", {
    organizationId,
    personId,
    userId,
    status: "active",
    createdAt: now,
    updatedAt: now,
  });
  return { userId, personId, memberId };
}

async function addStaffPerson(
  ctx: MutationCtx,
  organizationId: Id<"organizations">,
  shopId: Id<"shops">,
  subject: string,
) {
  const now = Date.now();
  const email = `${subject}@example.com`;
  const personId = await ctx.db.insert("organizationPeople", {
    organizationId,
    name: `スタッフ ${subject}`,
    email,
    emailNormalized: email,
    status: "active",
    createdAt: now,
    updatedAt: now,
  });
  await ctx.db.insert("staffs", {
    excludedFromShift: false,
    organizationId,
    organizationPersonId: personId,
    shopId,
    name: `スタッフ ${subject}`,
    email,
    emailNormalized: email,
    isDeleted: false,
  });
}

describe("事業者課金ライフサイクル", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetResendEmailQueueForTest();
  });
  afterEach(() => {
    resetResendEmailQueueForTest();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("継続プラン未選択のTrialはデータを保持し、未承認招待を失効させてactive.freeへ一度だけ移行する", async () => {
    const t = convexTest(schema, modules);
    const now = new Date("2026-09-01T00:00:00+09:00");
    vi.setSystemTime(now);
    const ids = await t.run(async (ctx) => {
      const seeded = await seedOrganizationManagerShop(ctx, { subject: "trial_free", plan: "pro" });
      const billingState = await ctx.db
        .query("organizationBillingStates")
        .withIndex("by_organizationId", (q) => q.eq("organizationId", seeded.organizationId))
        .unique();
      if (!billingState) throw new Error("billing state not found");
      await ctx.db.patch(billingState._id, {
        state: { kind: "trial", trialEndsAt: now.getTime() },
        version: 4,
        updatedAt: now.getTime() - 1,
      });
      const invitationId = await ctx.db.insert("organizationInvitations", {
        organizationId: seeded.organizationId,
        email: "trial-free-pending@example.com",
        emailNormalized: "trial-free-pending@example.com",
        invitedName: "招待中の管理者",
        tokenDigest: "trial-free-pending-invitation",
        status: "issued",
        inviterMemberId: seeded.memberId,
        reservedSeat: true,
        version: 1,
        expiresAt: now.getTime() + 7 * 24 * 60 * 60_000,
        createdAt: now.getTime() - 1,
        updatedAt: now.getTime() - 1,
      });
      return { ...seeded, billingStateId: billingState._id, invitationId };
    });

    await expect(
      t.mutation(internal.organizationBilling.mutations.processDeadline, {
        organizationId: ids.organizationId,
        expectedVersion: 4,
        expectedDeadlineAt: now.getTime(),
      }),
    ).resolves.toEqual({ changed: true, stateKind: "free" });
    await expect(
      t.mutation(internal.organizationBilling.mutations.processDeadline, {
        organizationId: ids.organizationId,
        expectedVersion: 4,
        expectedDeadlineAt: now.getTime(),
      }),
    ).resolves.toEqual({ changed: false, stateKind: "active" });

    const result = await t.run(async (ctx) => ({
      billingState: await ctx.db.get(ids.billingStateId),
      invitation: await ctx.db.get(ids.invitationId),
      audits: await ctx.db
        .query("organizationAuditEvents")
        .withIndex("by_organizationId_and_occurredAt", (q) => q.eq("organizationId", ids.organizationId))
        .collect(),
    }));
    expect(result.billingState?.state).toEqual({ kind: "active", plan: "free" });
    expect(result.billingState?.version).toBe(5);
    expect(result.billingState?.businessNotificationCutoffAt).toBeUndefined();
    expect(result.billingState?.businessNotificationCutoffVersion).toBeUndefined();
    expect(result.invitation).toMatchObject({
      status: "revoked",
      reservedSeat: false,
      revokedAt: now.getTime(),
      version: 2,
    });
    expect(result.audits.filter((event) => event.action === "organization.billing_state_changed")).toEqual([
      expect.objectContaining({ fromState: "trial", toState: "free" }),
    ]);
  });

  it("Pro継続を選択したTrialは初回請求確認中へ一度だけ移行する", async () => {
    const t = convexTest(schema, modules);
    const now = new Date("2026-09-01T00:00:00+09:00");
    vi.setSystemTime(now);
    const ids = await t.run(async (ctx) => {
      const seeded = await seedOrganizationManagerShop(ctx, { subject: "trial_selected_paid", plan: "pro" });
      const billingState = await ctx.db
        .query("organizationBillingStates")
        .withIndex("by_organizationId", (q) => q.eq("organizationId", seeded.organizationId))
        .unique();
      if (!billingState) throw new Error("billing state not found");
      await ctx.db.patch(billingState._id, {
        state: { kind: "trial", trialEndsAt: now.getTime(), selectedPaidPlan: "pro" },
        version: 4,
        updatedAt: now.getTime() - 1,
      });
      return { ...seeded, billingStateId: billingState._id };
    });
    const deadlineArgs = {
      organizationId: ids.organizationId,
      expectedVersion: 4,
      expectedDeadlineAt: now.getTime(),
    };

    await expect(t.mutation(internal.organizationBilling.mutations.processDeadline, deadlineArgs)).resolves.toEqual({
      changed: true,
      stateKind: "initialPaymentPending",
    });
    await expect(t.mutation(internal.organizationBilling.mutations.processDeadline, deadlineArgs)).resolves.toEqual({
      changed: false,
      stateKind: "initialPaymentPending",
    });

    const result = await t.run(async (ctx) => ({
      billingState: await ctx.db.get(ids.billingStateId),
      audits: await ctx.db
        .query("organizationAuditEvents")
        .withIndex("by_organizationId_and_occurredAt", (q) => q.eq("organizationId", ids.organizationId))
        .collect(),
    }));
    expect(result.billingState?.state).toEqual({
      kind: "initialPaymentPending",

      plan: "pro",
      startedAt: now.getTime(),
    });
    expect(result.billingState?.version).toBe(5);
    expect(result.billingState?.businessNotificationCutoffAt).toBeUndefined();
    expect(result.billingState?.businessNotificationCutoffVersion).toBeUndefined();
    expect(result.audits.filter((event) => event.action === "organization.billing_state_changed")).toEqual([
      expect.objectContaining({ fromState: "trial", toState: "initialPaymentPending" }),
    ]);
  });

  it("継続プラン未選択のTrialは複数管理者を残してactive.freeの上限超過として制限する", async () => {
    const t = convexTest(schema, modules);
    const now = new Date("2026-09-01T00:00:00+09:00");
    vi.setSystemTime(now);
    const ids = await t.run(async (ctx) => {
      const seeded = await seedOrganizationManagerShop(ctx, { subject: "trial_free_over_limits", plan: "pro" });
      await addManager(ctx, seeded.organizationId, "trial_free_over_limits_second");
      await addManager(ctx, seeded.organizationId, "trial_free_over_limits_third");
      const billingState = await ctx.db
        .query("organizationBillingStates")
        .withIndex("by_organizationId", (q) => q.eq("organizationId", seeded.organizationId))
        .unique();
      if (!billingState) throw new Error("billing state not found");
      await ctx.db.patch(billingState._id, {
        state: { kind: "trial", trialEndsAt: now.getTime() },
        freeManagerPersonId: undefined,
        version: 2,
        updatedAt: now.getTime() - 1,
      });
      return { ...seeded, billingStateId: billingState._id };
    });

    await t.mutation(internal.organizationBilling.mutations.processDeadline, {
      organizationId: ids.organizationId,
      expectedVersion: 2,
      expectedDeadlineAt: now.getTime(),
    });

    const [settings, result] = await Promise.all([
      t.withIdentity({ subject: "trial_free_over_limits" }).query(api.organization.queries.getSettings, {
        expectedOrganizationId: await getTestOrganizationId(t, ids.shopId),
        shopId: ids.shopId,
      }),
      t.run(async (ctx) => ({
        billingState: await ctx.db.get(ids.billingStateId),
        members: await ctx.db
          .query("organizationMembers")
          .withIndex("by_organizationId_and_status", (q) => q.eq("organizationId", ids.organizationId))
          .collect(),
        shop: await ctx.db.get(ids.shopId),
      })),
    ]);
    expect(result.billingState?.state).toEqual({ kind: "active", plan: "free" });
    expect(result.billingState).toMatchObject({
      version: 3,
      businessNotificationCutoffAt: now.getTime(),
      businessNotificationCutoffVersion: 3,
    });
    expect(result.members.filter((member) => member.status === "active")).toHaveLength(3);
    expect(result.shop).toMatchObject({ _id: ids.shopId, isDeleted: false });
    expect(settings?.billing).toMatchObject({
      state: "free",
      currentPlan: "free",
      peopleUsage: { current: 3, max: 5 },
      shopUsage: { current: 1, max: 1 },
      managerUsage: { current: 3, max: 2 },
      requiredReductions: { people: 0, shops: 0, managers: 1 },
    });
    expect(settings).toMatchObject({
      canUpdateOrganizationName: false,
      canAddShop: false,
      canInviteManager: false,
    });
  });

  it("新しい解約予約は利用数にかかわらずデータを残したactive.freeへ移す", async () => {
    const t = convexTest(schema, modules);
    const effectiveAt = Date.parse("2026-11-01T00:00:00+09:00");
    vi.setSystemTime(effectiveAt - 24 * 60 * 60 * 1000);
    const ids = await t.run(async (ctx) => {
      const seeded = await seedOrganizationManagerShop(ctx, { subject: "pro_to_free_over_limits", plan: "pro" });
      for (let index = 1; index <= 5; index += 1) {
        await addStaffPerson(ctx, seeded.organizationId, seeded.shopId, `pro_to_free_over_limits_staff_${index}`);
      }
      const secondShopId = await ctx.db.insert("shops", {
        organizationId: seeded.organizationId,
        name: "第二店舗",
        submissionPattern: { kind: "dateOnly" },
        regularClosedDays: [],
        isDeleted: false,
      });
      const billingState = await ctx.db
        .query("organizationBillingStates")
        .withIndex("by_organizationId", (q) => q.eq("organizationId", seeded.organizationId))
        .unique();
      if (!billingState) throw new Error("billing state not found");
      await ctx.db.patch(billingState._id, {
        freeShopId: undefined,
        updatedAt: Date.now(),
      });
      await ctx.db.insert("organizationStripeCustomers", {
        organizationId: seeded.organizationId,
        stripeCustomerId: "cus_pro_to_free_over_limits",
        livemode: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      await ctx.db.insert("organizationStripeSubscriptions", {
        organizationId: seeded.organizationId,
        stripeCustomerId: "cus_pro_to_free_over_limits",
        stripeSubscriptionId: "sub_pro_to_free_over_limits",
        stripeSubscriptionItemId: "si_pro_to_free_over_limits",
        stripePriceId: "price_pro_test",
        plan: "pro",
        livemode: false,
        status: "active",
        providerGeneration: 1,
        currentPeriodEndsAt: effectiveAt,
        cancelAtPeriodEnd: true,
        syncedAt: Date.now(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      return { ...seeded, secondShopId, billingStateId: billingState._id };
    });

    await expect(
      t.mutation(internal.organizationBilling.mutations.setStateFromVerifiedBilling, {
        organizationId: ids.organizationId,
        expectedVersion: 1,
        state: {
          kind: "scheduledChange",
          currentPlan: "pro",
          targetPlan: "free",
          effectiveAt,
          restrictAtPeriodEnd: true,
        },
        correlationId: "verified-pro-to-free-over-limits-scheduled",
      }),
    ).resolves.toEqual({ changed: true, stateKind: "scheduledChange" });

    vi.setSystemTime(effectiveAt);
    await expect(
      t.mutation(internal.organizationBilling.mutations.processDeadline, {
        organizationId: ids.organizationId,
        expectedVersion: 2,
        expectedDeadlineAt: effectiveAt,
      }),
    ).resolves.toEqual({ changed: false, stateKind: "scheduledChange" });

    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_billing_scenario");
    stripeProviderMock.retrieveSubscription.mockResolvedValue({
      id: "sub_pro_to_free_over_limits",
      customer: "cus_pro_to_free_over_limits",
      livemode: false,
      status: "canceled",
      metadata: {
        shiftori_organization_id: String(ids.organizationId),
        shiftori_provider_generation: "1",
        shiftori_price_id: "price_pro_test",
      },
      cancel_at_period_end: true,
      trial_end: null,
      latest_invoice: null,
      items: {
        data: [
          {
            id: "si_pro_to_free_over_limits",
            price: {
              id: "price_pro_test",
              active: true,
              livemode: false,
              recurring: { interval: "month", interval_count: 1 },
            },
            current_period_end: Math.floor(effectiveAt / 1_000),
          },
        ],
      },
    });
    const scheduledFreeJobs = await t.run(async (ctx) => {
      const jobs = await ctx.db.system.query("_scheduled_functions").collect();
      return jobs.filter(
        (job) =>
          job.name === "organizationStripe/actions:reconcileScheduledFreeDeadline" &&
          job.args[0]?.organizationId === ids.organizationId,
      );
    });
    expect(scheduledFreeJobs.map((job) => ({ name: job.name, args: job.args[0] }))).toEqual([
      {
        name: "organizationStripe/actions:reconcileScheduledFreeDeadline",
        args: {
          organizationId: ids.organizationId,
          expectedBillingVersion: 2,
          requestId: "scheduled-free-2",
        },
      },
    ]);
    vi.advanceTimersByTime(0);
    await t.finishInProgressScheduledFunctions();

    const [settings, result] = await Promise.all([
      t.withIdentity({ subject: "pro_to_free_over_limits" }).query(api.organization.queries.getSettings, {
        expectedOrganizationId: await getTestOrganizationId(t, ids.shopId),
        shopId: ids.shopId,
      }),
      t.run(async (ctx) => ({
        billingState: await ctx.db.get(ids.billingStateId),
        people: await ctx.db
          .query("organizationPeople")
          .withIndex("by_organizationId", (q) => q.eq("organizationId", ids.organizationId))
          .collect(),
        members: await ctx.db
          .query("organizationMembers")
          .withIndex("by_organizationId", (q) => q.eq("organizationId", ids.organizationId))
          .collect(),
        shops: await ctx.db
          .query("shops")
          .withIndex("by_organizationId", (q) => q.eq("organizationId", ids.organizationId))
          .collect(),
        operations: await ctx.db
          .query("organizationStripeOperations")
          .withIndex("by_organizationId_and_status", (q) => q.eq("organizationId", ids.organizationId))
          .collect(),
      })),
    ]);
    expect(result.billingState?.state).toEqual({ kind: "active", plan: "free" });
    expect(result.billingState).toMatchObject({
      version: 3,
      businessNotificationCutoffAt: effectiveAt,
      businessNotificationCutoffVersion: 3,
    });
    expect(result.billingState?.freeManagerPersonId).toBeUndefined();
    expect(result.billingState?.freeShopId).toBeUndefined();
    expect(result.people.filter((person) => person.status === "active")).toHaveLength(6);
    expect(result.members).toEqual([expect.objectContaining({ personId: ids.personId, status: "active" })]);
    expect(result.shops.filter((shop) => !shop.isDeleted).map((shop) => shop._id)).toEqual([
      ids.shopId,
      ids.secondShopId,
    ]);
    expect(
      result.operations.map(({ kind, recoveryPurpose, requestKey, status }) => ({
        kind,
        recoveryPurpose,
        requestKey,
        status,
      })),
    ).toEqual([
      {
        kind: "reconcileSubscription",
        recoveryPurpose: "scheduledFreeDeadline",
        requestKey: "scheduled-free-2",
        status: "succeeded",
      },
    ]);
    expect(settings?.billing).toMatchObject({
      state: "free",
      currentPlan: "free",
      peopleUsage: { current: 6, max: 5 },
      shopUsage: { current: 2, max: 1 },
      managerUsage: { current: 1, max: 2 },
      requiredReductions: { people: 1, shops: 1, managers: 0 },
    });
    expect(settings).toMatchObject({
      canUpdateOrganizationName: false,
      canAddShop: false,
      canInviteManager: false,
    });
  });

  it("支払い不要Proは50人5店舗まで利用でき、Stripeデータと課金通知を作らない", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const seeded = await seedOrganizationManagerShop(ctx, {
        subject: "complimentary_pro_limits",

        complimentary: true,
      });
      for (let index = 1; index < 50; index += 1) {
        await addStaffPerson(ctx, seeded.organizationId, seeded.shopId, `complimentary_pro_staff_${index}`);
      }
      const billingState = await ctx.db
        .query("organizationBillingStates")
        .withIndex("by_organizationId", (q) => q.eq("organizationId", seeded.organizationId))
        .unique();
      if (!billingState) throw new Error("billing state not found");
      return { ...seeded, billingStateId: billingState._id };
    });
    const actor = t.withIdentity({ subject: "complimentary_pro_limits" });

    for (let index = 2; index <= 5; index += 1) {
      await expect(
        actor.mutation(api.organization.mutations.addShopForOrganization, {
          organizationId: ids.organizationId,
          shopName: `第${index}店舗`,
          regularClosedDays: [],
          submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
          requestId: `complimentary-pro-shop-${index}`,
        }),
      ).resolves.toMatchObject({ changed: true });
    }
    const settings = await actor.query(api.organization.queries.getSettings, {
      expectedOrganizationId: await getTestOrganizationId(t, ids.shopId),
      shopId: ids.shopId,
    });

    expect(settings).toMatchObject({
      canAddShop: false,
      billing: {
        state: "pro",
        currentPlan: "pro",
        isComplimentary: true,
        peopleUsage: { current: 50, max: 50 },
        shopUsage: { current: 5, max: 5 },
        canManagePlan: false,
        canUpdatePaymentMethod: false,
        canUpdateBillingEmail: false,
        canScheduleFree: false,
      },
    });

    const result = await t.run(async (ctx) => ({
      billingState: await ctx.db.get(ids.billingStateId),
      stripeCustomers: await ctx.db.query("organizationStripeCustomers").collect(),
      stripeSubscriptions: await ctx.db.query("organizationStripeSubscriptions").collect(),
      stripeOperations: await ctx.db.query("organizationStripeOperations").collect(),
      stripeWebhookEvents: await ctx.db.query("stripeWebhookEvents").collect(),
      billingNotifications: (await ctx.db.query("notificationOutbox").collect()).filter(
        (job) => job.payload.kind === "email" && job.payload.context.startsWith("organizationBilling."),
      ),
    }));
    expect(result.billingState?.state).toEqual({ kind: "complimentary", plan: "pro" });
    expect(result.stripeCustomers).toEqual([]);
    expect(result.stripeSubscriptions).toEqual([]);
    expect(result.stripeOperations).toEqual([]);
    expect(result.stripeWebhookEvents).toEqual([]);
    expect(result.billingNotifications).toEqual([]);
  });

  it("既存active.freeはgrandfatheringされ、新しい解約Actionから変更されない", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_billing_scenario");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_billing_scenario");
    vi.stubEnv("STRIPE_STANDARD_PRICE_ID", "price_billing_scenario_standard");
    vi.stubEnv("STRIPE_PRO_PRICE_ID", "price_billing_scenario_pro");
    vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID", "bpc_billing_scenario");
    const t = convexTest(schema, modules);
    const ids = await t.run((ctx) =>
      seedOrganizationManagerShop(ctx, { subject: "grandfathered_active_free", plan: "free" }),
    );

    await expect(
      t
        .withIdentity({ subject: "grandfathered_active_free" })
        .action(api.organizationStripe.actions.scheduleServiceStopAtPeriodEndForOrganization, {
          organizationId: ids.organizationId,
          requestId: "grandfathered-free-service-stop",
        }),
    ).resolves.toEqual({ status: "unavailable", reason: "not_allowed" });

    const result = await t.run(async (ctx) => ({
      billing: await ctx.db
        .query("organizationBillingStates")
        .withIndex("by_organizationId", (q) => q.eq("organizationId", ids.organizationId))
        .unique(),
      operations: await ctx.db.query("organizationStripeOperations").collect(),
    }));
    expect(result.billing?.state).toEqual({ kind: "active", plan: "free" });
    expect(result.operations).toEqual([]);
  });

  it("支払いのお知らせ先を変えると、すぐに切り替わり、有効な管理者の全員にだけ変更のお知らせが1通ずつ届く", async () => {
    const providers = stubNotificationProviders();
    const t = convexTest(schema, modules);
    const now = new Date("2026-09-01T00:00:00+09:00");
    vi.setSystemTime(now);

    // Arrange: 有効な管理者が2名、管理者から外れた人が1名いるグループ。
    const ids = await t.run(async (ctx) => {
      const seeded = await seedOrganizationManagerShop(ctx, {
        subject: "billing_contact_owner",
        email: "billing-contact-owner@example.com",
        plan: "pro",
      });
      await addManager(ctx, seeded.organizationId, "billing_contact_second");
      const former = await addManager(ctx, seeded.organizationId, "billing_contact_former");
      await ctx.db.patch(former.memberId, { status: "removed", updatedAt: Date.now() });
      return seeded;
    });
    const owner = t.withIdentity({ subject: "billing_contact_owner" });
    const readBillingEmail = async () =>
      (
        await owner.query(api.organization.queries.getSettings, {
          expectedOrganizationId: ids.organizationId,
          shopId: ids.shopId,
        })
      )?.billing.billingEmail;
    await expect(readBillingEmail()).resolves.toBe("billing-contact-owner@example.com");

    // Act: 支払いのお知らせ先を変え、通信のやり直しで同じ操作がもう一度届く。予約されたお知らせを配送する。
    const change = {
      organizationId: ids.organizationId,
      email: "billing-contact-new@example.com",
      requestId: "00000000-0000-4000-8000-000000000018",
    };
    await expect(
      owner.mutation(api.organizationBilling.mutations.updateBillingEmailForOrganization, change),
    ).resolves.toEqual({ changed: true });
    await expect(
      owner.mutation(api.organizationBilling.mutations.updateBillingEmailForOrganization, change),
    ).resolves.toEqual({ changed: false });
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);

    // Assert: お知らせ先は押した時点で新しいアドレスになる。確認のリンクを踏む手順はない。
    await expect(readBillingEmail()).resolves.toBe("billing-contact-new@example.com");

    // Assert: 変更のお知らせは有効な管理者2名のシフト連絡先へ1通ずつで、管理者から外れた人と新しいお知らせ先には届かない。
    const outbox = await t.run(async (ctx) => await ctx.db.query("notificationOutbox").collect());
    expect(
      outbox
        .map((job) => ({
          context: job.notificationContext,
          purpose: job.purpose,
          to: job.payload.kind === "email" ? job.payload.to : null,
          status: job.status,
        }))
        .sort((left, right) => (String(left.to) < String(right.to) ? -1 : 1)),
    ).toEqual([
      {
        context: "organizationBilling.billingEmailChanged",
        purpose: "billing",
        to: "billing-contact-owner@example.com",
        status: "sent",
      },
      {
        context: "organizationBilling.billingEmailChanged",
        purpose: "billing",
        to: "billing_contact_second@example.com",
        status: "sent",
      },
    ]);
    expect(providers.emails.map((email) => email.to).sort()).toEqual([
      "billing-contact-owner@example.com",
      "billing_contact_second@example.com",
    ]);
  });
});
