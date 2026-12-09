import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetResendEmailQueueForTest } from "../_lib/resend";
import {
  deliverPendingNotifications,
  runDueScheduledFunctions,
  stubNotificationProviders,
} from "../_test/notificationScenario.test-helper";
import {
  MANAGER_SUBJECT,
  readScheduledFunctions,
  SCENARIO_NOW,
  scenarioDate,
  seedSession,
  seedStaff,
} from "../_test/scenarioBuilders";
import { createScenario } from "../_test/scenarioFixtures";
import { seedManagerShop, seedShop } from "../_test/seed";
import { modules, schema } from "../_test/setup.test-helper";

describe("確定シフト閲覧・再発行シナリオ", () => {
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
  });

  it("確定シフトの閲覧リンクを再発行すると、本人にだけ新しいリンクが届き、そのリンクで確定シフトを開ける", async () => {
    const providers = stubNotificationProviders();
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const staff = scenario.staff();

    // Arrange: 確定シフトを閲覧中のスタッフがいる。別のグループの店舗に同じメールアドレスのスタッフが、同じ店舗に削除済みのスタッフがいる。
    const ids = await t.run(async (ctx) => {
      const { shopId } = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "view-manager@example.com",
        shopName: "閲覧店舗",
      });
      const staffId = await seedStaff(ctx, { shopId, name: "閲覧スタッフ", email: "view-staff@example.com" });
      const otherShopId = await seedShop(ctx, "別のグループの店舗");
      const otherShopStaffId = await seedStaff(ctx, {
        shopId: otherShopId,
        name: "別店舗のスタッフ",
        email: "view-staff@example.com",
      });
      const deletedStaffId = await seedStaff(ctx, {
        shopId,
        name: "削除済みのスタッフ",
        email: "view-deleted@example.com",
        isDeleted: true,
      });
      const positionId = await ctx.db.insert("positions", {
        shopId,
        name: "シフト",
        color: "#3b82f6",
        sortOrder: 0,
        isDefault: true,
        isDeleted: false,
      });
      const confirmedRecruitment = {
        shopId,
        deadline: scenarioDate(3),
        shopClosedDates: [],
        status: "confirmed" as const,
        confirmedAt: Date.now(),
        submissionPattern: { kind: "time" as const, startTime: "09:00", endTime: "22:00" },
      };
      const recruitmentId = await ctx.db.insert("recruitments", {
        ...confirmedRecruitment,
        periodStart: scenarioDate(7),
        periodEnd: scenarioDate(9),
        isDeleted: false,
      });
      const deletedRecruitmentId = await ctx.db.insert("recruitments", {
        ...confirmedRecruitment,
        periodStart: scenarioDate(14),
        periodEnd: scenarioDate(16),
        isDeleted: true,
      });
      await ctx.db.insert("shiftAssignments", {
        recruitmentId,
        staffId,
        date: scenarioDate(7),
        startTime: "10:00",
        endTime: "18:00",
        positionId,
      });
      await seedSession(ctx, {
        sessionToken: "scenario-shift-view-session",
        staffId,
        shopId,
        recruitmentId,
        accessKind: "view",
      });
      return { shopId, staffId, otherShopStaffId, deletedStaffId, recruitmentId, deletedRecruitmentId, positionId };
    });
    const confirmedAssignments = [
      { staffId: ids.staffId, date: scenarioDate(7), startTime: "10:00", endTime: "18:00", positionId: ids.positionId },
    ];

    // Assert: 再発行の画面に出す募集の情報と、いま開いている確定シフトを取得できる。
    await expect(staff.getRecruitmentInfo(ids.recruitmentId)).resolves.toMatchObject({
      shopName: "閲覧店舗",
      periodStart: scenarioDate(7),
      periodEnd: scenarioDate(9),
    });
    const currentView = await staff.getShiftViewData({
      sessionToken: "scenario-shift-view-session",
      recruitmentId: ids.recruitmentId,
    });
    expect(currentView?.assignments).toEqual(confirmedAssignments);

    // Act: 再発行を、本人のメールアドレス、削除済みのスタッフのメールアドレス、削除済みの募集で依頼し、予約された通知を配送する。
    await staff.requestReissue({ email: "view-staff@example.com", recruitmentId: ids.recruitmentId });
    await staff.requestReissue({ email: "view-deleted@example.com", recruitmentId: ids.recruitmentId });
    await staff.requestReissue({ email: "view-staff@example.com", recruitmentId: ids.deletedRecruitmentId });
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);

    // Assert: 通知は本人への1件だけで、別店舗のスタッフ、削除済みのスタッフ、削除済みの募集の分は作られない。
    const outbox = await t.run(async (ctx) => await ctx.db.query("notificationOutbox").collect());
    expect(
      outbox.map((job) => ({
        staffId: job.staffId,
        shopId: job.shopId,
        dedupeKey: job.dedupeKey,
        context: job.notificationContext,
        to: job.payload.kind === "email" ? job.payload.to : null,
        status: job.status,
      })),
    ).toEqual([
      {
        staffId: ids.staffId,
        shopId: ids.shopId,
        dedupeKey: `email:reissue:${ids.recruitmentId}:${ids.staffId}`,
        context: "notification.sendReissueEmail",
        to: "view-staff@example.com",
        status: "sent",
      },
    ]);
    const viewLinks = await t.run(async (ctx) => await ctx.db.query("magicLinks").collect());
    expect(
      viewLinks.map(({ staffId, shopId, recruitmentId, accessKind }) => ({
        staffId,
        shopId,
        recruitmentId,
        accessKind,
      })),
    ).toEqual([{ staffId: ids.staffId, shopId: ids.shopId, recruitmentId: ids.recruitmentId, accessKind: "view" }]);

    // Act: 届いたメールのリンクを開く。
    expect(providers.emails.map((email) => email.to)).toEqual(["view-staff@example.com"]);
    const tokens = [...(providers.emails[0]?.html ?? "").matchAll(/shifts\/view\?token=([A-Za-z0-9_-]+)/g)].map(
      (match) => match[1],
    );
    expect([...new Set(tokens)]).toEqual([viewLinks[0]?.token]);
    const verified = await staff.verifyMagicLink(tokens[0] ?? "", "view");
    expect(verified).toMatchObject({ status: "ok", recruitmentId: ids.recruitmentId });
    if (verified.status !== "ok") throw new Error("reissued view link was not accepted");

    // Assert: 新しいリンクで、同じ確定シフトを開ける。
    const reissuedView = await staff.getShiftViewData({
      sessionToken: verified.sessionToken,
      recruitmentId: ids.recruitmentId,
    });
    expect(reissuedView?.shopName).toBe("閲覧店舗");
    expect(reissuedView?.assignments).toEqual(confirmedAssignments);
  });

  it("募集中のシフトでは閲覧データも再発行通知も出さない", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const staff = scenario.staff();

    // Arrange: まだ確定していない募集中シフトとセッションを用意する。
    const ids = await t.run(async (ctx) => {
      const { shopId } = await seedManagerShop(ctx, {
        subject: MANAGER_SUBJECT,
        email: "open-view-manager@example.com",
        shopName: "募集中店舗",
      });
      const staffId = await seedStaff(ctx, {
        shopId,
        name: "募集中スタッフ",
        email: "open-view-staff@example.com",
      });
      const recruitmentId = await ctx.db.insert("recruitments", {
        shopId,
        periodStart: scenarioDate(7),
        periodEnd: scenarioDate(9),
        deadline: scenarioDate(3),
        shopClosedDates: [],
        status: "open",
        isDeleted: false,
        submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
      });
      await seedSession(ctx, {
        sessionToken: "scenario-open-view-session",
        staffId,
        shopId,
        recruitmentId,
        accessKind: "view",
      });
      return { recruitmentId };
    });

    // Act / Assert: 募集中シフトは閲覧データを返さない。
    await expect(
      staff.getShiftViewData({
        sessionToken: "scenario-open-view-session",
        recruitmentId: ids.recruitmentId,
      }),
    ).resolves.toBeNull();

    // Act: 募集中シフトに再発行依頼を出す。
    await staff.requestReissue({
      email: "open-view-staff@example.com",
      recruitmentId: ids.recruitmentId,
    });

    // Assert: 再発行の通知は予約されず、通知もリンクも作られない。
    const scheduled = await readScheduledFunctions(t);
    expect(scheduled.filter((job) => job.name === "notification/actions:sendReissueEmail")).toEqual([]);
    await runDueScheduledFunctions(t);
    await expect(
      t.run(async (ctx) => ({
        outbox: await ctx.db.query("notificationOutbox").collect(),
        links: await ctx.db.query("magicLinks").collect(),
      })),
    ).resolves.toEqual({ outbox: [], links: [] });
  });
});
