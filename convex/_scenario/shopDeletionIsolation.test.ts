import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import { resetResendEmailQueueForTest } from "../_lib/resend";
import {
  deliverPendingNotifications,
  runDueScheduledFunctions,
  stubNotificationProviders,
} from "../_test/notificationScenario.test-helper";
import { SCENARIO_NOW, type ScenarioTest, scenarioDate, seedStaff } from "../_test/scenarioBuilders";
import { createScenario } from "../_test/scenarioFixtures";
import { seedCanonicalStaffLineRecipient, seedManagerShop } from "../_test/seed";
import { modules, schema } from "../_test/setup.test-helper";

const MANAGER = "shop_deletion_isolation_manager";

/** 店舗の削除の後片付けを、すぐに実行される予約だけを進めて最後まで終える。未来の催促は進めない。 */
async function finishShopCleanup(t: ScenarioTest, shopId: Id<"shops">) {
  for (let step = 0; step < 100; step += 1) {
    await runDueScheduledFunctions(t);
    const jobs = await t.run(async (ctx) =>
      (await ctx.db.query("deletionCleanupJobs").collect()).filter((job) => job.shopId === shopId),
    );
    if (jobs.length > 0 && jobs.every((job) => job.status === "completed")) return jobs;
  }
  throw new Error("shop deletion cleanup did not complete");
}

describe("複数店舗のグループで1店舗だけを削除するシナリオ", () => {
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

  it("2号店を削除すると2号店の募集と通知だけが止まり、1号店のシフト、並び順、兼務スタッフのLINE連携はそのまま使える", async () => {
    const providers = stubNotificationProviders();
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager(MANAGER);
    const staff = scenario.staff();

    // Arrange: Aは両方の店舗に所属してLINEで受け取り、Bは1号店だけに所属する。並び順は A、B の順に決めてある。
    const ids = await t.run(async (ctx) => {
      const seeded = await seedManagerShop(ctx, {
        subject: MANAGER,
        email: "shop-deletion-manager@example.com",
        shopName: "残る1号店",
      });
      const secondShopId = await ctx.db.insert("shops", {
        organizationId: seeded.organizationId,
        name: "削除する2号店",
        submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
        regularClosedDays: [],
        isDeleted: false,
      });
      const staffB = await seedStaff(ctx, {
        shopId: seeded.shopId,
        name: "スタッフB",
        email: "shop-deletion-b@example.com",
      });
      const staffA = await seedStaff(ctx, {
        shopId: seeded.shopId,
        name: "スタッフA",
        email: "shop-deletion-a@example.com",
      });
      await seedCanonicalStaffLineRecipient(ctx, { staffId: staffA, lineUserId: "U_shop_deletion_a", following: true });
      const personA = (await ctx.db.get(staffA))?.organizationPersonId;
      const personB = (await ctx.db.get(staffB))?.organizationPersonId;
      if (!personA || !personB) throw new Error("staff person is missing");
      const secondShopStaffA = await ctx.db.insert("staffs", {
        shopId: secondShopId,
        organizationId: seeded.organizationId,
        organizationPersonId: personA,
        name: "スタッフA",
        email: "shop-deletion-a@example.com",
        emailNormalized: "shop-deletion-a@example.com",
        excludedFromShift: false,
        isDeleted: false,
      });
      return { ...seeded, secondShopId, staffA, staffB, secondShopStaffA, personA, personB };
    });
    asManager.selectShop(ids.shopId);
    const editor = await asManager.getStaffOrderEditor();
    await asManager.saveStaffOrder({
      orderedPersonIds: [ids.personA, ids.personB, ids.personId],
      expectedOrderFingerprint: editor.orderFingerprint,
    });
    const day1 = scenarioDate(7);
    const conditions = { periodStart: day1, periodEnd: scenarioDate(9), deadline: scenarioDate(3) };
    const firstRecruitmentId = await asManager.createRecruitment(conditions);
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);
    const firstShopShifts = [
      { staffId: ids.staffA, date: day1, startTime: "10:00", endTime: "18:00" },
      { staffId: ids.staffB, date: day1, startTime: "12:00", endTime: "20:00" },
    ];
    await asManager.saveShiftAssignments({ recruitmentId: firstRecruitmentId, assignments: firstShopShifts });
    asManager.selectShop(ids.secondShopId);
    vi.setSystemTime(Date.now() + 60_000);
    const secondRecruitmentId = await asManager.createRecruitment(conditions);
    await runDueScheduledFunctions(t);
    const secondShopLink = await t.run(async (ctx) =>
      (await ctx.db.query("magicLinks").collect()).find((link) => link.recruitmentId === secondRecruitmentId),
    );
    if (!secondShopLink) throw new Error("second shop submit link is missing");
    const secondShopSession = await staff.verifyMagicLink(secondShopLink.token);
    if (secondShopSession.status !== "ok") throw new Error("second shop submit link was not accepted");
    providers.lineMessages.length = 0;
    providers.emails.length = 0;

    // Act: 2号店だけを削除し、後片付けを最後まで進める。送信待ちの通知の配送も走らせる。
    vi.setSystemTime(Date.now() + 60_000);
    await expect(asManager.deleteShop(ids.secondShopId)).resolves.toEqual({ shopId: ids.secondShopId, changed: true });
    await finishShopCleanup(t, ids.secondShopId);
    await deliverPendingNotifications(t);

    // Assert: 2号店の送信待ちの通知は送られずに止まり、2号店の提出リンクは使えなくなり、2号店の所属だけが外れる。
    const outbox = await t.run(async (ctx) => await ctx.db.query("notificationOutbox").collect());
    expect(
      outbox
        .filter((job) => job.shopId === ids.secondShopId)
        .map((job) => ({ staffId: job.staffId, status: job.status, cancelReason: job.cancelReason })),
    ).toEqual([{ staffId: ids.secondShopStaffA, status: "cancelled", cancelReason: "shop_deleted" }]);
    expect(providers.lineMessages).toEqual([]);
    expect(providers.emails).toEqual([]);
    await expect(
      staff.getSubmissionPageData({ sessionToken: secondShopSession.sessionToken, recruitmentId: secondRecruitmentId }),
    ).resolves.toEqual({ status: "unavailable", reason: "invalid_link" });
    await expect(staff.verifyMagicLink(secondShopLink.token)).resolves.toMatchObject({ status: "expired" });
    const staffRows = await t.run(async (ctx) => await ctx.db.query("staffs").collect());
    expect(
      staffRows
        .map(({ _id, shopId, isDeleted }) => ({ _id, shopId, isDeleted }))
        .sort((left, right) => left._id.localeCompare(right._id)),
    ).toEqual(
      [
        { _id: ids.staffA, shopId: ids.shopId, isDeleted: false },
        { _id: ids.staffB, shopId: ids.shopId, isDeleted: false },
        { _id: ids.secondShopStaffA, shopId: ids.secondShopId, isDeleted: true },
      ].sort((left, right) => left._id.localeCompare(right._id)),
    );
    expect((await asManager.getMyShops()).map((shop) => shop.shopId)).toEqual([ids.shopId]);

    // Assert: 1号店の募集、下書きの勤務、スタッフの並び順、AのLINE連携は、削除の前と変わらない。
    asManager.selectShop(ids.shopId);
    expect(
      (await asManager.getDashboardRecruitments()).page.map(({ _id, status, totalStaffCount }) => ({
        _id,
        status,
        totalStaffCount,
      })),
    ).toEqual([{ _id: firstRecruitmentId, status: "open", totalStaffCount: 2 }]);
    const firstShopBoard = await asManager.getShiftBoardData(firstRecruitmentId);
    expect(firstShopBoard?.exportStaffOrder).toEqual([ids.staffA, ids.staffB]);
    const byStaff = (left: { staffId: Id<"staffs"> }, right: { staffId: Id<"staffs"> }) =>
      left.staffId.localeCompare(right.staffId);
    expect(
      firstShopBoard?.shiftAssignments
        .map(({ staffId, date, startTime, endTime }) => ({ staffId, date, startTime, endTime }))
        .sort(byStaff),
    ).toEqual([...firstShopShifts].sort(byStaff));
    expect(
      (await asManager.getDashboardStaffsInSavedOrder()).page.map(({ _id, isLineLinked, isLineFollowing }) => ({
        _id,
        isLineLinked,
        isLineFollowing,
      })),
    ).toEqual([
      { _id: ids.staffA, isLineLinked: true, isLineFollowing: true },
      { _id: ids.staffB, isLineLinked: false, isLineFollowing: false },
    ]);

    // Act: 1号店のシフトを確定し、確定の通知を配送する。
    vi.setSystemTime(Date.now() + 60_000);
    await asManager.confirmRecruitment(firstRecruitmentId);
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);

    // Assert: 1号店の確定の通知は、AにはこれまでどおりLINEで、Bにはメールで届く。
    expect(providers.lineMessages.map((message) => message.to)).toEqual(["U_shop_deletion_a"]);
    expect(providers.emails.map((email) => email.to)).toEqual(["shop-deletion-b@example.com"]);
  });
});
