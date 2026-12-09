import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getShopActivationReminderAt } from "../_lib/dateFormat";
import { resetResendEmailQueueForTest } from "../_lib/resend";
import {
  advanceToAndRunScheduledFunctions,
  deliverPendingNotifications,
  runDueScheduledFunctions,
  stubNotificationProviders,
} from "../_test/notificationScenario.test-helper";
import {
  hasScheduledJob,
  readScheduledFunctions,
  SCENARIO_NOW,
  scenarioDate,
  seedSession,
} from "../_test/scenarioBuilders";
import { createScenario } from "../_test/scenarioFixtures";
import { modules, schema } from "../_test/setup.test-helper";
import { calculateTrialEndsAt } from "../organizationBilling/policy";

const SETUP_MANAGER_SUBJECT = "scenario_setup_manager";

describe("管理者セットアップシナリオ", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(SCENARIO_NOW);
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_manager_setup");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_manager_setup");
    vi.stubEnv("STRIPE_STANDARD_PRICE_ID", "price_manager_setup_standard");
    vi.stubEnv("STRIPE_PRO_PRICE_ID", "price_manager_setup_pro");
    vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID", "bpc_manager_setup");
    vi.stubEnv("CONVEX_CLOUD_URL", "");
    vi.stubEnv("DEBUG_MODE", "");
    vi.stubEnv("DEBUG_TRIAL_DURATION_DAYS", "");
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

  it("初回セットアップで店舗・管理者・manager staff・同意・「シフト」と「勤務」の初期positionが揃い、ダッシュボードに反映される", async () => {
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const asManager = scenario.manager({
      subject: SETUP_MANAGER_SUBJECT,
      name: "山田 太郎",
      email: "manager@example.com",
    });

    // Arrange / Act: 初回ユーザーがセットアップ画面から店舗とmanager情報を登録する。
    const shopId = await asManager.setupShopAndManager({
      shopName: "初回セットアップ店舗",
      submissionPattern: { kind: "dateOnly" },
      managerName: "山田 太郎",
      managerEmail: "manager@example.com",
      acceptedLegal: true,
    });

    // Assert: セットアップ後にダッシュボードへ必要な状態が揃う。
    const [currentUser, shop, staffPage, consentStatus] = await Promise.all([
      asManager.getCurrentUser(),
      asManager.getDashboardShop(),
      asManager.getDashboardStaffs(),
      asManager.getManagerConsentStatus(),
    ]);
    expect(currentUser).toMatchObject({ isNewUser: false, name: "山田 太郎", email: "manager@example.com" });
    expect(shop).toEqual({
      businessWriteBlockReason: null,
      canWriteBusinessData: true,
      name: "初回セットアップ店舗",
      regularClosedDays: [],
      submissionPattern: { kind: "dateOnly" },
      // 初回Setupは管理者1名の2か月Trialなので、終了後もFree上限内として案内を返す。
      trialEnding: { trialEndsAt: calculateTrialEndsAt(Date.now()), freeLimitStatus: { kind: "withinLimits" } },
    });
    expect(staffPage.page).toMatchObject([{ name: "山田 太郎", email: "manager@example.com", isManager: true }]);
    expect(consentStatus.required).toBe(false);

    const state = await t.run(async (ctx) => {
      const positions = await ctx.db
        .query("positions")
        .withIndex("by_shopId_isDeleted", (q) => q.eq("shopId", shopId).eq("isDeleted", false))
        .collect();
      const managerStaff = await ctx.db
        .query("staffs")
        .withIndex("by_shopId_isDeleted", (q) => q.eq("shopId", shopId).eq("isDeleted", false))
        .first();
      const legalEvents = await ctx.db
        .query("legalConsentEvents")
        .withIndex("by_shopId", (q) => q.eq("shopId", shopId))
        .collect();
      return { positions, managerStaff, legalEvents };
    });
    expect(
      state.positions
        .map(({ name, sortOrder, isDefault, isDeleted }) => ({ name, sortOrder, isDefault, isDeleted }))
        .sort((left, right) => left.sortOrder - right.sortOrder),
    ).toEqual([
      { name: "シフト", sortOrder: 0, isDefault: true, isDeleted: false },
      { name: "勤務", sortOrder: 1, isDefault: false, isDeleted: false },
    ]);
    expect(state.legalEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ subjectType: "user", method: "manager_setup" }),
        expect.objectContaining({ subjectType: "staff", method: "manager_setup" }),
      ]),
    );
    if (!state.managerStaff) throw new Error("manager staff was not created");
    const managerStaff = state.managerStaff;

    // Assert: manager staff は初回セットアップで staff 向け同意も済んでいるため、提出時の再確認を出さない。
    const recruitmentId = await asManager.createRecruitment({
      periodStart: scenarioDate(7),
      periodEnd: scenarioDate(9),
      deadline: scenarioDate(3),
    });
    await t.run(async (ctx) => {
      await seedSession(ctx, {
        sessionToken: "manager-staff-submit-session",
        staffId: managerStaff._id,
        shopId,
        recruitmentId,
      });
    });
    const staff = scenario.staff();
    const submissionPageResult = await staff.getSubmissionPageData({
      sessionToken: "manager-staff-submit-session",
      recruitmentId,
    });
    expect(submissionPageResult.status).toBe("ok");
    if (submissionPageResult.status !== "ok") throw new Error("提出画面を取得できませんでした");
    expect(submissionPageResult.data.legalConsentRequired).toBe(false);

    const scheduled = await readScheduledFunctions(t);
    expect(hasScheduledJob(scheduled, "line/actions:sendInviteEmail", { staffId: managerStaff._id })).toBe(true);

    // Act: 管理者自身の名前とシフト連絡先を、canonical person経由で更新する。
    await asManager.editStaff({
      staffId: managerStaff._id,
      name: "山田 太郎 更新",
      email: "manager-updated@example.com",
    });

    // Assert: person/staffの連絡先だけが変わり、usersのbootstrapメールは変わらない。
    const updatedUser = await asManager.getCurrentUser();
    const updatedStaffPage = await asManager.getDashboardStaffs();
    expect(updatedUser).toMatchObject({
      isNewUser: false,
      name: "山田 太郎 更新",
      email: "manager@example.com",
    });
    expect(updatedStaffPage.page[0]).toMatchObject({
      name: "山田 太郎 更新",
      email: "manager-updated@example.com",
      isManager: true,
    });
  });

  it("店舗の登録から7日後の17時に、スタッフを追加していない店舗の管理者にだけ、募集を始めるためのお知らせが出る", async () => {
    const providers = stubNotificationProviders();
    const t = convexTest(schema, modules);
    const scenario = createScenario(t);
    const soloManager = scenario.manager({
      subject: "scenario_setup_solo_manager",
      name: "一人の管理者",
      email: "solo-manager@example.com",
    });
    const staffedManager = scenario.manager({
      subject: "scenario_setup_staffed_manager",
      name: "追加した管理者",
      email: "staffed-manager@example.com",
    });

    // Arrange: 2つの店舗が同じ日に初回セットアップを終える。片方だけ、そのあとでスタッフを1名追加する。
    const soloShopId = await soloManager.setupShopAndManager({
      shopName: "管理者だけの店舗",
      managerName: "一人の管理者",
      managerEmail: "solo-manager@example.com",
      acceptedLegal: true,
    });
    const staffedShopId = await staffedManager.setupShopAndManager({
      shopName: "スタッフを追加した店舗",
      managerName: "追加した管理者",
      managerEmail: "staffed-manager@example.com",
      acceptedLegal: true,
    });
    await staffedManager.addStaffs([{ name: "追加したスタッフ", email: "staffed-staff@example.com" }]);
    await runDueScheduledFunctions(t);
    await deliverPendingNotifications(t);
    const reminderJobs = async () =>
      (await t.run(async (ctx) => await ctx.db.query("notificationOutbox").collect()))
        .filter((job) => job.notificationContext === "shopActivationReminder.sendReminder")
        .map((job) => ({
          shopId: job.shopId,
          to: job.payload.kind === "email" ? job.payload.to : null,
          status: job.status,
          linksToShop:
            job.payload.kind === "email"
              ? [soloShopId, staffedShopId].filter(
                  (shopId) => job.payload.kind === "email" && job.payload.html.includes(`shop=${shopId}`),
                )
              : [],
        }));
    await expect(reminderJobs()).resolves.toEqual([]);

    // Act: 登録から7日後の17時になり、お知らせの配送で送信サービスが受け付けなかったことにする。
    providers.rejectedEmailRecipients.add("solo-manager@example.com");
    await advanceToAndRunScheduledFunctions(t, getShopActivationReminderAt(SCENARIO_NOW));
    await deliverPendingNotifications(t);

    // Assert: お知らせは管理者だけの店舗に1件だけ作られ、その店舗のダッシュボードを開くリンクが入る。スタッフを追加した店舗には作られない。
    await expect(reminderJobs()).resolves.toEqual([
      { shopId: soloShopId, to: "solo-manager@example.com", status: "failed", linksToShop: [soloShopId] },
    ]);

    // Assert: このお知らせは送れなくても、「送れなかった通知」には載せない。
    await expect(soloManager.listOpenNotificationFailures()).resolves.toMatchObject({ page: [] });
    await expect(
      t.run(async (ctx) =>
        (await ctx.db.query("notificationFailureInbox").collect()).filter(
          (failure) => failure.notificationContext === "shopActivationReminder.sendReminder",
        ),
      ),
    ).resolves.toEqual([]);
  });
});
