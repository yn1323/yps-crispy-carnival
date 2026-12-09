import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
  deliverPendingNotifications,
  drainDueScheduledFunctions,
  stubNotificationProviders,
} from "../_test/notificationScenario.test-helper";
import { MANAGER_SUBJECT, SCENARIO_NOW, type ScenarioTest, scenarioDate, seedStaff } from "../_test/scenarioBuilders";
import { createScenario } from "../_test/scenarioFixtures";
import { seedManagerShop } from "../_test/seed";
import { modules, schema } from "../_test/setup.test-helper";

const STAFF_EMAIL = "line-staff@example.com";
const LINE_USER_ID = "U_line_scenario";
const RECRUITMENT_EMAIL = {
  context: "notification.sendRecruitmentNotificationEmails",
  channel: "email",
  to: STAFF_EMAIL,
  status: "sent",
};
const RECRUITMENT_LINE = { context: "line:openRecruitment", channel: "line", to: LINE_USER_ID, status: "sent" };
const CONSENT_LINE = { context: "legal.sendStaffConsentEmail", channel: "line", to: LINE_USER_ID, status: "sent" };

/** そのスタッフあてに作られた通知を、種類、手段、宛先、状態へ写して、作られた順に返す。 */
async function listStaffNotifications(t: ScenarioTest, staffId: Id<"staffs">) {
  const jobs = await t.run(async (ctx) => await ctx.db.query("notificationOutbox").collect());
  return jobs
    .filter((job) => job.staffId === staffId)
    .map((job) => ({
      context: job.notificationContext,
      channel: job.channel,
      to: job.payload.kind === "line" ? job.payload.toUserId : job.payload.kind === "email" ? job.payload.to : null,
      status: job.status,
    }));
}

describe("LINE通知連携シナリオ", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(SCENARIO_NOW);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("LINE連携からfollow/unfollow復帰まで、一覧表示と通知対象データに反映される", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER_SUBJECT);
    const line = scenario.line();
    const providers = stubNotificationProviders();

    // Arrange: 募集中シフトがある店舗にLINE未連携スタッフを用意する。
    const { staffId } = await t.run(async (ctx) => {
      const { shopId } = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "line-manager@example.com",
        shopName: "LINE店舗",
      });
      const staffId = await seedStaff(ctx, {
        shopId,
        name: "LINEスタッフ",
        email: STAFF_EMAIL,
      });
      return { staffId };
    });
    await asManager.createRecruitment({
      periodStart: scenarioDate(7),
      periodEnd: scenarioDate(13),
      deadline: scenarioDate(3),
    });
    await drainDueScheduledFunctions(t);
    await deliverPendingNotifications(t);
    expect(await listStaffNotifications(t, staffId)).toEqual([RECRUITMENT_EMAIL]);

    // Act: シフト担当者がLINE連携トークンを発行し、スタッフが連携を完了する。
    const link = await asManager.generateLineLinkToken(staffId);
    expect(link.token).toBeTypeOf("string");
    const validation = await line.validateLinkToken(link.token);
    expect(validation.status).toBe("ok");
    if (validation.status !== "ok") throw new Error("LINE token validation failed");

    await line.finalizeLinking({
      staffId,
      tokenDocId: validation.tokenDocId,
      lineUserId: LINE_USER_ID,
      lineFollowing: true,
    });
    await drainDueScheduledFunctions(t);
    await deliverPendingNotifications(t);

    // Assert: 一覧と通知対象データにLINE連携状態が反映され、本人のLINEへ募集の案内と同意の案内が1通ずつ届く。
    const staffPage = await asManager.getDashboardStaffs();
    expect(staffPage.page.find((staff) => staff._id === staffId)).toMatchObject({
      isLineLinked: true,
      isLineFollowing: true,
    });
    const openRecruitmentData = await t.query(
      internal.notification.queries.getOpenRecruitmentNotificationDataForStaff,
      {
        staffId,
      },
    );
    expect(openRecruitmentData?.staff).toMatchObject({
      staffId,
      lineUserId: LINE_USER_ID,
      lineFollowing: true,
    });

    // Act: LINE webhookでunfollowを受け取る。
    await line.dispatchWebhookEvents([
      {
        type: "unfollow",
        userId: LINE_USER_ID,
        webhookEventId: "line-scenario-unfollow",
        timestamp: Date.now(),
      },
    ]);
    await drainDueScheduledFunctions(t);
    await deliverPendingNotifications(t);

    // Assert: 一覧表示のfollow状態が落ち、新しい通知は作られず、LINEへも送られない。
    const staffPageAfterUnfollow = await asManager.getDashboardStaffs();
    expect(staffPageAfterUnfollow.page.find((staff) => staff._id === staffId)).toMatchObject({
      isLineLinked: true,
      isLineFollowing: false,
    });

    // Act: 同じLINEユーザーが再followする。
    await line.dispatchWebhookEvents([
      {
        type: "follow",
        userId: LINE_USER_ID,
        webhookEventId: "line-scenario-refollow",
        timestamp: Date.now() + 1,
      },
    ]);
    await drainDueScheduledFunctions(t);
    await deliverPendingNotifications(t);

    // Assert: follow状態が復帰し、本人のLINEへ募集の案内と同意の案内がもう1通ずつ届く。
    const staffPageAfterRefollow = await asManager.getDashboardStaffs();
    expect(staffPageAfterRefollow.page.find((staff) => staff._id === staffId)).toMatchObject({
      isLineLinked: true,
      isLineFollowing: true,
    });
    expect(await listStaffNotifications(t, staffId)).toEqual([
      RECRUITMENT_EMAIL,
      RECRUITMENT_LINE,
      CONSENT_LINE,
      CONSENT_LINE,
      RECRUITMENT_LINE,
    ]);
    expect(providers.lineMessages.map((message) => message.to)).toEqual([
      LINE_USER_ID,
      LINE_USER_ID,
      LINE_USER_ID,
      LINE_USER_ID,
    ]);
    // 募集の案内のメールは、連携の前に届いた1通だけで、連携のあとには増えない。
    expect(providers.emails.map((email) => email.to)).toEqual([STAFF_EMAIL]);
  });
});
