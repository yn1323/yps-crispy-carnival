import type { TestConvex } from "convex-test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { seedSession, seedStaff } from "../_test/scenarioBuilders";
import { createScenario } from "../_test/scenarioFixtures";
import { getTestOrganizationId, seedOrganizationManagerShop } from "../_test/seed";
import { modules, schema } from "../_test/setup.test-helper";

const NOW = new Date("2026-08-20T00:00:00.000Z").getTime();

async function seedShop(ctx: MutationCtx, organizationId: Id<"organizations">, name: string) {
  return await ctx.db.insert("shops", {
    organizationId,
    name,
    submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
    regularClosedDays: [],
    isDeleted: false,
  });
}

async function readOrderProjection(
  t: TestConvex<typeof schema>,
  args: { organizationId: Id<"organizations">; shopIds: Id<"shops">[] },
) {
  return await t.run(async (ctx) => ({
    revision: (
      await ctx.db
        .query("organizationStaffOrderStates")
        .withIndex("by_organizationId", (q) => q.eq("organizationId", args.organizationId))
        .unique()
    )?.revision,
    people: await ctx.db
      .query("organizationStaffOrderEntries")
      .withIndex("by_organizationId_and_displayOrder", (q) => q.eq("organizationId", args.organizationId))
      .collect(),
    shops: await Promise.all(
      args.shopIds.map(async (shopId) => ({
        shopId,
        entries: await ctx.db
          .query("shopStaffOrderEntries")
          .withIndex("by_shopId_and_displayOrder", (q) => q.eq("shopId", shopId))
          .collect(),
      })),
    ),
  }));
}

describe("スタッフ並び順のライフサイクルシナリオ", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("組織順の有効化後も店舗所属の追加・解除と人物削除を同じ順位projectionへ反映する", async () => {
    const t = convexTest(schema, modules);
    const subject = "staff_order_lifecycle_manager";
    const ids = await t.run(async (ctx) => {
      const base = await seedOrganizationManagerShop(ctx, {
        subject,
        email: "staff-order-lifecycle-manager@example.com",
        complimentary: true,
      });
      const secondaryShopId = await seedShop(ctx, base.organizationId, "並び順サブ店舗");
      const personId = await ctx.db.insert("organizationPeople", {
        organizationId: base.organizationId,
        name: "並び順対象スタッフ",
        email: "staff-order-lifecycle-target@example.com",
        emailNormalized: "staff-order-lifecycle-target@example.com",
        status: "active",
        createdAt: NOW + 1,
        updatedAt: NOW + 1,
      });
      await ctx.db.insert("staffs", {
        organizationId: base.organizationId,
        organizationPersonId: personId,
        shopId: base.shopId,
        name: "並び順対象スタッフ",
        email: "staff-order-lifecycle-target@example.com",
        emailNormalized: "staff-order-lifecycle-target@example.com",
        excludedFromShift: false,
        isDeleted: false,
      });
      return {
        ...base,
        managerPersonId: base.personId,
        secondaryShopId,
        targetPersonId: personId,
      };
    });
    const actor = t.withIdentity({ subject });

    const editor = await actor.query(api.appOrganization.staffOrderQueries.getOrganizationStaffOrderEditor, {
      organizationId: ids.organizationId,
    });
    const activated = await actor.mutation(api.appOrganization.staffOrderMutations.saveOrganizationStaffOrder, {
      organizationId: ids.organizationId,
      orderedPersonIds: [ids.targetPersonId, ids.managerPersonId],
      expectedOrderFingerprint: editor.orderFingerprint,
    });
    expect(activated.revision).toBe(1);

    const initialDetail = await actor.query(api.organization.userDetailQueries.getUserDetail, {
      expectedOrganizationId: await getTestOrganizationId(t, ids.shopId),
      shopId: ids.shopId,
      personId: ids.targetPersonId,
      now: NOW,
    });
    if (!initialDetail) throw new Error("initial staff detail is missing");
    await expect(
      actor.mutation(api.staff.mutations.changeOrganizationPersonShopMemberships, {
        expectedOrganizationId: await getTestOrganizationId(t, ids.shopId),
        shopId: ids.shopId,
        personId: ids.targetPersonId,
        desiredShopIds: [ids.shopId, ids.secondaryShopId],
        expectedMembershipFingerprint: initialDetail.membershipFingerprint,
        removalPreviews: [],
        requestId: "staff-order-add-secondary-shop",
      }),
    ).resolves.toEqual({ changed: true, addedShopIds: [ids.secondaryShopId], removedShopIds: [] });

    const afterAddition = await readOrderProjection(t, {
      organizationId: ids.organizationId,
      shopIds: [ids.shopId, ids.secondaryShopId],
    });
    expect(afterAddition.revision).toBe(2);
    expect(
      afterAddition.shops.map(({ entries }) => entries.map(({ organizationPersonId }) => organizationPersonId)),
    ).toEqual([[ids.targetPersonId], [ids.targetPersonId]]);

    const detailBeforeRemoval = await actor.query(api.organization.userDetailQueries.getUserDetail, {
      expectedOrganizationId: await getTestOrganizationId(t, ids.shopId),
      shopId: ids.shopId,
      personId: ids.targetPersonId,
      now: NOW,
    });
    const primaryMembership = detailBeforeRemoval?.memberships.find(({ shopId }) => shopId === ids.shopId);
    if (!detailBeforeRemoval || primaryMembership?.removalPreview.kind !== "ready") {
      throw new Error("shop removal preview is missing");
    }
    await expect(
      actor.mutation(api.staff.mutations.changeOrganizationPersonShopMemberships, {
        expectedOrganizationId: await getTestOrganizationId(t, ids.shopId),
        shopId: ids.shopId,
        personId: ids.targetPersonId,
        desiredShopIds: [ids.secondaryShopId],
        expectedMembershipFingerprint: detailBeforeRemoval.membershipFingerprint,
        removalPreviews: [
          {
            shopId: ids.shopId,
            staffId: primaryMembership.staffId,
            assignmentCount: primaryMembership.removalPreview.assignmentCount,
            fingerprint: primaryMembership.removalPreview.fingerprint,
          },
        ],
        requestId: "staff-order-remove-primary-shop",
      }),
    ).resolves.toEqual({ changed: true, addedShopIds: [], removedShopIds: [ids.shopId] });

    const afterShopRemoval = await readOrderProjection(t, {
      organizationId: ids.organizationId,
      shopIds: [ids.shopId, ids.secondaryShopId],
    });
    expect(afterShopRemoval.revision).toBe(3);
    expect(afterShopRemoval.shops[0]?.entries).toEqual([]);
    expect(afterShopRemoval.shops[1]?.entries.map(({ organizationPersonId }) => organizationPersonId)).toEqual([
      ids.targetPersonId,
    ]);

    const detailBeforePersonRemoval = await actor.query(api.organization.userDetailQueries.getUserDetail, {
      expectedOrganizationId: await getTestOrganizationId(t, ids.shopId),
      shopId: ids.shopId,
      personId: ids.targetPersonId,
      now: NOW,
    });
    if (detailBeforePersonRemoval?.removalPreview.kind !== "ready") {
      throw new Error("organization removal preview is missing");
    }
    await expect(
      actor.mutation(api.organization.mutations.removePersonFromOrganization, {
        expectedOrganizationId: ids.organizationId,
        shopId: ids.shopId,
        personId: ids.targetPersonId,
        requestId: "staff-order-remove-person",
        removalPreview: {
          assignmentCount: detailBeforePersonRemoval.removalPreview.assignmentCount,
          fingerprint: detailBeforePersonRemoval.removalPreview.fingerprint,
        },
      }),
    ).resolves.toEqual({ changed: true });

    const afterPersonRemoval = await readOrderProjection(t, {
      organizationId: ids.organizationId,
      shopIds: [ids.shopId, ids.secondaryShopId],
    });
    expect(afterPersonRemoval.revision).toBe(4);
    expect(afterPersonRemoval.people.map(({ organizationPersonId }) => organizationPersonId)).toEqual([
      ids.managerPersonId,
    ]);
    expect(afterPersonRemoval.shops.every(({ entries }) => entries.length === 0)).toBe(true);
    await expect(t.run(async (ctx) => ctx.db.get(ids.targetPersonId))).resolves.toMatchObject({ status: "removed" });
  });

  it("並べ替えた順が、ダッシュボード、シフト表、必要人数設定、スタッフの確定シフトでそろい、古い画面からの保存と再追加で崩れない", async () => {
    const t = convexTest(schema, modules);
    const subject = "staff_order_screens_manager";
    const scenario = createScenario(t);
    const asManager = scenario.manager(subject);
    const staff = scenario.staff();

    // Arrange: スタッフB、管理者A、スタッフC、スタッフDの順に登録した店舗で、シフトを確定しておく。
    const ids = await t.run(async (ctx) => {
      const base = await seedOrganizationManagerShop(ctx, {
        subject,
        email: "staff-order-screens-manager@example.com",
        complimentary: true,
      });
      const staffB = await seedStaff(ctx, { shopId: base.shopId, name: "スタッフB", email: "order-b@example.com" });
      const staffA = await seedStaff(ctx, {
        shopId: base.shopId,
        userId: base.userId,
        name: "管理者A",
        email: "staff-order-screens-manager@example.com",
      });
      const staffC = await seedStaff(ctx, { shopId: base.shopId, name: "スタッフC", email: "order-c@example.com" });
      const staffD = await seedStaff(ctx, { shopId: base.shopId, name: "スタッフD", email: "order-d@example.com" });
      const personOf = async (staffId: Id<"staffs">) => {
        const personId = (await ctx.db.get(staffId))?.organizationPersonId;
        if (!personId) throw new Error("staff person is missing");
        return personId;
      };
      return {
        shopId: base.shopId,
        staffA,
        staffB,
        staffC,
        staffD,
        personA: await personOf(staffA),
        personB: await personOf(staffB),
        personC: await personOf(staffC),
        personD: await personOf(staffD),
      };
    });
    const recruitmentId = await asManager.createRecruitment({
      periodStart: "2026-08-27",
      periodEnd: "2026-08-29",
      deadline: "2026-08-23",
    });
    await asManager.saveShiftAssignments({
      recruitmentId,
      assignments: [
        { staffId: ids.staffB, date: "2026-08-27", startTime: "10:00", endTime: "18:00" },
        { staffId: ids.staffD, date: "2026-08-28", startTime: "12:00", endTime: "20:00" },
      ],
    });
    await asManager.confirmRecruitment(recruitmentId);
    await t.run(async (ctx) => {
      await seedSession(ctx, {
        sessionToken: "staff-order-view-session",
        staffId: ids.staffB,
        shopId: ids.shopId,
        recruitmentId,
        accessKind: "view",
      });
    });
    const readStaffOrders = async () => {
      const [dashboard, board, setup, view] = await Promise.all([
        asManager.getDashboardStaffsInSavedOrder(),
        asManager.getShiftBoardData(recruitmentId),
        asManager.getShiftSetup(),
        staff.getShiftViewData({ sessionToken: "staff-order-view-session", recruitmentId }),
      ]);
      if (!board || !setup || !view) throw new Error("staff order source is missing");
      return {
        dashboard: dashboard.page.map((entry) => entry._id),
        board: board.exportStaffOrder,
        setup: setup.staffs.map((entry) => entry._id),
        view: view.staffs.map((entry) => entry._id),
      };
    };

    // Assert: 並べ替える前は、シフト表だけが管理者Aを先頭にする。スタッフの確定シフトは登録した順のままで、だれが管理者かを示さない。
    // ダッシュボードの一覧は登録した順で返し、管理者を先頭にする並べ替えは画面が行う。
    await expect(readStaffOrders()).resolves.toEqual({
      dashboard: [ids.staffB, ids.staffA, ids.staffC, ids.staffD],
      board: [ids.staffA, ids.staffB, ids.staffC, ids.staffD],
      setup: [ids.staffB, ids.staffA, ids.staffC, ids.staffD],
      view: [ids.staffB, ids.staffA, ids.staffC, ids.staffD],
    });

    // Act: スタッフのページで D、B、A、C の順に並べ替える。
    const editor = await asManager.getStaffOrderEditor();
    await expect(
      asManager.saveStaffOrder({
        orderedPersonIds: [ids.personD, ids.personB, ids.personA, ids.personC],
        expectedOrderFingerprint: editor.orderFingerprint,
      }),
    ).resolves.toMatchObject({ changed: true, revision: 1 });

    // Assert: 4つの画面のすべてで、同じ D、B、A、C の順になる。
    const savedOrder = [ids.staffD, ids.staffB, ids.staffA, ids.staffC];
    await expect(readStaffOrders()).resolves.toEqual({
      dashboard: savedOrder,
      board: savedOrder,
      setup: savedOrder,
      view: savedOrder,
    });

    // Act: 並べ替える前から開いていた画面が、別の順で保存しようとする。
    await expect(
      asManager.saveStaffOrder({
        orderedPersonIds: [ids.personC, ids.personA, ids.personB, ids.personD],
        expectedOrderFingerprint: editor.orderFingerprint,
      }),
    ).rejects.toThrowError("スタッフ情報が変更されています。");

    // Assert: 古い画面からの保存は受け付けず、D、B、A、C の順が残る。
    await expect(readStaffOrders()).resolves.toEqual({
      dashboard: savedOrder,
      board: savedOrder,
      setup: savedOrder,
      view: savedOrder,
    });

    // Act: 先頭のDを組織から削除し、同じメールアドレスで追加し直す。
    await expect(asManager.removePersonFromOrganization(ids.personD)).resolves.toEqual({ changed: true });
    const [readdedStaffD] = await asManager.addStaffs([{ name: "スタッフD", email: "order-d@example.com" }]);

    // Assert: 追加し直したDは先頭へ戻らず、4つの画面のすべてで最後に並ぶ。
    const orderAfterReadd = [ids.staffB, ids.staffA, ids.staffC, readdedStaffD];
    await expect(readStaffOrders()).resolves.toEqual({
      dashboard: orderAfterReadd,
      board: orderAfterReadd,
      setup: orderAfterReadd,
      view: orderAfterReadd,
    });
  });
});
