import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { addDays, jstDayRangeMs } from "../_lib/dateFormat";
import { seedStaff } from "../_test/scenarioBuilders";
import { seedOrganizationMembership, seedShop, seedUser } from "../_test/seed";
import { modules, schema } from "../_test/setup.test-helper";
import { ANALYTICS_DEFINITION_VERSION, emptyAnalyticsResultCounts } from "../analytics/model";
import { DAY_MS } from "../constants";
import type { ShopBillingFilter, ShopsResponse } from "./dto";
import { LIST_PAGE_LIMIT, SHOP_LIST_STAFF_SCAN_LIMIT } from "./queryHelpers";
import {
  getCycleRef,
  getFeatureRequestsRef,
  getOrganizationsRef,
  getOverviewRef,
  getShopRef,
  getShopsRef,
  getStaffRef,
  setFeatureRequestDeletedRef,
} from "./refs";
import { ANALYTICS_DASHBOARD_MAX_SCAN_ROWS } from "./schemas";

const AS_OF = jstDayRangeMs("2026-09-09").startMs + 12 * 60 * 60 * 1000;
const PAGE = { cursor: null, limit: 50, asOf: AS_OF };
const CURRENT = {
  from: null,
  to: null,
  metric: null,
  billing: null,
  attention: false,
  notified: false,
  minStaff: null,
};
function dayScope(date: string, to = date) {
  return {
    from: date,
    to,
    metric: "submitted" as const,
    billing: null,
    attention: false,
    notified: false,
    minStaff: null,
  };
}
async function seedRecruitment(
  ctx: MutationCtx,
  args: {
    shopId: Id<"shops">;
    periodStart?: string;
    periodEnd?: string;
    submissionPattern?: Doc<"recruitments">["submissionPattern"];
  },
) {
  return await ctx.db.insert("recruitments", {
    shopId: args.shopId,
    periodStart: args.periodStart ?? "2026-09-10",
    periodEnd: args.periodEnd ?? "2026-09-16",
    deadline: "2026-09-09",
    shopClosedDates: [],
    status: "open",
    isDeleted: false,
    submissionPattern: args.submissionPattern ?? { kind: "time", startTime: "09:00", endTime: "22:00" },
  });
}

async function daily(
  ctx: MutationCtx,
  date: string,
  options: { status?: "complete" | "failed"; partial?: boolean; submitted?: number; periodSubmitted?: number } = {},
) {
  const counts = emptyAnalyticsResultCounts();
  counts.day.submitted = options.submitted ?? 0;
  for (const key of ["days7", "days30", "days90"] as const) counts[key].submitted = options.periodSubmitted ?? 0;
  const day = jstDayRangeMs(date);
  return await ctx.db.insert("analyticsDailyResults", {
    date,
    status: options.status ?? "complete",
    definitionVersion: ANALYTICS_DEFINITION_VERSION,
    observationStartAt: day.startMs + (options.partial ? 1000 : 0),
    observationEndAt: day.endMs,
    isPartialDay: options.partial ?? false,
    inputStartDate: date,
    counts,
    stepVersion: 1,
    attemptCount: 1,
    retryAttempt: 0,
    retryable: false,
    startedAt: day.endMs,
    updatedAt: day.endMs + 1,
    ...(options.status === "failed" ? { errorCode: "page_failed" } : { completedAt: day.endMs + 1 }),
  });
}

describe("analyticsDashboardの日次結果", () => {
  it("集計前の現在店舗とスタッフは閲覧でき、未計測を0にしない", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const shopId = await seedShop(ctx, "既存店舗");
      const staffId = await seedStaff(ctx, { shopId, name: "問い合わせ担当", email: "support@example.com" });
      return { shopId, staffId };
    });
    const overview = await t.query(getOverviewRef, { rangeDays: 7, asOf: AS_OF });
    expect(overview.startedAt).toBeNull();
    expect(overview.series).toHaveLength(7);
    expect(overview.series.every((row) => row.status === "pending" && row.counts === null)).toBe(true);
    const shops = await t.query(getShopsRef, { ...PAGE, search: "", ...CURRENT });
    expect(shops.rows.map((row) => row.shopId)).toEqual([ids.shopId]);
    expect(shops.rows[0]).toMatchObject({ staffCount: 1, latestShift: null });
    const detail = await t.query(getShopRef, { ...PAGE, shopId: ids.shopId });
    expect(detail?.staff).toHaveLength(1);
    expect(detail?.staff[0].name).toBe("問い合わせ担当");
    expect(JSON.stringify(detail)).not.toContain("support@example.com");
    expect(detail?.staff[0]).not.toHaveProperty("email");
    const staff = await t.query(getStaffRef, { ...PAGE, ...ids });
    expect(staff?.staff.email).toBe("support@example.com");
    expect(Object.keys(staff?.staff ?? {}).sort()).toEqual(
      [
        "accountLinked",
        "email",
        "excludedFromShift",
        "isManager",
        "lineStatus",
        "name",
        "personId",
        "staffId",
        "userId",
      ].sort(),
    );
  });

  it("開始前・初日部分計測を区別し、期間数は日別値の和でなく保存された重複排除値を返す", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      await ctx.db.insert("analyticsState", {
        key: "usage",
        definitionVersion: ANALYTICS_DEFINITION_VERSION,
        startedAt: jstDayRangeMs("2026-09-06").startMs + 1000,
        nextRecoveryDate: "2026-09-09",
      });
      for (const date of ["2026-09-06", "2026-09-07", "2026-09-08"])
        await daily(ctx, date, { submitted: 1, periodSubmitted: 1, partial: date === "2026-09-06" });
    });
    const overview = await t.query(getOverviewRef, { rangeDays: 7, asOf: AS_OF });
    expect(overview.range).toEqual({ from: "2026-09-02", to: "2026-09-08", days: 7 });
    expect(overview.series.map((row) => row.status)).toEqual([
      "before_start",
      "before_start",
      "before_start",
      "before_start",
      "partial",
      "complete",
      "complete",
    ]);
    expect(overview.period).toMatchObject({ status: "partial", observedDays: 3, counts: { submitted: 1 } });
    expect(overview.yesterday.counts?.submitted).toBe(1);
    expect(Object.keys(overview).sort()).toEqual(
      [
        "asOf",
        "billing",
        "definitionVersion",
        "kind",
        "nextAggregationAt",
        "period",
        "range",
        "series",
        "startedAt",
        "yesterday",
      ].sort(),
    );
  });

  it("一日の失敗で成功済み日別値を隠さず、期間値だけ未確定にする", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      await ctx.db.insert("analyticsState", {
        key: "usage",
        definitionVersion: ANALYTICS_DEFINITION_VERSION,
        startedAt: jstDayRangeMs("2026-09-06").startMs,
        nextRecoveryDate: "2026-09-09",
      });
      await daily(ctx, "2026-09-06", { submitted: 2 });
      await daily(ctx, "2026-09-07", { status: "failed", submitted: 999 });
      await daily(ctx, "2026-09-08", { submitted: 0, periodSubmitted: 3 });
    });
    const overview = await t.query(getOverviewRef, { rangeDays: 7, asOf: AS_OF });
    expect(overview.series.find((row) => row.date === "2026-09-06")?.counts?.submitted).toBe(2);
    expect(overview.series.find((row) => row.date === "2026-09-07")).toMatchObject({ status: "failed", counts: null });
    expect(overview.yesterday).toMatchObject({
      status: "complete",
      counts: { registered: 0, submitted: 0, confirmed: 0 },
    });
    expect(overview.period).toMatchObject({ status: "unavailable", counts: null });
  });

  it("日別内訳は同日の対象flagだけを返し、削除店舗を匿名表示で残す", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const active = await seedShop(ctx, "現在店舗");
      const deleted = await seedShop(ctx, "消去前店舗名");
      const other = await seedShop(ctx, "対象外店舗");
      for (const shopId of [active, deleted]) {
        await seedStaff(ctx, { shopId, name: "所属スタッフ" });
        await seedRecruitment(ctx, { shopId });
      }
      await ctx.db.patch(deleted, { isDeleted: true });
      await daily(ctx, "2026-09-08", { submitted: 2 });
      for (const shopId of [active, deleted])
        await ctx.db.insert("analyticsShopDays", {
          shopId,
          date: "2026-09-08",
          registered: false,
          submitted: true,
          confirmed: false,
        });
      await ctx.db.insert("analyticsShopDays", {
        shopId: other,
        date: "2026-09-08",
        registered: true,
        submitted: false,
        confirmed: false,
      });
      return { active, deleted };
    });
    const response = await t.query(getShopsRef, { ...PAGE, search: "", ...dayScope("2026-09-08") });
    expect(new Set(response.rows.map((row) => row.shopId))).toEqual(new Set([ids.active, ids.deleted]));
    expect(response.rows.find((row) => row.shopId === ids.deleted)).toEqual({
      shopId: ids.deleted,
      name: "削除済み店舗",
      organizationId: null,
      organizationName: null,
      registeredAt: null,
      isDeleted: true,
      staffCount: null,
      managerCount: null,
      latestShift: null,
      lastActivityDate: null,
      lastNotifiedAt: null,
      billing: null,
      attention: [],
    });
    expect(response.rows.find((row) => row.shopId === ids.active)).toMatchObject({
      staffCount: 1,
      latestShift: { periodStart: "2026-09-10", periodEnd: "2026-09-16" },
    });
    expect(JSON.stringify(response)).not.toContain("消去前店舗名");
    const byOrganization = await t.query(getShopsRef, { ...PAGE, search: "現在店舗事業", ...dayScope("2026-09-08") });
    expect(byOrganization.rows.map((row) => row.shopId)).toEqual([ids.active]);
    const byDeletedName = await t.query(getShopsRef, { ...PAGE, search: "消去前", ...dayScope("2026-09-08") });
    expect(byDeletedName.rows).toEqual([]);
    const missing = await t.query(getShopsRef, { ...PAGE, search: "", ...dayScope("2026-09-07") });
    expect(missing).toMatchObject({ scopeStatus: "unavailable", rows: [] });
  });
});

describe("analyticsDashboardの問い合わせ境界", () => {
  it("店舗スタッフ数は管理者とシフト対象外を含み、削除状態とcanonical所属不整合を除く。管理者数はそのうちの管理者を数える", async () => {
    const t = convexTest(schema, modules);
    const shopId = await t.run(async (ctx) => {
      const shopId = await seedShop(ctx, "集計店舗");
      const otherShopId = await seedShop(ctx, "別店舗");
      const otherShop = await ctx.db.get(otherShopId);
      if (!otherShop) throw new Error("missing fixture shop");
      const managerId = await seedUser(ctx, "analytics_count_manager");
      await seedOrganizationMembership(ctx, { shopId, userId: managerId });
      await seedStaff(ctx, { shopId, userId: managerId, name: "管理者" });
      await seedStaff(ctx, { shopId, name: "通常スタッフ" });
      await seedStaff(ctx, { shopId, name: "シフト対象外", excludedFromShift: true });
      await seedStaff(ctx, { shopId, name: "削除スタッフ", isDeleted: true });
      const removedPersonStaff = await ctx.db.get(await seedStaff(ctx, { shopId, name: "削除人物" }));
      if (!removedPersonStaff) throw new Error("missing fixture staff");
      await ctx.db.patch(removedPersonStaff.organizationPersonId, { status: "removed" });
      const mismatchedStaffId = await seedStaff(ctx, { shopId, name: "staff組織不一致" });
      await ctx.db.patch(mismatchedStaffId, { organizationId: otherShop.organizationId });
      const mismatchedPersonStaff = await ctx.db.get(await seedStaff(ctx, { shopId, name: "person組織不一致" }));
      if (!mismatchedPersonStaff) throw new Error("missing fixture staff");
      await ctx.db.patch(mismatchedPersonStaff.organizationPersonId, { organizationId: otherShop.organizationId });
      const deletedUserId = await seedUser(ctx, "analytics_count_deleted_user");
      await seedStaff(ctx, { shopId, userId: deletedUserId, name: "削除アカウント" });
      await ctx.db.patch(deletedUserId, { isDeleted: true });
      await seedStaff(ctx, { shopId: otherShopId, name: "別店舗スタッフ" });
      return shopId;
    });
    const response = await t.query(getShopsRef, { ...PAGE, search: "集計店舗", ...CURRENT });
    expect(response.rows).toHaveLength(1);
    expect(response.rows[0]).toEqual({
      shopId,
      name: "集計店舗",
      organizationId: expect.any(String),
      organizationName: "集計店舗事業者",
      registeredAt: expect.any(Number),
      isDeleted: false,
      staffCount: 3,
      managerCount: 1,
      latestShift: null,
      lastActivityDate: null,
      lastNotifiedAt: null,
      billing: null,
      attention: [],
    });
  });

  it("直近シフトは作成順によらず開始日が最新の有効募集を返し、未来の未確定募集も含む", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      const shopId = await seedShop(ctx, "対象店舗");
      await seedRecruitment(ctx, { shopId, periodStart: "2026-10-01", periodEnd: "2026-10-15" });
      await seedRecruitment(ctx, { shopId, periodStart: "2026-09-01", periodEnd: "2026-09-15" });
      const deletedId = await seedRecruitment(ctx, {
        shopId,
        periodStart: "2026-11-01",
        periodEnd: "2026-11-15",
      });
      await ctx.db.patch(deletedId, { isDeleted: true });
      const otherShopId = await seedShop(ctx, "別店舗");
      await seedRecruitment(ctx, { shopId: otherShopId, periodStart: "2026-12-01", periodEnd: "2026-12-15" });
    });
    const response = await t.query(getShopsRef, { ...PAGE, search: "対象店舗", ...CURRENT });
    expect(response.rows).toHaveLength(1);
    expect(response.rows[0]).toMatchObject({
      staffCount: 0,
      latestShift: { periodStart: "2026-10-01", periodEnd: "2026-10-15" },
    });
  });

  it("直近シフトと募集一覧は、店舗の現在設定ではなく募集を作成した時点の提出方法と募集の作成時刻を返す", async () => {
    const t = convexTest(schema, modules);
    const { shopId, latestRecruitmentId } = await t.run(async (ctx) => {
      const shopId = await seedShop(ctx, "提出方法の店舗");
      await seedRecruitment(ctx, {
        shopId,
        periodStart: "2026-09-01",
        periodEnd: "2026-09-15",
        submissionPattern: {
          kind: "shiftType",
          options: [{ id: "early", name: "早番", startTime: "09:00", endTime: "15:00", sortOrder: 0 }],
        },
      });
      const latestRecruitmentId = await seedRecruitment(ctx, {
        shopId,
        periodStart: "2026-10-01",
        periodEnd: "2026-10-15",
        submissionPattern: { kind: "dateOnly" },
      });
      return { shopId, latestRecruitmentId };
    });

    const list = await t.query(getShopsRef, { ...PAGE, search: "提出方法の店舗", ...CURRENT });
    expect(list.rows[0]?.latestShift).toEqual({
      periodStart: "2026-10-01",
      periodEnd: "2026-10-15",
      submissionPattern: "dateOnly",
    });
    const detail = await t.query(getShopRef, { ...PAGE, shopId });
    expect(detail?.cycles.map(({ periodStart, submissionPattern }) => ({ periodStart, submissionPattern }))).toEqual([
      { periodStart: "2026-10-01", submissionPattern: "dateOnly" },
      { periodStart: "2026-09-01", submissionPattern: "shiftType" },
    ]);
    const latestRecruitment = await t.run(async (ctx) => await ctx.db.get(latestRecruitmentId));
    expect(detail?.cycles[0]?.createdAt).toBe(latestRecruitment?._creationTime);
  });

  it("スタッフ走査上限を超えた店舗は部分件数を返さず、上限以内なら正確な件数を返す。2名以上の絞り込みには含める", async () => {
    const t = convexTest(schema, modules);
    const overflowStaffId = await t.run(async (ctx) => {
      const shopId = await seedShop(ctx, "大人数店舗");
      for (let index = 0; index < SHOP_LIST_STAFF_SCAN_LIMIT; index += 1)
        await seedStaff(ctx, { shopId, name: `スタッフ${index}` });
      return await seedStaff(ctx, { shopId, name: "上限超過スタッフ" });
    });
    const args = { ...PAGE, search: "", ...CURRENT };
    expect((await t.query(getShopsRef, args)).rows[0].staffCount).toBeNull();
    expect((await t.query(getShopsRef, { ...args, minStaff: 2 })).rows).toHaveLength(1);
    await t.run(async (ctx) => await ctx.db.patch(overflowStaffId, { isDeleted: true }));
    expect((await t.query(getShopsRef, args)).rows[0].staffCount).toBe(SHOP_LIST_STAFF_SCAN_LIMIT);
  });

  it("店舗一覧の関連データ取得をページ単位に制限し、全店舗をcursorで辿れる", async () => {
    const t = convexTest(schema, modules);
    const shopIds = await t.run(async (ctx) => {
      const shopIds = [];
      for (let index = 0; index < 21; index += 1) {
        const shopId = await seedShop(ctx, `ページ店舗${index}`);
        await seedStaff(ctx, { shopId, name: "スタッフ" });
        await seedRecruitment(ctx, { shopId });
        shopIds.push(shopId);
      }
      return shopIds;
    });
    let cursor: string | null = null;
    const found: string[] = [];
    do {
      const page: ShopsResponse = await t.query(getShopsRef, {
        ...PAGE,
        limit: 100,
        cursor,
        search: "",
        ...CURRENT,
      });
      expect(page.pageInfo.pageSize).toBe(20);
      expect(page.rows.length).toBeLessThanOrEqual(20);
      for (const row of page.rows)
        expect(row).toMatchObject({
          staffCount: 1,
          latestShift: { periodStart: "2026-09-10", periodEnd: "2026-09-16" },
        });
      found.push(...page.rows.map((row) => row.shopId));
      cursor = page.pageInfo.continueCursor;
    } while (cursor !== null && found.length <= shopIds.length);
    expect(found).toHaveLength(shopIds.length);
    expect(new Set(found)).toEqual(new Set(shopIds));
    expect(cursor).toBeNull();
  });

  it("表示中のページに限らず、全店舗から名称で検索する", async () => {
    const t = convexTest(schema, modules);
    const target = await t.run(async (ctx) => {
      const target = await seedShop(ctx, "探している店舗");
      for (let index = 0; index < LIST_PAGE_LIMIT + 5; index += 1) await seedShop(ctx, `対象外${index}`);
      return target;
    });
    const page = await t.query(getShopsRef, { ...PAGE, search: "探している", ...CURRENT });
    expect(page.rows.map((row) => row.shopId)).toEqual([target]);
    expect(page.pageInfo).toMatchObject({ isDone: true, continueCursor: null });
  });

  it("走査上限に達したら、作成時刻のcursorから続きの店舗を読む", async () => {
    const t = convexTest(schema, modules);
    const target = await t.run(async (ctx) => {
      const target = await seedShop(ctx, "奥の店舗");
      const shop = await ctx.db.get(await seedShop(ctx, "走査用店舗"));
      if (!shop) throw new Error("missing fixture shop");
      for (let index = 0; index < ANALYTICS_DASHBOARD_MAX_SCAN_ROWS; index += 1)
        await ctx.db.insert("shops", {
          organizationId: shop.organizationId,
          name: `走査対象外${index}`,
          submissionPattern: shop.submissionPattern,
          regularClosedDays: [],
          isDeleted: false,
        });
      return target;
    });
    const first = await t.query(getShopsRef, { ...PAGE, search: "奥の", ...CURRENT });
    expect(first.rows).toEqual([]);
    expect(first.pageInfo.isDone).toBe(false);
    const second = await t.query(getShopsRef, {
      ...PAGE,
      cursor: first.pageInfo.continueCursor,
      search: "奥の",
      ...CURRENT,
    });
    expect(second.rows.map((row) => row.shopId)).toEqual([target]);
    expect(second.pageInfo).toMatchObject({ isDone: true, continueCursor: null });
  });

  it("一致した店舗が指定件数に達したら、次の店舗から続きを読む", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => ({
      older: await seedShop(ctx, "一致店舗A"),
      newer: await seedShop(ctx, "一致店舗B"),
    }));
    const first = await t.query(getShopsRef, { ...PAGE, limit: 1, search: "一致店舗", ...CURRENT });
    expect(first.rows.map((row) => row.shopId)).toEqual([ids.newer]);
    expect(first.pageInfo.isDone).toBe(false);
    const rest = await t.query(getShopsRef, {
      ...PAGE,
      limit: 1,
      cursor: first.pageInfo.continueCursor,
      search: "一致店舗",
      ...CURRENT,
    });
    expect(rest.rows.map((row) => row.shopId)).toEqual([ids.older]);
    expect(rest.pageInfo).toMatchObject({ isDone: true, continueCursor: null });
    await expect(t.query(getShopsRef, { ...PAGE, cursor: "next-page", search: "", ...CURRENT })).rejects.toThrow(
      "invalid_request",
    );
  });

  it("店舗名に加えて現在の組織名の一部でも店舗を検索できる", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const byOrganization = await seedShop(ctx, "駅前店");
      const byShopName = await seedShop(ctx, "山田商店");
      const deletedOrganization = await seedShop(ctx, "裏通り店");
      const deletedShop = await ctx.db.get(deletedOrganization);
      if (!deletedShop) throw new Error("missing fixture shop");
      await ctx.db.patch(deletedShop.organizationId, { name: "山田ホールディングス", isDeleted: true });
      const other = await seedShop(ctx, "別店舗");
      const byOrganizationShop = await ctx.db.get(byOrganization);
      if (!byOrganizationShop) throw new Error("missing fixture shop");
      await ctx.db.patch(byOrganizationShop.organizationId, { name: "株式会社ヤマダ山田" });
      return { byOrganization, byShopName, other };
    });
    const response = await t.query(getShopsRef, { ...PAGE, search: "山田", ...CURRENT });
    expect(new Set(response.rows.map((row) => row.shopId))).toEqual(new Set([ids.byOrganization, ids.byShopName]));
    const organizationOnly = await t.query(getShopsRef, { ...PAGE, search: "別店舗事業", ...CURRENT });
    expect(organizationOnly.rows.map((row) => row.shopId)).toEqual([ids.other]);
  });

  it("別店舗スタッフ・募集、削除人物、canonical所属不整合を同じ取得不能へ揃える", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const shopId = await seedShop(ctx);
      const otherShopId = await seedShop(ctx, "別店舗");
      const otherStaffId = await seedStaff(ctx, { shopId: otherShopId, name: "別店舗人物" });
      const staffId = await seedStaff(ctx, { shopId, name: "削除人物" });
      const staff = await ctx.db.get(staffId);
      if (!staff) throw new Error("fixture_missing");
      await ctx.db.patch(staff.organizationPersonId, { status: "removed" });
      const recruitmentId = await seedRecruitment(ctx, { shopId: otherShopId });
      return { shopId, otherStaffId, staffId, recruitmentId };
    });
    for (const staffId of [ids.otherStaffId, ids.staffId])
      expect(await t.query(getStaffRef, { ...PAGE, shopId: ids.shopId, staffId })).toBeNull();
    expect(
      await t.query(getCycleRef, { shopId: ids.shopId, recruitmentId: ids.recruitmentId, asOf: AS_OF }),
    ).toBeNull();
    const list = await t.query(getShopRef, { ...PAGE, shopId: ids.shopId });
    expect(list?.staff).toEqual([]);
  });

  it("直近20募集の提出記録だけを期間開始日の新しい順に返す", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const shopId = await seedShop(ctx);
      const staffId = await seedStaff(ctx, { shopId, name: "スタッフ" });
      const recruitmentIds = [];
      for (let index = 0; index < 22; index += 1) {
        const recruitmentId = await seedRecruitment(ctx, {
          shopId,
          periodStart: addDays("2026-08-01", index),
          periodEnd: addDays("2026-08-01", index),
        });
        recruitmentIds.push(recruitmentId);
        await ctx.db.insert("shiftSubmissions", {
          recruitmentId,
          staffId,
          firstSubmittedAt: AS_OF - 100,
          submittedAt: AS_OF,
        });
      }
      return { shopId, staffId, recruitmentIds };
    });
    const result = await t.query(getStaffRef, { ...PAGE, shopId: ids.shopId, staffId: ids.staffId });
    expect(result?.submissions.map((row) => row.recruitmentId)).toEqual([...ids.recruitmentIds].reverse().slice(0, 20));
    expect(result?.submissions.every((row) => row.submittedAt === AS_OF)).toBe(true);
  });

  it("通知の店舗・スタッフ境界とページ順を保ち、送信と到達を分けて秘密の本文を返さない", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const shopId = await seedShop(ctx);
      const otherShopId = await seedShop(ctx, "別店舗");
      const staffId = await seedStaff(ctx, { shopId, name: "履歴スタッフ" });
      const otherStaffId = await seedStaff(ctx, { shopId: otherShopId, name: "別店舗スタッフ" });
      const histories = [];
      for (let index = 0; index < 3; index += 1) {
        const targetShopId = index === 2 ? otherShopId : shopId;
        const targetStaffId = index === 2 ? otherStaffId : staffId;
        const shop = await ctx.db.get(targetShopId);
        if (!shop) throw new Error("fixture_missing");
        const outboxId = await ctx.db.insert("notificationOutbox", {
          shopId: targetShopId,
          staffId: targetStaffId,
          organizationId: shop.organizationId,
          channel: "line",
          status: "sent",
          dedupeKey: `history-${index}`,
          purpose: "business",
          notificationContext: "test.history",
          deliverySuppressed: false,
          payload: { kind: "line", toUserId: "private-line-user", text: "private-token-secret" },
          attemptCount: 1,
          nextRunAt: AS_OF + index,
          createdAt: AS_OF + index,
          updatedAt: AS_OF + index,
        });
        histories.push(
          await ctx.db.insert("notificationHistory", {
            shopId: targetShopId,
            staffId: targetStaffId,
            outboxId,
            channel: "line",
            notificationKind: "recruitment",
            displayTitle: "private-title",
            sendStatus: "sent",
            deliveryStatus: "not_supported",
            requestedAt: AS_OF + index,
            sentAt: AS_OF + index,
            updatedAt: AS_OF + index,
          }),
        );
      }
      return { shopId, staffId, histories };
    });
    const first = await t.query(getStaffRef, { ...PAGE, shopId: ids.shopId, staffId: ids.staffId, limit: 1 });
    expect(first?.notifications.map((row) => row.id)).toEqual([ids.histories[1]]);
    expect(first?.notifications[0]).toMatchObject({
      sendStatus: "sent",
      deliveryStatus: "not_supported",
      deliveredAt: null,
    });
    expect(first?.pageInfo.isDone).toBe(false);
    const second = await t.query(getStaffRef, {
      ...PAGE,
      shopId: ids.shopId,
      staffId: ids.staffId,
      limit: 1,
      cursor: first?.pageInfo.continueCursor ?? null,
    });
    expect(second?.notifications.map((row) => row.id)).toEqual([ids.histories[0]]);
    expect(second?.pageInfo.isDone).toBe(true);
    expect(JSON.stringify([first, second])).not.toContain("private-");
    expect(Object.keys(first?.notifications[0] ?? {}).sort()).toEqual(
      [
        "id",
        "channel",
        "notificationKind",
        "sendStatus",
        "deliveryStatus",
        "requestedAt",
        "sentAt",
        "deliveredAt",
        "failedAt",
      ].sort(),
    );
  });

  it("募集の提出率は現在の有効な対象スタッフだけで計算し、締切時点の率を推定しない", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const shopId = await seedShop(ctx);
      const recruitmentId = await seedRecruitment(ctx, { shopId });
      const staffId = await seedStaff(ctx, { shopId, name: "対象" });
      await seedStaff(ctx, { shopId, name: "未提出" });
      const resubmitting = await seedStaff(ctx, { shopId, name: "再提出待ち" });
      await ctx.db.insert("shiftSubmissions", {
        recruitmentId,
        staffId: resubmitting,
        firstSubmittedAt: AS_OF - 200,
        submittedAt: AS_OF - 100,
        needsResubmission: true,
      });
      const excluded = await seedStaff(ctx, { shopId, name: "対象外", excludedFromShift: true });
      for (const id of [staffId, excluded])
        await ctx.db.insert("shiftSubmissions", {
          recruitmentId,
          staffId: id,
          firstSubmittedAt: AS_OF - 100,
          submittedAt: AS_OF,
        });
      return { shopId, recruitmentId };
    });
    const result = await t.query(getCycleRef, { ...ids, asOf: AS_OF });
    expect(result?.currentSubmission).toEqual({ numerator: 1, denominator: 3, rate: 1 / 3 });
    expect(result?.deadlineSubmissionRate).toBeNull();
  });
});

describe("要望のチェック", () => {
  it("未設定・true・falseを受付順の全ページへ含め、同値再送と解除に対応する", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const shopId = await seedShop(ctx);
      const ids = [];
      for (const isDeleted of [undefined, true, false])
        ids.push(
          await ctx.db.insert("featureRequests", {
            shopId,
            requestId: `request-${ids.length}`,
            comment: `本文${ids.length}`,
            ...(isDeleted === undefined ? {} : { isDeleted }),
          }),
        );
      await ctx.db.patch(shopId, { isDeleted: true });
      return ids;
    });
    const first = await t.query(getFeatureRequestsRef, { ...PAGE, limit: 2 });
    expect(first.rows.map((row) => row.id)).toEqual([ids[2], ids[1]]);
    expect(first.rows.map((row) => row.isDeleted)).toEqual([false, true]);
    const second = await t.query(getFeatureRequestsRef, { ...PAGE, limit: 2, cursor: first.pageInfo.continueCursor });
    expect(second.rows.map((row) => ({ id: row.id, isDeleted: row.isDeleted }))).toEqual([
      { id: ids[0], isDeleted: false },
    ]);
    for (const isDeleted of [true, true, false]) {
      expect(await t.mutation(setFeatureRequestDeletedRef, { id: ids[0], isDeleted })).toEqual({
        kind: "requestUpdated",
        id: ids[0],
        isDeleted,
      });
    }
    const all = await t.query(getFeatureRequestsRef, PAGE);
    expect(all.rows.map((row) => row.id)).toEqual([...ids].reverse());
    expect(all.rows.map((row) => row.comment)).toEqual(["本文2", "本文1", "本文0"]);
    expect(await t.mutation(setFeatureRequestDeletedRef, { id: "missing", isDeleted: true })).toBeNull();
  });
});

describe("analyticsDashboardの要注意店舗と契約状態", () => {
  it("最新の募集期間の終了と14日以上の未利用を理由付きで返し、契約状態を要約する", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const ended = await seedShop(ctx, "終了店舗");
      await seedRecruitment(ctx, { shopId: ended, periodStart: "2026-08-20", periodEnd: "2026-09-08" });
      for (const [date, submitted] of [
        ["2026-08-26", true],
        ["2026-09-01", false],
      ] as const)
        await ctx.db.insert("analyticsShopDays", {
          shopId: ended,
          date,
          registered: !submitted,
          submitted,
          confirmed: false,
        });
      const active = await seedShop(ctx, "利用中店舗");
      await seedRecruitment(ctx, { shopId: active, periodStart: "2026-09-10", periodEnd: "2026-09-16" });
      await ctx.db.insert("analyticsShopDays", {
        shopId: active,
        date: "2026-08-27",
        registered: false,
        submitted: false,
        confirmed: true,
      });
      const [endedShop, activeShop] = await Promise.all([ctx.db.get(ended), ctx.db.get(active)]);
      if (!endedShop || !activeShop) throw new Error("missing fixture shop");
      const now = Date.now();
      await ctx.db.insert("organizationBillingStates", {
        organizationId: endedShop.organizationId,
        state: { kind: "trial", trialEndsAt: AS_OF + 3 * 24 * 60 * 60 * 1000, selectedPaidPlan: "standard" },
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
      await ctx.db.insert("organizationBillingStates", {
        organizationId: activeShop.organizationId,
        state: { kind: "active", plan: "pro" },
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
      const deleted = await seedShop(ctx, "削除組織店舗");
      const deletedShop = await ctx.db.get(deleted);
      if (!deletedShop) throw new Error("missing fixture shop");
      await ctx.db.patch(deletedShop.organizationId, { isDeleted: true });
      await ctx.db.insert("organizationBillingStates", {
        organizationId: deletedShop.organizationId,
        state: { kind: "active", plan: "free" },
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
      return { ended, active };
    });
    const response = await t.query(getShopsRef, { ...PAGE, search: "", ...CURRENT });
    expect(response.rows.find((row) => row.shopId === ids.ended)).toMatchObject({
      lastActivityDate: "2026-08-26",
      attention: ["shift_ended", "inactive"],
      billing: { kind: "trial", plan: null, targetPlan: "standard", dueAt: AS_OF + 3 * 24 * 60 * 60 * 1000 },
    });
    expect(response.rows.find((row) => row.shopId === ids.active)).toMatchObject({
      lastActivityDate: "2026-08-27",
      attention: [],
      billing: { kind: "active", plan: "pro", targetPlan: null, dueAt: null },
    });
    const detail = await t.query(getShopRef, { ...PAGE, shopId: ids.active });
    expect(detail?.billing).toEqual({ kind: "active", plan: "pro", targetPlan: null, dueAt: null });
    const overview = await t.query(getOverviewRef, { rangeDays: 7, asOf: AS_OF });
    expect(overview.billing).toEqual({
      organizationCount: 2,
      counts: {
        trial: 1,
        initialPaymentPending: 0,
        pendingActivation: 0,
        active: 1,
        complimentary: 0,
        scheduledChange: 0,
        paymentTerminationPending: 0,
      },
      activeByPlan: { free: 0, standard: 0, pro: 1 },
      trialEndingWithin7Days: 1,
      isPartial: false,
    });
  });

  it("契約と要注意で店舗を絞り込み、契約状況カードの区分と一致させる", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const now = Date.now();
      const seedBilling = async (name: string, state: Doc<"organizationBillingStates">["state"]) => {
        const shopId = await seedShop(ctx, name);
        const shop = await ctx.db.get(shopId);
        if (!shop) throw new Error("missing fixture shop");
        await ctx.db.insert("organizationBillingStates", {
          organizationId: shop.organizationId,
          state,
          version: 1,
          createdAt: now,
          updatedAt: now,
        });
        return shopId;
      };
      const trial = await seedBilling("トライアル店舗", { kind: "trial", trialEndsAt: AS_OF + 1000 });
      await seedRecruitment(ctx, { shopId: trial, periodStart: "2026-08-01", periodEnd: "2026-08-07" });
      const pro = await seedBilling("Pro店舗", { kind: "active", plan: "pro" });
      const free = await seedBilling("Free店舗", { kind: "active", plan: "free" });
      const pending = await seedBilling("手続き中店舗", {
        kind: "pendingActivation",
        plan: "standard",
        fallback: "free",
        startedAt: now,
      });
      return { trial, pro, free, pending };
    });
    const list = async (filter: { billing?: ShopBillingFilter; attention?: boolean }) =>
      (await t.query(getShopsRef, { ...PAGE, search: "", ...CURRENT, ...filter })).rows.map((row) => row.shopId);
    expect(await list({ billing: "paid" })).toEqual([ids.pro]);
    expect(await list({ billing: "free" })).toEqual([ids.free]);
    expect(await list({ billing: "pending" })).toEqual([ids.pending]);
    expect(await list({ billing: "trial" })).toEqual([ids.trial]);
    expect(await list({ billing: "complimentary" })).toEqual([]);
    expect(await list({ attention: true })).toEqual([ids.trial]);
    expect(await list({ billing: "paid", attention: true })).toEqual([]);
    await expect(
      t.query(getShopsRef, { ...PAGE, search: "", ...dayScope("2026-09-08"), billing: "paid" }),
    ).rejects.toThrow("invalid_request");
  });

  it("期間の内訳は期間内に実績がある店舗を削除済みも含めて1回だけ返し、未集計の日を含む期間は返さない", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const repeated = await seedShop(ctx, "連日店舗");
      const once = await seedShop(ctx, "一日店舗");
      const other = await seedShop(ctx, "対象外店舗");
      for (const date of ["2026-09-06", "2026-09-07", "2026-09-08"]) await daily(ctx, date);
      const day = (shopId: Id<"shops">, date: string, submitted: boolean) =>
        ctx.db.insert("analyticsShopDays", { shopId, date, registered: !submitted, submitted, confirmed: false });
      for (const date of ["2026-09-06", "2026-09-07", "2026-09-08"]) await day(repeated, date, true);
      await day(once, "2026-09-07", true);
      await day(other, "2026-09-07", false);
      const deleted = await seedShop(ctx, "消去前の期間店舗");
      await day(deleted, "2026-09-08", true);
      await ctx.db.patch(deleted, { isDeleted: true });
      return { repeated, once, deleted };
    });
    let cursor: string | null = null;
    const found: string[] = [];
    let pages = 0;
    do {
      const page: ShopsResponse = await t.query(getShopsRef, {
        ...PAGE,
        limit: 1,
        cursor,
        search: "",
        ...dayScope("2026-09-06", "2026-09-08"),
      });
      expect(page.scope).toEqual({ from: "2026-09-06", to: "2026-09-08", metric: "submitted" });
      found.push(...page.rows.map((row) => row.shopId));
      cursor = page.pageInfo.continueCursor;
      pages += 1;
    } while (cursor !== null && pages < 10);
    expect(found.sort()).toEqual([ids.repeated, ids.once, ids.deleted].sort());
    const withMissingDay = await t.query(getShopsRef, { ...PAGE, search: "", ...dayScope("2026-09-05", "2026-09-08") });
    expect(withMissingDay).toMatchObject({ scopeStatus: "unavailable", rows: [] });
  });
});

describe("analyticsDashboardの組織一覧", () => {
  it("組織ごとに利用人数・店舗・契約を返し、複数店舗に所属する同じ人物を1人として数える", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const mainShopId = await seedShop(ctx, "本店");
      const mainShop = await ctx.db.get(mainShopId);
      if (!mainShop) throw new Error("missing fixture shop");
      const organizationId = mainShop.organizationId;
      const branchShopId = await ctx.db.insert("shops", {
        organizationId,
        name: "駅前店",
        submissionPattern: mainShop.submissionPattern,
        regularClosedDays: [],
        isDeleted: false,
      });
      const managerId = await seedUser(ctx, "analytics_organization_manager");
      await seedOrganizationMembership(ctx, { shopId: mainShopId, userId: managerId });
      const sharedStaffUserId = await seedUser(ctx, "analytics_organization_shared_staff");
      await seedStaff(ctx, { shopId: mainShopId, userId: sharedStaffUserId, name: "兼務スタッフ" });
      await seedStaff(ctx, { shopId: branchShopId, userId: sharedStaffUserId, name: "兼務スタッフ" });
      await seedStaff(ctx, { shopId: branchShopId, name: "駅前スタッフ" });
      const now = Date.now();
      await ctx.db.insert("organizationBillingStates", {
        organizationId,
        state: { kind: "active", plan: "pro" },
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
      const deletedShop = await ctx.db.get(await seedShop(ctx, "閉じた店"));
      if (!deletedShop) throw new Error("missing fixture shop");
      await ctx.db.patch(deletedShop.organizationId, { isDeleted: true });
      const otherShop = await ctx.db.get(await seedShop(ctx, "別の店"));
      if (!otherShop) throw new Error("missing fixture shop");
      return { organizationId, mainShopId, branchShopId, otherOrganizationId: otherShop.organizationId };
    });
    const list = async (filter: { search?: string; billing?: ShopBillingFilter; minStaff?: 2 | 6 | null }) =>
      await t.query(getOrganizationsRef, {
        ...PAGE,
        search: "",
        billing: null,
        notified: false,
        minStaff: null,
        ...filter,
      });

    const all = await list({});
    expect(all.rows.map((row) => row.organizationId)).toEqual([ids.otherOrganizationId, ids.organizationId]);
    expect(all.rows[1]).toEqual({
      organizationId: ids.organizationId,
      name: "本店事業者",
      registeredAt: expect.any(Number),
      billing: { kind: "active", plan: "pro", targetPlan: null, dueAt: null },
      peopleCount: 3,
      activeManagerCount: 1,
      shopCount: 2,
      lastNotifiedAt: null,
      shops: [
        { shopId: ids.mainShopId, name: "本店" },
        { shopId: ids.branchShopId, name: "駅前店" },
      ],
    });
    expect((await list({ search: "駅前" })).rows.map((row) => row.organizationId)).toEqual([ids.organizationId]);
    expect((await list({ search: "別の店事業" })).rows.map((row) => row.organizationId)).toEqual([
      ids.otherOrganizationId,
    ]);
    expect((await list({ search: "閉じた" })).rows).toEqual([]);
    expect((await list({ billing: "paid" })).rows.map((row) => row.organizationId)).toEqual([ids.organizationId]);
    expect((await list({ billing: "free" })).rows).toEqual([]);
  });
});

describe("analyticsDashboardのスタッフ数で絞り込む組織・店舗", () => {
  it("管理者を含めて2名以上・6名以上の店舗と組織だけに絞り込み、実績の内訳とは併用しない", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const seedManagedShop = async (name: string, subject: string, staffNames: string[]) => {
        const shopId = await seedShop(ctx, name);
        const managerId = await seedUser(ctx, subject);
        await seedOrganizationMembership(ctx, { shopId, userId: managerId });
        await seedStaff(ctx, { shopId, userId: managerId, name: "管理者" });
        for (const staffName of staffNames) await seedStaff(ctx, { shopId, name: staffName });
        return shopId;
      };
      const managerOnly = await seedManagedShop("管理者だけの店", "analytics_multi_staff_alone", []);
      const withStaff = await seedManagedShop("スタッフのいる店", "analytics_multi_staff_team", ["通常スタッフ"]);
      const largeTeam = await seedManagedShop("6名の店", "analytics_multi_staff_large", [
        "スタッフA",
        "スタッフB",
        "スタッフC",
        "スタッフD",
        "スタッフE",
      ]);
      const removedStaff = await seedManagedShop("退職者だけの店", "analytics_multi_staff_removed", []);
      await seedStaff(ctx, { shopId: removedStaff, name: "削除スタッフ", isDeleted: true });
      await seedShop(ctx, "人のいない店");
      const organizationOf = async (shopId: Id<"shops">) => (await ctx.db.get(shopId))?.organizationId;
      return {
        withStaff,
        withStaffOrganization: await organizationOf(withStaff),
        largeTeam,
        largeTeamOrganization: await organizationOf(largeTeam),
        managerOnly,
      };
    });

    const shops = await t.query(getShopsRef, { ...PAGE, search: "", ...CURRENT, minStaff: 2 });
    expect(shops.rows.map((row) => [row.shopId, row.staffCount, row.managerCount])).toEqual([
      [ids.largeTeam, 6, 1],
      [ids.withStaff, 2, 1],
    ]);
    const largeShops = await t.query(getShopsRef, { ...PAGE, search: "", ...CURRENT, minStaff: 6 });
    expect(largeShops.rows.map((row) => row.shopId)).toEqual([ids.largeTeam]);
    const organizations = async (minStaff: 2 | 6) =>
      await t.query(getOrganizationsRef, { ...PAGE, search: "", billing: null, notified: false, minStaff });
    expect((await organizations(2)).rows.map((row) => [row.organizationId, row.peopleCount])).toEqual([
      [ids.largeTeamOrganization, 6],
      [ids.withStaffOrganization, 2],
    ]);
    expect((await organizations(6)).rows.map((row) => row.organizationId)).toEqual([ids.largeTeamOrganization]);
    const all = await t.query(getShopsRef, { ...PAGE, search: "管理者だけ", ...CURRENT });
    expect(all.rows.map((row) => [row.shopId, row.staffCount, row.managerCount])).toEqual([[ids.managerOnly, 1, 1]]);
    await expect(t.query(getShopsRef, { ...PAGE, search: "", ...dayScope("2026-09-08"), minStaff: 2 })).rejects.toThrow(
      "invalid_request",
    );
  });
});

describe("analyticsDashboardの直近14日に通知した組織・店舗", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("取消以外の通知を最後に受け付けた時刻を返し、直近14日にある店舗と組織だけに絞り込める", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(AS_OF - 30 * DAY_MS);
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => ({
      sent: await seedShop(ctx, "送信店舗"),
      failed: await seedShop(ctx, "失敗店舗"),
      cancelled: await seedShop(ctx, "取消店舗"),
      old: await seedShop(ctx, "古い通知店舗"),
      silent: await seedShop(ctx, "通知なし店舗"),
      organizationWide: await seedShop(ctx, "組織宛店舗"),
    }));
    const notify = async (
      shopId: Id<"shops">,
      status: Doc<"notificationOutbox">["status"],
      at: number,
      target: "shop" | "organization" = "shop",
    ) => {
      vi.setSystemTime(at);
      await t.run(async (ctx) => {
        const shop = await ctx.db.get(shopId);
        if (!shop) throw new Error("missing fixture shop");
        await ctx.db.insert("notificationOutbox", {
          channel: "email",
          status,
          dedupeKey: `email:analytics-notified:${shopId}:${status}:${at}`,
          ...(target === "shop" ? { shopId } : {}),
          organizationId: shop.organizationId,
          purpose: "business",
          notificationContext: "notification.sendRecruitmentNotificationEmails",
          deliverySuppressed: false,
          payload: {
            kind: "email",
            from: "シフトリ <noreply@example.com>",
            to: "staff@example.com",
            subject: "シフト募集のお知らせ",
            html: "<p>募集</p>",
            context: "notification.sendRecruitmentNotificationEmails",
          },
          attemptCount: 1,
          nextRunAt: at,
          createdAt: at,
          updatedAt: at,
        });
      });
    };
    await notify(ids.old, "sent", AS_OF - 15 * DAY_MS);
    await notify(ids.sent, "sent", AS_OF - 13 * DAY_MS);
    await notify(ids.failed, "failed", AS_OF - DAY_MS);
    await notify(ids.cancelled, "cancelled", AS_OF - DAY_MS);
    await notify(ids.organizationWide, "sent", AS_OF - DAY_MS, "organization");
    const organizationOf = async (shopId: Id<"shops">) =>
      await t.run(async (ctx) => (await ctx.db.get(shopId))?.organizationId);
    const organizationWideId = await organizationOf(ids.organizationWide);

    const all = await t.query(getShopsRef, { ...PAGE, search: "", ...CURRENT });
    const lastNotified = new Map(all.rows.map((row) => [row.shopId, row.lastNotifiedAt]));
    expect(Object.fromEntries(lastNotified)).toEqual({
      [ids.sent]: expect.closeTo(AS_OF - 13 * DAY_MS, 0),
      [ids.failed]: expect.closeTo(AS_OF - DAY_MS, 0),
      [ids.cancelled]: null,
      [ids.old]: expect.closeTo(AS_OF - 15 * DAY_MS, 0),
      [ids.silent]: null,
      [ids.organizationWide]: null,
    });
    const shops = await t.query(getShopsRef, { ...PAGE, search: "", ...CURRENT, notified: true });
    expect(shops.rows.map((row) => row.shopId).sort()).toEqual([ids.sent, ids.failed].sort());
    const organizations = await t.query(getOrganizationsRef, {
      ...PAGE,
      search: "",
      billing: null,
      notified: true,
      minStaff: null,
    });
    expect(organizations.rows.find((row) => row.organizationId === organizationWideId)?.lastNotifiedAt).toBeCloseTo(
      AS_OF - DAY_MS,
      0,
    );
    expect(organizations.rows.map((row) => row.organizationId).sort()).toEqual(
      [await organizationOf(ids.sent), await organizationOf(ids.failed), organizationWideId].sort(),
    );
    await expect(
      t.query(getShopsRef, { ...PAGE, search: "", ...dayScope("2026-09-08"), notified: true }),
    ).rejects.toThrow("invalid_request");
  });
});
