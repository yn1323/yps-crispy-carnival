import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import { getManagerConfirmationReminderAt, getReminderScheduledAt } from "../_lib/dateFormat";
import { resetResendEmailQueueForTest } from "../_lib/resend";
import {
  advanceToAndRunScheduledFunctions,
  deliverPendingNotifications,
  runDueScheduledFunctions,
  stubNotificationProviders,
} from "../_test/notificationScenario.test-helper";
import {
  MANAGER_SUBJECT,
  SCENARIO_NOW,
  type ScenarioTest,
  scenarioDate,
  seedSession,
  seedStaff,
} from "../_test/scenarioBuilders";
import { createScenario } from "../_test/scenarioFixtures";
import { seedManagerShop } from "../_test/seed";
import { modules, schema } from "../_test/setup.test-helper";

/** 募集の通知を、種類、宛先、状態へ写す。 */
async function describeRecruitmentOutbox(t: ScenarioTest, recruitmentId: Id<"recruitments">) {
  const jobs = await t.run(async (ctx) =>
    (await ctx.db.query("notificationOutbox").collect()).filter((job) => job.recruitmentId === recruitmentId),
  );
  return jobs.map((job) => ({
    context: job.notificationContext,
    to: job.payload.kind === "email" ? job.payload.to : null,
    status: job.status,
  }));
}

function byContextAndRecipient(
  left: { context?: string; to: string | null },
  right: { context?: string; to: string | null },
) {
  return `${left.context}:${left.to}`.localeCompare(`${right.context}:${right.to}`);
}

describe("募集の編集と催促の予約シナリオ", () => {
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

  it("募集の期間と提出期限を変えると、変更が全員へ届き、催促は以前の時刻には出ず、新しい時刻に対象の人だけへ出る", async () => {
    stubNotificationProviders();
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);
    const staff = scenario.staff();

    // Arrange: 提出済みのAと未提出のBがいる募集。管理者は店舗に所属するが、シフトの対象にはしない。
    const ids = await t.run(async (ctx) => {
      const seeded = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "lifecycle-manager@example.com",
        shopName: "募集編集と催促の店舗",
      });
      await seedStaff(ctx, {
        shopId: seeded.shopId,
        userId: seeded.userId,
        name: "管理者",
        email: "lifecycle-manager@example.com",
        excludedFromShift: true,
      });
      const staffA = await seedStaff(ctx, {
        shopId: seeded.shopId,
        name: "スタッフA",
        email: "lifecycle-a@example.com",
      });
      const staffB = await seedStaff(ctx, {
        shopId: seeded.shopId,
        name: "スタッフB",
        email: "lifecycle-b@example.com",
      });
      return { shopId: seeded.shopId, staffA, staffB };
    });
    const previous = { periodStart: scenarioDate(10), periodEnd: scenarioDate(12), deadline: scenarioDate(4) };
    const next = { periodStart: scenarioDate(10), periodEnd: scenarioDate(14), deadline: scenarioDate(7) };
    const recruitmentId = await asManager.createRecruitment(previous);
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);
    await t.run(async (ctx) => {
      await seedSession(ctx, {
        sessionToken: "lifecycle-a-session",
        staffId: ids.staffA,
        shopId: ids.shopId,
        recruitmentId,
      });
    });
    await staff.submitShiftRequests({
      sessionToken: "lifecycle-a-session",
      recruitmentId,
      acceptedLegal: true,
      submission: { kind: "time", requests: [{ date: previous.periodStart, startTime: "10:00", endTime: "18:00" }] },
    });
    const recruitmentNotices = [
      { context: "notification.sendRecruitmentNotificationEmails", to: "lifecycle-a@example.com", status: "sent" },
      { context: "notification.sendRecruitmentNotificationEmails", to: "lifecycle-b@example.com", status: "sent" },
    ];
    await expect(describeRecruitmentOutbox(t, recruitmentId)).resolves.toEqual(recruitmentNotices);

    // Act: 募集の期間を2日延ばし、提出期限を3日後ろへ変える。
    vi.setSystemTime(Date.now() + 60_000);
    await expect(asManager.updateRecruitment({ recruitmentId, expectedEditVersion: 0, ...next })).resolves.toEqual({
      changed: true,
      requiresResubmission: true,
    });
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);

    // Assert: 募集の変更の通知が、提出済みのAにも未提出のBにも1件ずつ届く。
    const outboxAfterUpdate = (await describeRecruitmentOutbox(t, recruitmentId)).sort(byContextAndRecipient);
    const updateNotices = outboxAfterUpdate.filter(
      (job) => job.context !== "notification.sendRecruitmentNotificationEmails",
    );
    expect(updateNotices.map(({ to, status }) => ({ to, status }))).toEqual([
      { to: "lifecycle-a@example.com", status: "sent" },
      { to: "lifecycle-b@example.com", status: "sent" },
    ]);
    expect(new Set(updateNotices.map((job) => job.context)).size).toBe(1);
    expect(outboxAfterUpdate).toHaveLength(4);

    // Act: 変更前の催促の時刻（以前の提出期限の前日17時）と、変更前の確定の催促の時刻（以前の提出期限の翌日17時）を過ぎる。
    await advanceToAndRunScheduledFunctions(t, getReminderScheduledAt(previous.deadline));
    await advanceToAndRunScheduledFunctions(t, getManagerConfirmationReminderAt(previous.deadline));
    await deliverPendingNotifications(t);

    // Assert: 以前の時刻には、スタッフへの催促も管理者への催促も1件も出ない。
    await expect(describeRecruitmentOutbox(t, recruitmentId)).resolves.toHaveLength(4);

    // Act: 新しい催促の時刻（新しい提出期限の前日17時）になる。
    await advanceToAndRunScheduledFunctions(t, getReminderScheduledAt(next.deadline));
    await deliverPendingNotifications(t);

    // Assert: 未提出のBと、期間が延びて出し直しが必要になったAに、催促が1件ずつ届く。
    const outboxAfterReminder = (await describeRecruitmentOutbox(t, recruitmentId)).sort(byContextAndRecipient);
    expect(outboxAfterReminder.filter((job) => job.context === "notification.sendReminderEmails")).toEqual([
      { context: "notification.sendReminderEmails", to: "lifecycle-a@example.com", status: "sent" },
      { context: "notification.sendReminderEmails", to: "lifecycle-b@example.com", status: "sent" },
    ]);
    expect(outboxAfterReminder).toHaveLength(6);

    // Act: 確定しないまま、新しい提出期限の翌日17時になる。
    await advanceToAndRunScheduledFunctions(t, getManagerConfirmationReminderAt(next.deadline));
    await deliverPendingNotifications(t);

    // Assert: 店舗の管理者に、確定の催促が1件だけ届く。
    const outboxAfterManagerReminder = (await describeRecruitmentOutbox(t, recruitmentId)).sort(byContextAndRecipient);
    expect(
      outboxAfterManagerReminder.filter(
        (job) => !outboxAfterReminder.some((earlier) => earlier.context === job.context && earlier.to === job.to),
      ),
    ).toEqual([
      {
        context: "shiftConfirmationReminder.sendManagerConfirmationReminder",
        to: "lifecycle-manager@example.com",
        status: "sent",
      },
    ]);
    expect(outboxAfterManagerReminder).toHaveLength(7);
  });

  it("提出期限の翌日17時までに確定した募集には、管理者への確定の催促を出さない", async () => {
    stubNotificationProviders();
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);

    // Arrange: 管理者とスタッフ1名の店舗で募集を作り、勤務を入れておく。
    const ids = await t.run(async (ctx) => {
      const seeded = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "confirmed-in-time-manager@example.com",
        shopName: "期限内に確定する店舗",
      });
      await seedStaff(ctx, {
        shopId: seeded.shopId,
        userId: seeded.userId,
        name: "管理者",
        email: "confirmed-in-time-manager@example.com",
        excludedFromShift: true,
      });
      const staffId = await seedStaff(ctx, {
        shopId: seeded.shopId,
        name: "スタッフ",
        email: "confirmed-in-time-staff@example.com",
      });
      return { staffId };
    });
    const conditions = { periodStart: scenarioDate(10), periodEnd: scenarioDate(12), deadline: scenarioDate(4) };
    const recruitmentId = await asManager.createRecruitment(conditions);
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);
    await asManager.saveShiftAssignments({
      recruitmentId,
      assignments: [{ staffId: ids.staffId, date: conditions.periodStart, startTime: "10:00", endTime: "18:00" }],
    });

    // Act: 提出期限の翌日の朝に確定し、そのまま17時を過ぎる。
    await advanceToAndRunScheduledFunctions(t, getReminderScheduledAt(conditions.deadline));
    await deliverPendingNotifications(t);
    await advanceToAndRunScheduledFunctions(
      t,
      getManagerConfirmationReminderAt(conditions.deadline) - 8 * 60 * 60 * 1000,
    );
    await asManager.confirmRecruitment(recruitmentId);
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);
    await advanceToAndRunScheduledFunctions(t, getManagerConfirmationReminderAt(conditions.deadline));
    await deliverPendingNotifications(t);

    // Assert: 届くのは募集、提出の催促、確定の3件で、管理者への確定の催促は作られない。
    await expect(describeRecruitmentOutbox(t, recruitmentId)).resolves.toEqual([
      {
        context: "notification.sendRecruitmentNotificationEmails",
        to: "confirmed-in-time-staff@example.com",
        status: "sent",
      },
      { context: "notification.sendReminderEmails", to: "confirmed-in-time-staff@example.com", status: "sent" },
      { context: "notification.sendConfirmationEmail", to: "confirmed-in-time-staff@example.com", status: "sent" },
    ]);
  });
});
