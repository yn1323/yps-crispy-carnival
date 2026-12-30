import { ConvexError } from "convex/values";
import type { TestConvex } from "convex-test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { seedStaff } from "../_test/scenarioBuilders";
import {
  seedLegacyShopMembership,
  seedManagerShop,
  seedOrganizationManagerShop,
  seedOrganizationMembership,
  seedUser,
} from "../_test/seed";
import { modules, schema } from "../_test/setup.test-helper";
import { SHIFT_ASSIGNMENT_LIMIT } from "../constants";
import {
  buildConfirmationSnapshotSignature,
  buildConfirmationSnapshotsForStaffs,
} from "../notification/confirmationSnapshots";
import { type AssignmentIssueCode, parseShiftAssignmentValidationError } from "./validation";

const CONFIRMATION_EMAIL_JOB = "notification/actions:sendShiftConfirmationEmails";
const PAST_SHIFT_SAVE_ERROR = "過去のシフトは保存できません";
const PAST_SHIFT_NOTIFY_ERROR = "過去のシフトはスタッフに通知できません";

async function getExpectedOrganizationId(t: TestConvex<typeof schema>, shopId: Id<"shops">) {
  return await t.run(async (ctx) => {
    const shop = await ctx.db.get(shopId);
    if (!shop) throw new Error("canonical shop fixture is missing");
    return shop.organizationId;
  });
}

/** 構造化バリデーションエラーがthrowされ、期待したissuesを全件含むことを検証する */
async function expectValidationIssues(
  promise: Promise<unknown>,
  expected: Array<{ code: AssignmentIssueCode; date: string; staffId: string }>,
) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ConvexError);
  const issues = parseShiftAssignmentValidationError(error);
  expect(issues).not.toBeNull();
  expect(issues?.map(({ code, date, staffId }) => ({ code, date, staffId }))).toEqual(expected);
}

/** テスト用にshop + user + recruitment + staffsをセットアップ */
async function setupTestData(t: TestConvex<typeof schema>, options?: { shopClosedDates?: string[] }) {
  const result = await t.run(async (ctx) => {
    const { shopId } = await seedManagerShop(ctx, {
      subject: "user_manager",
      email: "manager@example.com",
      shopName: "テスト店舗",
    });
    const recruitmentId = await ctx.db.insert("recruitments", {
      shopId,
      periodStart: "2026-01-20",
      periodEnd: "2026-01-26",
      deadline: "2026-01-17",
      shopClosedDates: options?.shopClosedDates ?? [],
      status: "open",
      isDeleted: false,
      submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
    });
    const staffId1 = await seedStaff(ctx, {
      shopId,
      name: "鈴木太郎",
      email: "suzuki@example.com",
    });
    const staffId2 = await seedStaff(ctx, {
      shopId,
      name: "佐藤花子",
      email: "sato@example.com",
    });
    return { shopId, recruitmentId, staffId1, staffId2 };
  });

  return result;
}

async function seedCurrentConfirmationSnapshots(
  t: TestConvex<typeof schema>,
  recruitmentId: Id<"recruitments">,
  staffIds: Id<"staffs">[],
) {
  await t.run(async (ctx) => {
    const assignments = await ctx.db
      .query("shiftAssignments")
      .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", recruitmentId))
      .collect();
    const snapshots = buildConfirmationSnapshotsForStaffs(
      staffIds,
      assignments.map((assignment) => ({
        staffId: assignment.staffId,
        date: assignment.date,
        startTime: assignment.startTime,
        endTime: assignment.endTime,
        positionId: assignment.positionId,
        ...(assignment.optionId ? { optionId: assignment.optionId } : {}),
      })),
      true,
    );
    for (const snapshot of snapshots) {
      await ctx.db.insert("shiftConfirmationSnapshots", {
        recruitmentId,
        staffId: snapshot.staffId,
        signature: snapshot.signature,
        assignments: snapshot.assignments,
        sentAt: 1_000,
        updatedAt: 1_000,
      });
    }
  });
}

async function seedConfirmationEmailOutboxes(
  t: TestConvex<typeof schema>,
  recruitmentId: Id<"recruitments">,
  staffIds: Id<"staffs">[],
  status: "pending" | "processing" | "sent",
) {
  return await t.run(async (ctx) => {
    const recruitment = await ctx.db.get(recruitmentId);
    const operationKey = recruitment?.lastConfirmationNotificationOperationKey;
    if (!recruitment || !operationKey) throw new Error("previous confirmation operation was not recorded");
    const shop = await ctx.db.get(recruitment.shopId);
    if (!shop) throw new Error("confirmation shop was not found");
    const operation = await ctx.db
      .query("notificationFanoutOperations")
      .withIndex("by_operationKey", (q) => q.eq("operationKey", operationKey))
      .unique();
    if (!operation) throw new Error("previous confirmation operation was not created");
    const now = Date.now();
    const outboxIds: Id<"notificationOutbox">[] = [];

    for (const staffId of staffIds) {
      const staff = await ctx.db.get(staffId);
      if (!staff) throw new Error("confirmation staff was not found");
      outboxIds.push(
        await ctx.db.insert("notificationOutbox", {
          channel: "email",
          status,
          dedupeKey: `email:confirmation:${recruitmentId}:${staffId}:${operation.dedupeSuffix}`,
          fanoutTargetKey: `fanout:${operationKey}:${staffId}`,
          fanoutOperationId: operation._id,
          shopId: recruitment.shopId,
          organizationId: shop.organizationId,
          recruitmentId,
          staffId,
          purpose: "business",
          notificationContext: "notification.sendConfirmationEmail",
          deliverySuppressed: false,
          payload: {
            kind: "email",
            from: "シフトリ <noreply@example.com>",
            to: staff.email,
            subject: "シフト確定のお知らせ",
            html: "<p>シフト確定のお知らせ</p>",
            context: "notification.sendConfirmationEmail",
          },
          attemptCount: status === "pending" ? 0 : 1,
          nextRunAt: now,
          ...(status === "processing" ? { processingStartedAt: now } : {}),
          ...(status === "sent" ? { sentAt: now, terminalAt: now } : {}),
          createdAt: now,
          updatedAt: now,
        }),
      );
    }
    return outboxIds;
  });
}

async function seedLineConfirmationWithFallback(
  t: TestConvex<typeof schema>,
  recruitmentId: Id<"recruitments">,
  staffId: Id<"staffs">,
  fallbackStatus: "processing" | "sent",
) {
  await t.run(async (ctx) => {
    const recruitment = await ctx.db.get(recruitmentId);
    const operationKey = recruitment?.lastConfirmationNotificationOperationKey;
    if (!recruitment || !operationKey) throw new Error("previous confirmation operation was not recorded");
    const operation = await ctx.db
      .query("notificationFanoutOperations")
      .withIndex("by_operationKey", (q) => q.eq("operationKey", operationKey))
      .unique();
    const staff = await ctx.db.get(staffId);
    const shop = await ctx.db.get(recruitment.shopId);
    if (!operation || !staff || !shop) throw new Error("confirmation delivery target was not found");
    const now = Date.now();
    const fallbackDedupeKey = `email:confirmation:${recruitmentId}:${staffId}:${operation.dedupeSuffix}`;
    const emailPayload = {
      kind: "email" as const,
      from: "シフトリ <noreply@example.com>",
      to: staff.email,
      subject: "シフト確定のお知らせ",
      html: "<p>シフト確定のお知らせ</p>",
      context: "notification.sendConfirmationEmail",
    };

    await ctx.db.insert("notificationOutbox", {
      channel: "line",
      status: "failed",
      dedupeKey: `line:confirmation:${recruitmentId}:${staffId}:${operation.dedupeSuffix}`,
      fanoutTargetKey: `fanout:${operationKey}:${staffId}`,
      fanoutOperationId: operation._id,
      shopId: recruitment.shopId,
      organizationId: shop.organizationId,
      recruitmentId,
      staffId,
      purpose: "business",
      notificationContext: "notification.sendConfirmationLine",
      deliverySuppressed: false,
      payload: {
        kind: "line",
        toUserId: `U-${staffId}`,
        text: "シフト確定のお知らせ",
        fallbackEmail: { dedupeKey: fallbackDedupeKey, payload: emailPayload },
      },
      attemptCount: 1,
      nextRunAt: now,
      lastError: "line_quota_fallback_enqueued",
      failedAt: now,
      terminalAt: now,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert("notificationOutbox", {
      channel: "email",
      status: fallbackStatus,
      dedupeKey: fallbackDedupeKey,
      fanoutOperationId: operation._id,
      shopId: recruitment.shopId,
      organizationId: shop.organizationId,
      recruitmentId,
      staffId,
      purpose: "business",
      notificationContext: "notification.sendConfirmationEmail",
      deliverySuppressed: false,
      payload: emailPayload,
      attemptCount: 1,
      nextRunAt: now,
      ...(fallbackStatus === "processing" ? { processingStartedAt: now } : { sentAt: now, terminalAt: now }),
      createdAt: now,
      updatedAt: now,
    });
  });
}

describe("shiftBoard/mutations", () => {
  describe("app organization scope", () => {
    beforeEach(() => {
      vi.stubEnv("ANALYTICS_SOURCE_CAPTURE_START_AT", "");
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-20T00:00:00+09:00"));
    });
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.useRealTimers();
    });

    it.each(["保存", "確定"] as const)(
      "募集条件が変わった旧画面から%sせず、最新版だけ受け付ける",
      async (operation) => {
        const t = convexTest(schema, modules);
        const { shopId, recruitmentId } = await setupTestData(t);
        const expectedOrganizationId = await getExpectedOrganizationId(t, shopId);
        await t.run(async (ctx) => {
          await ctx.db.patch(recruitmentId, { editVersion: 2, draftSavedAt: 1000 });
        });
        const before = await t.run((ctx) => ctx.db.get(recruitmentId));
        const actor = t.withIdentity({ subject: "user_manager" });
        const invoke = (expectedEditVersion?: number) => {
          const scope = { shopId, expectedOrganizationId, recruitmentId, expectedEditVersion };
          return operation === "保存"
            ? actor.mutation(api.shiftBoard.mutations.saveShiftAssignments, { ...scope, assignments: [] })
            : actor.mutation(api.shiftBoard.mutations.confirmRecruitment, scope);
        };

        for (const version of [undefined, 0, 1]) {
          await expect(invoke(version)).rejects.toThrow("RECRUITMENT_CHANGED");
        }
        expect(await t.run((ctx) => ctx.db.get(recruitmentId))).toEqual(before);
        expect(await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).toEqual([]);

        await invoke(2);
        const result = await t.run((ctx) => ctx.db.get(recruitmentId));
        expect(result).not.toBeNull();
        expect(operation === "保存" ? result?.draftSavedAt : result?.status).toBe(
          operation === "保存" ? Date.now() : "confirmed",
        );
      },
    );

    it("URL組織と募集の店舗組織が一致する場合だけ保存し、別組織targetでは書き込まない", async () => {
      const t = convexTest(schema, modules);
      const target = await setupTestData(t);
      const ids = await t.run(async (ctx) => {
        const shop = await ctx.db.get(target.shopId);
        if (!shop?.organizationId) throw new Error("canonical shop fixture is incomplete");
        const other = await seedOrganizationManagerShop(ctx, {
          subject: "app_shift_board_other_manager",
          shopName: "別組織店舗",
          complimentary: true,
        });
        const otherRecruitmentId = await ctx.db.insert("recruitments", {
          shopId: other.shopId,
          periodStart: "2026-01-20",
          periodEnd: "2026-01-26",
          deadline: "2026-01-17",
          shopClosedDates: [],
          status: "open",
          isDeleted: false,
          submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
        });
        return { organizationId: shop.organizationId, other, otherRecruitmentId };
      });
      const actor = t.withIdentity({ subject: "user_manager" });

      await expect(
        actor.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId: target.shopId,
          expectedOrganizationId: ids.organizationId,
          recruitmentId: target.recruitmentId,
          assignments: [],
        }),
      ).resolves.toBeNull();
      await expect(
        actor.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId: ids.other.shopId,
          expectedOrganizationId: ids.organizationId,
          recruitmentId: ids.otherRecruitmentId,
          assignments: [],
        }),
      ).rejects.toThrow("Not found");
      await expect(
        actor.mutation(api.shiftBoard.mutations.confirmRecruitment, {
          shopId: target.shopId,
          expectedOrganizationId: ids.other.organizationId,
          recruitmentId: target.recruitmentId,
          intent: "confirm",
        }),
      ).rejects.toThrow("Not found");

      const persisted = await t.run(async (ctx) =>
        ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", ids.otherRecruitmentId))
          .collect(),
      );
      expect(persisted).toEqual([]);
    });

    it("removed所属と削除済み店舗ではapp用mutationを拒否する", async () => {
      const t = convexTest(schema, modules);
      const target = await setupTestData(t);
      const ids = await t.run(async (ctx) => {
        const shop = await ctx.db.get(target.shopId);
        const organizationId = shop?.organizationId;
        if (!organizationId) throw new Error("canonical shop fixture is incomplete");
        const member = await ctx.db
          .query("organizationMembers")
          .withIndex("by_organizationId", (q) => q.eq("organizationId", organizationId))
          .unique();
        return { organizationId, memberId: member?._id ?? null, userId: member?.userId ?? null };
      });
      const memberId = ids.memberId;
      const userId = ids.userId;
      if (!memberId || !userId) throw new Error("member fixture is incomplete");
      const actor = t.withIdentity({ subject: "user_manager" });

      await t.run(async (ctx) => ctx.db.patch(memberId, { status: "removed", updatedAt: Date.now() }));
      await expect(
        actor.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId: target.shopId,
          expectedOrganizationId: ids.organizationId,
          recruitmentId: target.recruitmentId,
          assignments: [],
        }),
      ).rejects.toThrow("Not found");

      await t.run(async (ctx) => {
        await ctx.db.patch(memberId, { status: "active", updatedAt: Date.now() });
        await ctx.db.patch(target.shopId, { isDeleted: true });
      });
      await expect(
        actor.mutation(api.shiftBoard.mutations.confirmRecruitment, {
          shopId: target.shopId,
          expectedOrganizationId: ids.organizationId,
          recruitmentId: target.recruitmentId,
          intent: "confirm",
        }),
      ).rejects.toThrow("Not found");

      await t.run(async (ctx) => {
        await ctx.db.patch(target.shopId, { isDeleted: false });
        await seedLegacyShopMembership(ctx, { userId, shopId: target.shopId });
        await ctx.db.delete(memberId);
      });
      await expect(
        actor.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId: target.shopId,
          expectedOrganizationId: ids.organizationId,
          recruitmentId: target.recruitmentId,
          assignments: [],
        }),
      ).rejects.toThrow("Not found");
    });
  });

  describe("saveShiftAssignments", () => {
    beforeEach(() => {
      vi.stubEnv("ANALYTICS_SOURCE_CAPTURE_START_AT", "");
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-20T00:00:00+09:00"));
    });
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.useRealTimers();
    });

    it("未認証の場合エラーをthrow", async () => {
      const t = convexTest(schema, modules);
      const { recruitmentId, shopId } = await setupTestData(t);
      await expect(
        t.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          recruitmentId,
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          assignments: [],
        }),
      ).rejects.toThrow();
    });

    it("他店舗のrecruitmentではNot foundエラー", async () => {
      const t = convexTest(schema, modules);
      const { recruitmentId } = await setupTestData(t);

      // 別のshop+userを作成
      const otherShopId = await t.run(async (ctx) => {
        const { shopId } = await seedManagerShop(ctx, {
          subject: "user_other",
          email: "other@example.com",
          shopName: "他店舗",
        });
        return shopId;
      });

      await expect(
        t.withIdentity({ subject: "user_other" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          recruitmentId,
          shopId: otherShopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, otherShopId),
          assignments: [],
        }),
      ).rejects.toThrow(ConvexError);
    });

    it("自動作成した勤務を含む下書きを保存すると記録を残し、そのあとで手で直して保存しても、自動作成を経た下書きとして返す", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      const asManager = t.withIdentity({ subject: "user_manager" });
      const expectedOrganizationId = await getExpectedOrganizationId(t, shopId);
      const save = (assignments: Array<{ startTime: string; endTime: string }>, includesAutoCreated?: boolean) =>
        asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId,
          recruitmentId,
          assignments: assignments.map((time) => ({ staffId: staffId1, date: "2026-01-20", ...time })),
          ...(includesAutoCreated === undefined ? {} : { includesAutoCreated }),
        });
      const readDraftAutoCreated = async () =>
        (
          await asManager.query(api.shiftBoard.queries.getShiftBoardData, {
            shopId,
            expectedOrganizationId,
            recruitmentId,
            refreshDayKey: "2026-01-20",
          })
        )?.recruitment.draftAutoCreated;

      // 手で入れた下書きだけを保存した間は、自動作成を経ていない。
      await save([{ startTime: "10:00", endTime: "18:00" }]);
      expect(await readDraftAutoCreated()).toBe(false);

      await save([{ startTime: "10:00", endTime: "17:00" }], true);
      expect(await readDraftAutoCreated()).toBe(true);
      expect((await t.run((ctx) => ctx.db.get(recruitmentId)))?.draftAutoCreatedAt).toBe(Date.now());

      // 自動作成したあとで手で直して保存しても、記録は消さない。
      await save([{ startTime: "11:00", endTime: "17:00" }], false);
      expect(await readDraftAutoCreated()).toBe(true);
    });

    it("画面が開いている表示を募集に記録する。表示を送らない保存では、記録を変えない", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      const asManager = t.withIdentity({ subject: "user_manager" });
      const expectedOrganizationId = await getExpectedOrganizationId(t, shopId);
      const save = (isDetailMode?: boolean) =>
        asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId,
          recruitmentId,
          assignments: [{ staffId: staffId1, date: "2026-01-20", startTime: "10:00", endTime: "18:00" }],
          ...(isDetailMode === undefined ? {} : { isDetailMode }),
        });
      const readRecords = () =>
        t.run(async (ctx) => ({
          recruitment: (await ctx.db.get(recruitmentId))?.shiftDetailMode ?? null,
          shop: (await ctx.db.get(shopId))?.shiftDetailMode ?? null,
        }));

      await save(true);
      // 店舗の値は、表示を切り替えたときだけ変える。
      expect(await readRecords()).toEqual({ recruitment: true, shop: null });

      await save(false);
      expect(await readRecords()).toEqual({ recruitment: false, shop: null });

      await save();
      expect(await readRecords()).toEqual({ recruitment: false, shop: null });
    });

    it("正常にシフト割当を保存できる", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      const asManager = t.withIdentity({ subject: "user_manager" });

      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [{ staffId: staffId1, date: "2026-01-20", startTime: "10:00", endTime: "18:00" }],
      });

      const assignments = await t.run(async (ctx) =>
        ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", recruitmentId))
          .collect(),
      );
      expect(assignments).toHaveLength(1);
      expect(assignments[0].staffId).toBe(staffId1);
      expect(assignments[0].startTime).toBe("10:00");
    });

    it("実defaultと省略defaultの完全隣接区間を一件で保存する", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      const positionId = await t.run(async (ctx) =>
        ctx.db.insert("positions", {
          shopId,
          name: "シフト",
          color: "#3b82f6",
          sortOrder: 0,
          isDefault: true,
          isDeleted: false,
        }),
      );

      await t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [
          {
            staffId: staffId1,
            date: "2026-01-20",
            startTime: "10:00",
            endTime: "12:00",
            positionId,
          },
          { staffId: staffId1, date: "2026-01-20", startTime: "12:00", endTime: "18:00" },
        ],
      });

      const assignments = await t.run(async (ctx) =>
        ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", recruitmentId))
          .collect(),
      );
      expect(assignments).toHaveLength(1);
      expect(assignments[0]).toMatchObject({
        staffId: staffId1,
        date: "2026-01-20",
        startTime: "10:00",
        endTime: "18:00",
        positionId,
      });
    });

    it("他店舗positionと省略defaultの隣接入力は全体を副作用なく拒否する", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      const otherPositionId = await t.run(async (ctx) => {
        const other = await seedManagerShop(ctx, {
          subject: "other_position_manager",
          email: "other-position-manager@example.com",
          shopName: "他店舗position",
        });
        return await ctx.db.insert("positions", {
          shopId: other.shopId,
          name: "他店舗position",
          color: "#ef4444",
          sortOrder: 0,
          isDefault: true,
          isDeleted: false,
        });
      });

      await expect(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [
            {
              staffId: staffId1,
              date: "2026-01-20",
              startTime: "10:00",
              endTime: "12:00",
              positionId: otherPositionId,
            },
            { staffId: staffId1, date: "2026-01-20", startTime: "12:00", endTime: "18:00" },
          ],
        }),
      ).rejects.toThrow("Not found");

      const state = await t.run(async (ctx) => ({
        assignments: await ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", recruitmentId))
          .collect(),
        recruitment: await ctx.db.get(recruitmentId),
        ownPositions: await ctx.db
          .query("positions")
          .withIndex("by_shopId_isDeleted", (q) => q.eq("shopId", shopId).eq("isDeleted", false))
          .collect(),
      }));
      expect(state.assignments).toEqual([]);
      expect(state.recruitment?.draftSavedAt).toBeUndefined();
      expect(state.ownPositions).toEqual([]);
    });

    it("別店舗のスタッフと、別店舗の削除済みのポジションを含む保存は拒否し、割当を作らない", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      const other = await t.run(async (ctx) => {
        const seeded = await seedManagerShop(ctx, {
          subject: "other_shop_boundary_manager",
          email: "other-shop-boundary-manager@example.com",
          shopName: "他店舗の境界",
        });
        const staffId = await seedStaff(ctx, {
          shopId: seeded.shopId,
          name: "他店舗のスタッフ",
          email: "other-shop-boundary-staff@example.com",
        });
        // 同じ店舗の削除済みのポジションは、確定していない募集では受け付ける。境界として守るのは、別店舗のポジションを削除済みでも混ぜられないことである。
        const deletedPositionId = await ctx.db.insert("positions", {
          shopId: seeded.shopId,
          name: "他店舗の削除済みのポジション",
          color: "#64748b",
          sortOrder: 1,
          isDefault: false,
          isDeleted: true,
        });
        return { staffId, deletedPositionId };
      });
      const save = async (assignment: { staffId: Id<"staffs">; positionId?: Id<"positions"> }) =>
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [{ ...assignment, date: "2026-01-20", startTime: "10:00", endTime: "18:00" }],
        });

      await expect(save({ staffId: other.staffId })).rejects.toThrowError("Not found");
      await expect(save({ staffId: staffId1, positionId: other.deletedPositionId })).rejects.toThrowError("Not found");

      const state = await t.run(async (ctx) => ({
        assignments: await ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", recruitmentId))
          .collect(),
        recruitment: await ctx.db.get(recruitmentId),
      }));
      expect(state.assignments).toEqual([]);
      expect(state.recruitment?.draftSavedAt).toBeUndefined();
    });

    it("保存済み割当が上限を超える場合は保存も確定も副作用なく拒否する", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      await t.run(async (ctx) => {
        const positionId = await ctx.db.insert("positions", {
          shopId,
          name: "シフト",
          color: "#3b82f6",
          sortOrder: 0,
          isDefault: true,
          isDeleted: false,
        });
        for (let index = 0; index <= SHIFT_ASSIGNMENT_LIMIT; index += 1) {
          await ctx.db.insert("shiftAssignments", {
            recruitmentId,
            staffId: staffId1,
            date: "2026-01-20",
            startTime: "10:00",
            endTime: "11:00",
            positionId,
          });
        }
      });

      await expect(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [],
        }),
      ).rejects.toThrow("保存済みシフト割当が上限を超えています");
      await expect(
        t.run(async (ctx) =>
          ctx.db
            .query("shiftAssignments")
            .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", recruitmentId))
            .collect(),
        ),
      ).resolves.toHaveLength(SHIFT_ASSIGNMENT_LIMIT + 1);

      await expect(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.confirmRecruitment, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
        }),
      ).rejects.toThrow("保存済みシフト割当が上限を超えています");
      const confirmationState = await t.run(async (ctx) => ({
        recruitment: await ctx.db.get(recruitmentId),
        operations: await ctx.db.query("notificationFanoutOperations").collect(),
        jobs: (await ctx.db.system.query("_scheduled_functions").collect()).filter(
          (job) => job.name === CONFIRMATION_EMAIL_JOB,
        ),
      }));
      expect(confirmationState.recruitment?.status).toBe("open");
      expect(confirmationState.operations).toEqual([]);
      expect(confirmationState.jobs).toEqual([]);
    });

    it("入力割当が上限を超える場合は検証境界で副作用なく拒否する", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      const assignments = Array.from({ length: SHIFT_ASSIGNMENT_LIMIT + 1 }, () => ({
        staffId: staffId1,
        date: "2026-01-20",
        startTime: "10:00",
        endTime: "11:00",
      }));

      await expect(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments,
        }),
      ).rejects.toThrow("シフト割当が上限を超えています");
      const state = await t.run(async (ctx) => ({
        assignments: await ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", recruitmentId))
          .collect(),
        recruitment: await ctx.db.get(recruitmentId),
      }));
      expect(state.assignments).toEqual([]);
      expect(state.recruitment?.draftSavedAt).toBeUndefined();
    });

    it("勤務パターンIDつきのシフト割当を保存できる", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      await t.run(async (ctx) => {
        await ctx.db.patch(recruitmentId, {
          submissionPattern: {
            kind: "shiftType",
            options: [
              { id: "morning", name: "早番", startTime: "09:00", endTime: "13:00", sortOrder: 0 },
              { id: "late", name: "遅番", startTime: "17:00", endTime: "21:00", sortOrder: 1 },
            ],
          },
        });
      });

      await t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [
          {
            staffId: staffId1,
            date: "2026-01-20",
            startTime: "09:00",
            endTime: "13:00",
            optionId: "morning",
          },
        ],
      });

      const assignments = await t.run(async (ctx) =>
        ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", recruitmentId))
          .collect(),
      );
      expect(assignments).toHaveLength(1);
      expect(assignments[0].optionId).toBe("morning");
    });

    it("日付選択では完全隣接区間を時間指定として統合しない", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      await t.run(async (ctx) => await ctx.db.patch(recruitmentId, { submissionPattern: { kind: "dateOnly" } }));

      await t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [
          { staffId: staffId1, date: "2026-01-20", startTime: "09:00", endTime: "12:00" },
          { staffId: staffId1, date: "2026-01-20", startTime: "12:00", endTime: "22:00" },
        ],
      });

      await expect(
        t.run(async (ctx) =>
          ctx.db
            .query("shiftAssignments")
            .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", recruitmentId))
            .collect(),
        ),
      ).resolves.toHaveLength(2);
    });

    it("不正な日付・時刻形式のシフト割当は構造化エラーで拒否する", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1, staffId2 } = await setupTestData(t);
      const asManager = t.withIdentity({ subject: "user_manager" });

      await expectValidationIssues(
        asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [{ staffId: staffId1, date: "2026-02-31", startTime: "10:00", endTime: "18:00" }],
        }),
        [{ code: "INVALID_DATE_FORMAT", date: "2026-02-31", staffId: staffId1 }],
      );
      await expectValidationIssues(
        asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [{ staffId: staffId2, date: "2026-01-20", startTime: "bad", endTime: "18:00" }],
        }),
        [{ code: "INVALID_TIME_FORMAT", date: "2026-01-20", staffId: staffId2 }],
      );
    });

    it("パターン選択の募集では勤務パターンIDなしの割当を保存できない", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      await t.run(async (ctx) => {
        await ctx.db.patch(recruitmentId, {
          submissionPattern: {
            kind: "shiftType",
            options: [{ id: "morning", name: "早番", startTime: "09:00", endTime: "13:00", sortOrder: 0 }],
          },
        });
      });

      await expectValidationIssues(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [
            {
              staffId: staffId1,
              date: "2026-01-20",
              startTime: "09:00",
              endTime: "13:00",
            },
          ],
        }),
        [{ code: "SHIFT_TYPE_REQUIRED", date: "2026-01-20", staffId: staffId1 }],
      );
    });

    it("存在しない勤務パターンIDは保存できない", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      await t.run(async (ctx) => {
        await ctx.db.patch(recruitmentId, {
          submissionPattern: {
            kind: "shiftType",
            options: [{ id: "morning", name: "早番", startTime: "09:00", endTime: "13:00", sortOrder: 0 }],
          },
        });
      });

      await expectValidationIssues(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [
            {
              staffId: staffId1,
              date: "2026-01-20",
              startTime: "09:00",
              endTime: "13:00",
              optionId: "late",
            },
          ],
        }),
        [{ code: "SHIFT_TYPE_NOT_FOUND", date: "2026-01-20", staffId: staffId1 }],
      );
    });

    it("勤務パターンIDと時間が一致しない割当は保存できない", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      await t.run(async (ctx) => {
        await ctx.db.patch(recruitmentId, {
          submissionPattern: {
            kind: "shiftType",
            options: [{ id: "morning", name: "早番", startTime: "09:00", endTime: "13:00", sortOrder: 0 }],
          },
        });
      });

      await expectValidationIssues(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [
            {
              staffId: staffId1,
              date: "2026-01-20",
              startTime: "10:00",
              endTime: "14:00",
              optionId: "morning",
            },
          ],
        }),
        [{ code: "SHIFT_TYPE_TIME_MISMATCH", date: "2026-01-20", staffId: staffId1 }],
      );
    });

    it("分つきシフト時間の境界内なら保存できる", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1, staffId2 } = await setupTestData(t);
      await t.run(async (ctx) => {
        await ctx.db.patch(recruitmentId, {
          submissionPattern: { kind: "time", startTime: "05:30", endTime: "22:30" },
        });
      });
      const asManager = t.withIdentity({ subject: "user_manager" });

      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [
          { staffId: staffId1, date: "2026-01-20", startTime: "05:30", endTime: "06:30" },
          { staffId: staffId2, date: "2026-01-20", startTime: "21:30", endTime: "22:30" },
        ],
      });

      const assignments = await t.run(async (ctx) =>
        ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", recruitmentId))
          .collect(),
      );
      expect(assignments).toHaveLength(2);
    });

    it("空のassignmentsで保存できる（全員休み）", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId } = await setupTestData(t);
      const asManager = t.withIdentity({ subject: "user_manager" });

      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [],
      });

      const assignments = await t.run(async (ctx) =>
        ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", recruitmentId))
          .collect(),
      );
      expect(assignments).toHaveLength(0);
      const recruitment = await t.run(async (ctx) => ctx.db.get(recruitmentId));
      expect(recruitment?.draftSavedAt).toBeTypeOf("number");
    });

    it("保存時にdraftSavedAtを更新する", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      const asManager = t.withIdentity({ subject: "user_manager" });

      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [{ staffId: staffId1, date: "2026-01-20", startTime: "10:00", endTime: "18:00" }],
      });

      const recruitment = await t.run(async (ctx) => ctx.db.get(recruitmentId));
      expect(recruitment?.draftSavedAt).toBeTypeOf("number");
    });

    it("過去シフトの下書き保存は拒否し、既存割当を置き換えない", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      const asManager = t.withIdentity({ subject: "user_manager" });

      await t.run(async (ctx) => {
        const recruitment = await ctx.db.get(recruitmentId);
        if (!recruitment) throw new Error("missing recruitment");
        const positionId = await ctx.db.insert("positions", {
          shopId: recruitment.shopId,
          name: "既存ポジション",
          color: "#64748b",
          sortOrder: 0,
          isDefault: true,
          isDeleted: false,
        });
        await ctx.db.patch(recruitmentId, {
          periodStart: "2026-01-10",
          periodEnd: "2026-01-12",
          deadline: "2026-01-09",
        });
        await ctx.db.insert("shiftAssignments", {
          recruitmentId,
          staffId: staffId1,
          date: "2026-01-10",
          startTime: "10:00",
          endTime: "18:00",
          positionId,
        });
      });

      await expect(
        asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [{ staffId: staffId1, date: "2026-01-10", startTime: "11:00", endTime: "19:00" }],
        }),
      ).rejects.toThrow(PAST_SHIFT_SAVE_ERROR);

      const result = await t.run(async (ctx) => {
        const recruitment = await ctx.db.get(recruitmentId);
        const assignments = await ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", recruitmentId))
          .collect();
        return { recruitment, assignments };
      });
      expect(result.recruitment?.draftSavedAt).toBeUndefined();
      expect(result.assignments).toHaveLength(1);
      expect(result.assignments[0].startTime).toBe("10:00");
    });

    it("既存の割当がある場合は全削除して置き換える", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1, staffId2 } = await setupTestData(t);
      const asManager = t.withIdentity({ subject: "user_manager" });

      await t.run(async (ctx) => {
        const recruitment = await ctx.db.get(recruitmentId);
        if (!recruitment) throw new Error("missing recruitment");
        const positionId = await ctx.db.insert("positions", {
          shopId: recruitment.shopId,
          name: "既存ポジション",
          color: "#64748b",
          sortOrder: 0,
          isDefault: true,
          isDeleted: false,
        });
        await ctx.db.insert("shiftAssignments", {
          recruitmentId,
          staffId: staffId1,
          date: "2026-01-20",
          startTime: "10:00",
          endTime: "18:00",
          positionId,
        });
        await ctx.db.insert("shiftAssignments", {
          recruitmentId,
          staffId: staffId2,
          date: "2026-01-20",
          startTime: "11:00",
          endTime: "19:00",
          positionId,
        });
      });

      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [{ staffId: staffId1, date: "2026-01-20", startTime: "09:00", endTime: "17:00" }],
      });

      const assignments = await t.run(async (ctx) =>
        ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", recruitmentId))
          .collect(),
      );
      expect(assignments).toHaveLength(1);
      expect(assignments[0].startTime).toBe("09:00");
    });

    it("同一スタッフ×同一日の時間が重ならない複数割当を保存できる", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);

      await t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [
          { staffId: staffId1, date: "2026-01-20", startTime: "10:00", endTime: "14:00" },
          { staffId: staffId1, date: "2026-01-20", startTime: "15:00", endTime: "18:00" },
        ],
      });

      const assignments = await t.run(async (ctx) =>
        ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId_staffId", (q) => q.eq("recruitmentId", recruitmentId).eq("staffId", staffId1))
          .collect(),
      );
      expect(assignments).toHaveLength(2);
    });

    it("パターン選択の募集では同一スタッフ×同一日の隣接する勤務パターンを保存できる", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      await t.run(async (ctx) => {
        await ctx.db.patch(recruitmentId, {
          submissionPattern: {
            kind: "shiftType",
            options: [
              { id: "early", name: "早番", startTime: "09:00", endTime: "12:00", sortOrder: 0 },
              { id: "late", name: "遅番", startTime: "12:00", endTime: "15:00", sortOrder: 1 },
            ],
          },
        });
      });

      await t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [
          { staffId: staffId1, date: "2026-01-20", startTime: "09:00", endTime: "12:00", optionId: "early" },
          { staffId: staffId1, date: "2026-01-20", startTime: "12:00", endTime: "15:00", optionId: "late" },
        ],
      });

      const assignments = await t.run(async (ctx) =>
        ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId_staffId", (q) => q.eq("recruitmentId", recruitmentId).eq("staffId", staffId1))
          .collect(),
      );
      expect(assignments).toHaveLength(2);
      expect(assignments.map((assignment) => assignment.optionId).sort()).toEqual(["early", "late"]);
    });

    it("パターン選択の募集では同一スタッフ×同一日の重なる別勤務パターンを保存できる", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      await t.run(async (ctx) => {
        await ctx.db.patch(recruitmentId, {
          submissionPattern: {
            kind: "shiftType",
            options: [
              { id: "early", name: "早番", startTime: "10:00", endTime: "15:00", sortOrder: 0 },
              { id: "middle", name: "中番", startTime: "13:00", endTime: "18:00", sortOrder: 1 },
            ],
          },
        });
      });

      await t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [
          { staffId: staffId1, date: "2026-01-20", startTime: "10:00", endTime: "15:00", optionId: "early" },
          { staffId: staffId1, date: "2026-01-20", startTime: "13:00", endTime: "18:00", optionId: "middle" },
        ],
      });

      const assignments = await t.run(async (ctx) =>
        ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId_staffId", (q) => q.eq("recruitmentId", recruitmentId).eq("staffId", staffId1))
          .collect(),
      );
      expect(assignments).toHaveLength(2);
      expect(assignments.map((assignment) => assignment.optionId).sort()).toEqual(["early", "middle"]);
    });

    it("同一スタッフ×同一日の時間が重なる割当でエラー", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);

      await expectValidationIssues(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [
            { staffId: staffId1, date: "2026-01-20", startTime: "10:00", endTime: "15:00" },
            { staffId: staffId1, date: "2026-01-20", startTime: "14:00", endTime: "18:00" },
          ],
        }),
        [{ code: "OVERLAP", date: "2026-01-20", staffId: staffId1 }],
      );
    });

    it("募集期間外の日付でエラー", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);

      await expectValidationIssues(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [{ staffId: staffId1, date: "2026-01-27", startTime: "10:00", endTime: "18:00" }],
        }),
        [{ code: "OUT_OF_PERIOD", date: "2026-01-27", staffId: staffId1 }],
      );
    });

    it("定休日の日付ではシフト割当を保存できない", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t, { shopClosedDates: ["2026-01-21"] });

      await expectValidationIssues(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [{ staffId: staffId1, date: "2026-01-21", startTime: "10:00", endTime: "18:00" }],
        }),
        [{ code: "CLOSED_DAY", date: "2026-01-21", staffId: staffId1 }],
      );
    });

    it("開始時間が終了時間以降でエラー", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);

      await expectValidationIssues(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [{ staffId: staffId1, date: "2026-01-20", startTime: "18:00", endTime: "10:00" }],
        }),
        [{ code: "INVALID_TIME_ORDER", date: "2026-01-20", staffId: staffId1 }],
      );
    });

    it("開始時間と終了時間が同じでエラー", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);

      await expectValidationIssues(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [{ staffId: staffId1, date: "2026-01-20", startTime: "10:00", endTime: "10:00" }],
        }),
        [{ code: "INVALID_TIME_ORDER", date: "2026-01-20", staffId: staffId1 }],
      );
    });

    it("店舗のシフト時間外でエラー", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);

      await expectValidationIssues(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [{ staffId: staffId1, date: "2026-01-20", startTime: "07:00", endTime: "15:00" }],
        }),
        [{ code: "OUT_OF_BOARD_RANGE", date: "2026-01-20", staffId: staffId1 }],
      );
    });

    it("分つきシフト開始時刻より前ならエラー", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      await t.run(async (ctx) => {
        await ctx.db.patch(recruitmentId, {
          submissionPattern: { kind: "time", startTime: "05:30", endTime: "22:30" },
        });
      });

      await expectValidationIssues(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [{ staffId: staffId1, date: "2026-01-20", startTime: "05:00", endTime: "06:30" }],
        }),
        [{ code: "OUT_OF_BOARD_RANGE", date: "2026-01-20", staffId: staffId1 }],
      );
    });

    it("分つきシフト終了時刻より後ならエラー", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      await t.run(async (ctx) => {
        await ctx.db.patch(recruitmentId, {
          submissionPattern: { kind: "time", startTime: "05:30", endTime: "22:30" },
        });
      });

      await expectValidationIssues(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [{ staffId: staffId1, date: "2026-01-20", startTime: "21:30", endTime: "23:00" }],
        }),
        [{ code: "OUT_OF_BOARD_RANGE", date: "2026-01-20", staffId: staffId1 }],
      );
    });

    it("複数の違反がある場合は全issuesをまとめて返す", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1, staffId2 } = await setupTestData(t, {
        shopClosedDates: ["2026-01-21"],
      });

      await expectValidationIssues(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [
            { staffId: staffId1, date: "2026-01-27", startTime: "10:00", endTime: "18:00" },
            { staffId: staffId1, date: "2026-01-21", startTime: "10:00", endTime: "18:00" },
            { staffId: staffId2, date: "2026-01-20", startTime: "07:00", endTime: "15:00" },
          ],
        }),
        [
          { code: "OUT_OF_PERIOD", date: "2026-01-27", staffId: staffId1 },
          { code: "CLOSED_DAY", date: "2026-01-21", staffId: staffId1 },
          { code: "OUT_OF_BOARD_RANGE", date: "2026-01-20", staffId: staffId2 },
        ],
      );
    });

    it("削除済みスタッフでエラー", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId } = await setupTestData(t);

      const deletedStaffId = await t.run(async (ctx) => {
        const shop = await ctx.db.get(shopId);
        if (!shop?.organizationId) throw new Error("canonical shop not found");
        const now = Date.now();
        const organizationPersonId = await ctx.db.insert("organizationPeople", {
          organizationId: shop.organizationId,
          name: "削除済み",
          email: "deleted@example.com",
          emailNormalized: "deleted@example.com",
          status: "removed",
          createdAt: now,
          updatedAt: now,
        });
        return await ctx.db.insert("staffs", {
          shopId,
          organizationId: shop.organizationId,
          organizationPersonId,
          name: "削除済み",
          email: "deleted@example.com",
          emailNormalized: "deleted@example.com",
          excludedFromShift: false,
          isDeleted: true,
        });
      });

      await expect(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [{ staffId: deletedStaffId, date: "2026-01-20", startTime: "10:00", endTime: "18:00" }],
        }),
      ).rejects.toThrow(ConvexError);
    });

    describe("休憩", () => {
      /** 保存された割当を、systemのfieldを除いたdocumentのまま日付順に読む。 */
      async function readStoredAssignments(t: TestConvex<typeof schema>, recruitmentId: Id<"recruitments">) {
        const assignments = await t.run(async (ctx) =>
          ctx.db
            .query("shiftAssignments")
            .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", recruitmentId))
            .collect(),
        );
        return assignments
          .map(({ _id, _creationTime, ...assignment }) => assignment)
          .sort((a, b) => a.date.localeCompare(b.date) || a.staffId.localeCompare(b.staffId));
      }

      async function seedDefaultPosition(t: TestConvex<typeof schema>, shopId: Id<"shops">) {
        return await t.run(async (ctx) =>
          ctx.db.insert("positions", {
            shopId,
            name: "シフト",
            color: "#3b82f6",
            sortOrder: 0,
            isDefault: true,
            isDeleted: false,
          }),
        );
      }

      it("休憩を開始順に並べて保存し、空の休憩は保存しない", async () => {
        const t = convexTest(schema, modules);
        const { shopId, recruitmentId, staffId1, staffId2 } = await setupTestData(t);
        const positionId = await seedDefaultPosition(t, shopId);

        await t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [
            {
              staffId: staffId1,
              date: "2026-01-20",
              startTime: "10:00",
              endTime: "18:00",
              breaks: [
                { startTime: "15:00", endTime: "15:30" },
                { startTime: "12:00", endTime: "13:00" },
              ],
            },
            // 空の休憩は保存しない。
            {
              staffId: staffId2,
              date: "2026-01-21",
              startTime: "09:00",
              endTime: "13:00",
              breaks: [],
            },
          ],
        });

        expect(await readStoredAssignments(t, recruitmentId)).toStrictEqual([
          {
            recruitmentId,
            staffId: staffId1,
            date: "2026-01-20",
            startTime: "10:00",
            endTime: "18:00",
            positionId,
            breaks: [
              { startTime: "12:00", endTime: "13:00" },
              { startTime: "15:00", endTime: "15:30" },
            ],
          },
          { recruitmentId, staffId: staffId2, date: "2026-01-21", startTime: "09:00", endTime: "13:00", positionId },
        ]);
      });

      it("隣接する区間を1件にまとめて保存するときも、休憩を落とさない", async () => {
        const t = convexTest(schema, modules);
        const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
        const positionId = await seedDefaultPosition(t, shopId);

        await t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [
            {
              staffId: staffId1,
              date: "2026-01-20",
              startTime: "14:00",
              endTime: "18:00",
              breaks: [{ startTime: "16:00", endTime: "16:15" }],
            },
            {
              staffId: staffId1,
              date: "2026-01-20",
              startTime: "10:00",
              endTime: "14:00",
              breaks: [{ startTime: "12:00", endTime: "13:00" }],
            },
          ],
        });

        expect(await readStoredAssignments(t, recruitmentId)).toStrictEqual([
          {
            recruitmentId,
            staffId: staffId1,
            date: "2026-01-20",
            startTime: "10:00",
            endTime: "18:00",
            positionId,
            breaks: [
              { startTime: "12:00", endTime: "13:00" },
              { startTime: "16:00", endTime: "16:15" },
            ],
          },
        ]);
      });

      it("確定していない募集では、同じ店舗の削除済みのポジションの勤務を、そのポジションのまま保存する", async () => {
        const t = convexTest(schema, modules);
        const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
        await seedDefaultPosition(t, shopId);
        // シフト表を開いたまま、別の画面でこのポジションを削除した場合に当たる。
        const deletedPositionId = await t.run(async (ctx) =>
          ctx.db.insert("positions", {
            shopId,
            name: "洗い場",
            color: "#c2410c",
            sortOrder: 1,
            isDefault: false,
            isDeleted: true,
          }),
        );

        await t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [
            {
              staffId: staffId1,
              date: "2026-01-20",
              startTime: "10:00",
              endTime: "18:00",
              positionId: deletedPositionId,
            },
          ],
        });

        expect(await readStoredAssignments(t, recruitmentId)).toEqual([
          {
            recruitmentId,
            staffId: staffId1,
            date: "2026-01-20",
            startTime: "10:00",
            endTime: "18:00",
            positionId: deletedPositionId,
          },
        ]);
      });

      it.each([
        { name: "ほかの店舗の削除済みのポジション", isDeleted: true },
        { name: "ほかの店舗の有効なポジション", isDeleted: false },
      ])("$name を含む保存は拒否し、保存済みの割当を置き換えない", async ({ isDeleted }) => {
        const t = convexTest(schema, modules);
        const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
        const positionId = await seedDefaultPosition(t, shopId);
        const otherPositionId = await t.run(async (ctx) => {
          await ctx.db.insert("shiftAssignments", {
            recruitmentId,
            staffId: staffId1,
            date: "2026-01-21",
            startTime: "09:00",
            endTime: "12:00",
            positionId,
          });
          const other = await seedManagerShop(ctx, {
            subject: "deleted_position_other_manager",
            email: "deleted-position-other@example.com",
            shopName: "ほかの店舗",
          });
          return await ctx.db.insert("positions", {
            shopId: other.shopId,
            name: "洗い場",
            color: "#c2410c",
            sortOrder: 0,
            isDefault: false,
            isDeleted,
          });
        });
        const before = await readStoredAssignments(t, recruitmentId);

        await expect(
          t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
            shopId,
            expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
            recruitmentId,
            assignments: [
              {
                staffId: staffId1,
                date: "2026-01-20",
                startTime: "10:00",
                endTime: "18:00",
                positionId: otherPositionId,
              },
            ],
          }),
        ).rejects.toThrowError("Not found");

        expect(await readStoredAssignments(t, recruitmentId)).toEqual(before);
      });

      it("確定した時点の一覧を持つ募集では、一覧にない削除済みのポジションを含む保存を拒否する", async () => {
        const t = convexTest(schema, modules);
        const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
        const positionId = await seedDefaultPosition(t, shopId);
        const deletedPositionId = await t.run(async (ctx) => {
          await ctx.db.patch(recruitmentId, {
            status: "confirmed",
            confirmedAt: 1_000,
            confirmedPositions: [{ positionId, name: "シフト", color: "#3b82f6", isDefault: true }],
          });
          return await ctx.db.insert("positions", {
            shopId,
            name: "洗い場",
            color: "#c2410c",
            sortOrder: 1,
            isDefault: false,
            isDeleted: true,
          });
        });

        await expect(
          t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
            shopId,
            expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
            recruitmentId,
            assignments: [
              {
                staffId: staffId1,
                date: "2026-01-20",
                startTime: "10:00",
                endTime: "18:00",
                positionId: deletedPositionId,
              },
            ],
          }),
        ).rejects.toThrowError("Not found");
      });

      it("休憩が勤務の外に出る保存は構造化エラーで拒否し、保存済みの割当を置き換えない", async () => {
        const t = convexTest(schema, modules);
        const { shopId, recruitmentId, staffId1, staffId2 } = await setupTestData(t);
        const positionId = await seedDefaultPosition(t, shopId);
        await t.run(async (ctx) => {
          await ctx.db.insert("shiftAssignments", {
            recruitmentId,
            staffId: staffId2,
            date: "2026-01-22",
            startTime: "09:00",
            endTime: "13:00",
            positionId,
            breaks: [{ startTime: "11:00", endTime: "11:30" }],
          });
        });
        const readState = () =>
          t.run(async (ctx) => ({
            assignments: await ctx.db.query("shiftAssignments").collect(),
            recruitment: await ctx.db.get(recruitmentId),
            positions: await ctx.db.query("positions").collect(),
          }));
        const before = await readState();

        await expectValidationIssues(
          t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
            shopId,
            expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
            recruitmentId,
            assignments: [
              {
                staffId: staffId1,
                date: "2026-01-20",
                startTime: "10:00",
                endTime: "18:00",
                breaks: [{ startTime: "17:30", endTime: "18:30" }],
              },
              {
                staffId: staffId2,
                date: "2026-01-21",
                startTime: "10:00",
                endTime: "18:00",
                breaks: [{ startTime: "12:00", endTime: "13:00" }],
              },
              {
                staffId: staffId2,
                date: "2026-01-22",
                startTime: "10:00",
                endTime: "18:00",
                breaks: [
                  { startTime: "12:00", endTime: "13:00" },
                  { startTime: "12:30", endTime: "13:30" },
                ],
              },
            ],
          }),
          [
            { code: "BREAK_OUT_OF_SHIFT", date: "2026-01-20", staffId: staffId1 },
            { code: "BREAK_OVERLAP", date: "2026-01-22", staffId: staffId2 },
          ],
        );

        const after = await readState();
        expect(after).toEqual(before);
        expect(after.recruitment).not.toBeNull();
        expect(after.recruitment?.draftSavedAt).toBeUndefined();
      });

      it("パターン選択でも、勤務パターンの時間の外に出る休憩の保存を拒否する", async () => {
        const t = convexTest(schema, modules);
        const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
        await t.run(async (ctx) => {
          await ctx.db.patch(recruitmentId, {
            submissionPattern: {
              kind: "shiftType",
              options: [{ id: "early", name: "早番", startTime: "09:00", endTime: "15:00", sortOrder: 0 }],
            },
          });
        });

        await expectValidationIssues(
          t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
            shopId,
            expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
            recruitmentId,
            assignments: [
              {
                staffId: staffId1,
                date: "2026-01-20",
                startTime: "09:00",
                endTime: "15:00",
                optionId: "early",
                breaks: [{ startTime: "14:30", endTime: "15:30" }],
              },
            ],
          }),
          [{ code: "BREAK_OUT_OF_SHIFT", date: "2026-01-20", staffId: staffId1 }],
        );

        expect(await readStoredAssignments(t, recruitmentId)).toEqual([]);
      });

      it("パターン選択では、受け取った休憩を保存しない", async () => {
        const t = convexTest(schema, modules);
        const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
        const positionId = await seedDefaultPosition(t, shopId);
        await t.run(async (ctx) => {
          await ctx.db.patch(recruitmentId, {
            submissionPattern: {
              kind: "shiftType",
              options: [{ id: "early", name: "早番", startTime: "09:00", endTime: "15:00", sortOrder: 0 }],
            },
          });
        });

        await t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [
            {
              staffId: staffId1,
              date: "2026-01-20",
              startTime: "09:00",
              endTime: "15:00",
              optionId: "early",
              breaks: [{ startTime: "12:00", endTime: "12:45" }],
            },
          ],
        });

        // 休憩の項目を持たない勤務として保存する。
        expect(await readStoredAssignments(t, recruitmentId)).toEqual([
          {
            recruitmentId,
            staffId: staffId1,
            date: "2026-01-20",
            startTime: "09:00",
            endTime: "15:00",
            positionId,
            optionId: "early",
          },
        ]);
      });

      it("日付選択では、受け取った休憩を保存しない", async () => {
        const t = convexTest(schema, modules);
        const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
        const positionId = await seedDefaultPosition(t, shopId);
        await t.run(async (ctx) => await ctx.db.patch(recruitmentId, { submissionPattern: { kind: "dateOnly" } }));

        await t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          assignments: [
            {
              staffId: staffId1,
              date: "2026-01-20",
              startTime: "09:00",
              endTime: "22:00",
              breaks: [{ startTime: "12:00", endTime: "12:45" }],
            },
          ],
        });

        // 休憩の項目を持たない勤務として保存する。
        expect(await readStoredAssignments(t, recruitmentId)).toEqual([
          { recruitmentId, staffId: staffId1, date: "2026-01-20", startTime: "09:00", endTime: "22:00", positionId },
        ]);
      });
    });

    it("確定済みの募集でポジションを省いた勤務は、確定のあとで既定のポジションを入れ替えていても、確定した時点の既定のポジションで保存する", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t);
      const confirmedDefaultId = await t.run(async (ctx) => {
        const insertPosition = (name: string, state: { isDefault: boolean; isDeleted: boolean }) =>
          ctx.db.insert("positions", { shopId, name, color: "#3b82f6", sortOrder: 0, ...state });
        // 確定した時点の既定（ホール）は、確定のあとで削除した。いまの既定は、確定のあとで足したレジである。
        const confirmedDefaultId = await insertPosition("ホール", { isDefault: false, isDeleted: true });
        await insertPosition("レジ", { isDefault: true, isDeleted: false });
        await ctx.db.patch(recruitmentId, {
          status: "confirmed",
          confirmedAt: 1_000,
          confirmedPositions: [{ positionId: confirmedDefaultId, name: "ホール", color: "#3b82f6", isDefault: true }],
        });
        return confirmedDefaultId;
      });

      await t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [{ staffId: staffId1, date: "2026-01-20", startTime: "10:00", endTime: "18:00" }],
      });

      const stored = await t.run(async (ctx) =>
        ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", recruitmentId))
          .collect(),
      );
      // いまの設定の既定（レジ）ではなく、確定した時点の既定（ホール）へ入れる。
      expect(stored.map(({ staffId, date, positionId }) => ({ staffId, date, positionId }))).toEqual([
        { staffId: staffId1, date: "2026-01-20", positionId: confirmedDefaultId },
      ]);
    });
  });

  describe("switchShiftDetailMode", () => {
    beforeEach(() => {
      vi.stubEnv("ANALYTICS_SOURCE_CAPTURE_START_AT", "");
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-20T00:00:00+09:00"));
    });
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.useRealTimers();
    });

    /** 対象の募集と、同じ店舗の別の確定前の募集に、下書きの勤務を1件ずつ用意する。 */
    async function seedDrafts(t: TestConvex<typeof schema>) {
      const data = await setupTestData(t);
      const otherRecruitmentId = await t.run(async (ctx) => {
        const defaultPositionId = await ctx.db.insert("positions", {
          shopId: data.shopId,
          name: "シフト",
          color: "#3b82f6",
          sortOrder: 0,
          isDefault: true,
          isDeleted: false,
        });
        const otherRecruitmentId = await ctx.db.insert("recruitments", {
          shopId: data.shopId,
          periodStart: "2026-02-01",
          periodEnd: "2026-02-07",
          deadline: "2026-01-28",
          shopClosedDates: [],
          status: "open",
          isDeleted: false,
          submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
          draftSavedAt: 1,
        });
        await ctx.db.patch(data.recruitmentId, { draftSavedAt: 1, draftAutoCreatedAt: 1 });
        for (const [recruitmentId, date] of [
          [data.recruitmentId, "2026-01-20"],
          [otherRecruitmentId, "2026-02-02"],
        ] as const) {
          await ctx.db.insert("shiftAssignments", {
            recruitmentId,
            staffId: data.staffId1,
            date,
            startTime: "10:00",
            endTime: "18:00",
            positionId: defaultPositionId,
          });
        }
        return otherRecruitmentId;
      });
      return { ...data, otherRecruitmentId };
    }
    const readState = (t: TestConvex<typeof schema>, ids: Awaited<ReturnType<typeof seedDrafts>>) =>
      t.run(async (ctx) => {
        const assignments = await ctx.db.query("shiftAssignments").collect();
        const recruitment = await ctx.db.get(ids.recruitmentId);
        const shop = await ctx.db.get(ids.shopId);
        return {
          assignmentRecruitmentIds: assignments.map((assignment) => assignment.recruitmentId),
          draftSavedAt: recruitment?.draftSavedAt ?? null,
          draftAutoCreatedAt: recruitment?.draftAutoCreatedAt ?? null,
          recruitmentDetailMode: recruitment?.shiftDetailMode ?? null,
          shiftDetailMode: shop?.shiftDetailMode ?? null,
        };
      });

    it("未認証では拒否し、下書きと店舗の表示を変えない", async () => {
      const t = convexTest(schema, modules);
      const ids = await seedDrafts(t);
      const before = await readState(t, ids);

      await expect(
        t.mutation(api.shiftBoard.mutations.switchShiftDetailMode, {
          recruitmentId: ids.recruitmentId,
          shopId: ids.shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, ids.shopId),
          isDetailMode: true,
        }),
      ).rejects.toThrow();
      expect(await readState(t, ids)).toEqual(before);
    });

    it("他店舗の管理者は、この店舗の募集を切り替えられない", async () => {
      const t = convexTest(schema, modules);
      const ids = await seedDrafts(t);
      const before = await readState(t, ids);
      const otherShopId = await t.run(async (ctx) => {
        const { shopId } = await seedManagerShop(ctx, {
          subject: "user_other",
          email: "other@example.com",
          shopName: "他店舗",
        });
        return shopId;
      });

      await expect(
        t.withIdentity({ subject: "user_other" }).mutation(api.shiftBoard.mutations.switchShiftDetailMode, {
          recruitmentId: ids.recruitmentId,
          shopId: otherShopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, otherShopId),
          isDetailMode: true,
        }),
      ).rejects.toThrow(ConvexError);
      expect(await readState(t, ids)).toEqual(before);
    });

    it("切り替えると、この募集の下書きの勤務と、下書き保存の時刻、自動作成した下書きの記録を消し、選んだ表示を募集と店舗に保存する。ほかの募集の下書きは残す", async () => {
      const t = convexTest(schema, modules);
      const ids = await seedDrafts(t);

      await t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.switchShiftDetailMode, {
        recruitmentId: ids.recruitmentId,
        shopId: ids.shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, ids.shopId),
        isDetailMode: true,
      });

      expect(await readState(t, ids)).toEqual({
        assignmentRecruitmentIds: [ids.otherRecruitmentId],
        draftSavedAt: null,
        draftAutoCreatedAt: null,
        recruitmentDetailMode: true,
        shiftDetailMode: true,
      });
      // ほかの募集には、表示を記録しない。
      expect(
        await t.run(async (ctx) => {
          const other = await ctx.db.get(ids.otherRecruitmentId);
          if (!other) throw new Error("other recruitment fixture was not found");
          return other.shiftDetailMode ?? null;
        }),
      ).toBeNull();

      // シンプルへ戻す切り替えも、選んだ表示として募集と店舗に保存する。
      await t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.switchShiftDetailMode, {
        recruitmentId: ids.recruitmentId,
        shopId: ids.shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, ids.shopId),
        isDetailMode: false,
      });
      const switched = await readState(t, ids);
      expect({ recruitment: switched.recruitmentDetailMode, shop: switched.shiftDetailMode }).toEqual({
        recruitment: false,
        shop: false,
      });
    });

    it("確定済みの募集では拒否し、勤務と店舗の表示を変えない", async () => {
      const t = convexTest(schema, modules);
      const ids = await seedDrafts(t);
      await t.run(async (ctx) => ctx.db.patch(ids.recruitmentId, { status: "confirmed", confirmedAt: 2 }));
      const before = await readState(t, ids);

      await expect(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.switchShiftDetailMode, {
          recruitmentId: ids.recruitmentId,
          shopId: ids.shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, ids.shopId),
          isDetailMode: true,
        }),
      ).rejects.toThrow("確定済みのシフトでは、表示を切り替えられません");
      expect(await readState(t, ids)).toEqual(before);
    });

    it("期間が終わった募集では拒否し、下書きの勤務と、募集と店舗の表示を変えない", async () => {
      const t = convexTest(schema, modules);
      const ids = await seedDrafts(t);
      const before = await readState(t, ids);
      // 募集期間（2026-01-20〜26）が終わった翌日に切り替える。
      vi.setSystemTime(new Date("2026-01-27T00:00:00+09:00"));

      await expect(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.switchShiftDetailMode, {
          recruitmentId: ids.recruitmentId,
          shopId: ids.shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, ids.shopId),
          isDetailMode: true,
        }),
      ).rejects.toThrow("過去のシフトでは、表示を切り替えられません");
      expect(before.assignmentRecruitmentIds).toHaveLength(2);
      expect(await readState(t, ids)).toEqual(before);
    });

    it("募集条件が変わった旧画面からは切り替えず、下書きと店舗の表示を変えない。最新版だけ受け付ける", async () => {
      const t = convexTest(schema, modules);
      const ids = await seedDrafts(t);
      await t.run(async (ctx) => ctx.db.patch(ids.recruitmentId, { editVersion: 2 }));
      const before = await readState(t, ids);
      const expectedOrganizationId = await getExpectedOrganizationId(t, ids.shopId);
      const switchWith = (expectedEditVersion?: number) =>
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.switchShiftDetailMode, {
          recruitmentId: ids.recruitmentId,
          shopId: ids.shopId,
          expectedOrganizationId,
          expectedEditVersion,
          isDetailMode: true,
        });

      for (const version of [undefined, 0, 1]) {
        await expect(switchWith(version)).rejects.toThrow("RECRUITMENT_CHANGED");
      }
      expect(await readState(t, ids)).toEqual(before);

      await switchWith(2);
      expect(await readState(t, ids)).toEqual({
        assignmentRecruitmentIds: [ids.otherRecruitmentId],
        draftSavedAt: null,
        draftAutoCreatedAt: null,
        recruitmentDetailMode: true,
        shiftDetailMode: true,
      });
    });

    it("削除済みの募集では拒否し、残っている勤務と店舗の表示を変えない", async () => {
      const t = convexTest(schema, modules);
      const ids = await seedDrafts(t);
      await t.run(async (ctx) => ctx.db.patch(ids.recruitmentId, { isDeleted: true }));
      const before = await readState(t, ids);

      await expect(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.switchShiftDetailMode, {
          recruitmentId: ids.recruitmentId,
          shopId: ids.shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, ids.shopId),
          isDetailMode: true,
        }),
      ).rejects.toThrow("Not found");
      expect(await readState(t, ids)).toEqual(before);
    });

    it("下書きの勤務が上限を超える募集では拒否し、勤務を1件も消さず、店舗の表示も変えない", async () => {
      const t = convexTest(schema, modules);
      const ids = await seedDrafts(t);
      await t.run(async (ctx) => {
        const [seeded] = await ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", ids.recruitmentId))
          .take(1);
        if (!seeded) throw new Error("draft assignment fixture was not found");
        // seedDraftsが置いた1件と合わせて、上限を1件超える件数にする。
        for (let index = 0; index < SHIFT_ASSIGNMENT_LIMIT; index += 1) {
          await ctx.db.insert("shiftAssignments", {
            recruitmentId: ids.recruitmentId,
            staffId: ids.staffId1,
            date: "2026-01-20",
            startTime: "10:00",
            endTime: "18:00",
            positionId: seeded.positionId,
          });
        }
      });
      const before = await readState(t, ids);

      await expect(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.switchShiftDetailMode, {
          recruitmentId: ids.recruitmentId,
          shopId: ids.shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, ids.shopId),
          isDetailMode: true,
        }),
      ).rejects.toThrow("保存済みシフト割当が上限を超えています");
      expect(before.assignmentRecruitmentIds).toHaveLength(SHIFT_ASSIGNMENT_LIMIT + 2);
      expect(await readState(t, ids)).toEqual(before);
    });
  });

  describe("setShiftStaffSortMode", () => {
    /** 下書きの勤務を1件持つ募集を用意する。並び替えの保存が、勤務と下書きに触れないことを確かめるために使う。 */
    async function seedDraft(t: TestConvex<typeof schema>) {
      const data = await setupTestData(t);
      await t.run(async (ctx) => {
        const positionId = await ctx.db.insert("positions", {
          shopId: data.shopId,
          name: "シフト",
          color: "#3b82f6",
          sortOrder: 0,
          isDefault: true,
          isDeleted: false,
        });
        await ctx.db.patch(data.recruitmentId, { draftSavedAt: 1 });
        await ctx.db.insert("shiftAssignments", {
          recruitmentId: data.recruitmentId,
          staffId: data.staffId1,
          date: "2026-01-20",
          startTime: "10:00",
          endTime: "18:00",
          positionId,
        });
      });
      return data;
    }
    const readState = (t: TestConvex<typeof schema>, ids: Awaited<ReturnType<typeof seedDraft>>) =>
      t.run(async (ctx) => {
        const assignments = await ctx.db.query("shiftAssignments").collect();
        const recruitment = await ctx.db.get(ids.recruitmentId);
        const shop = await ctx.db.get(ids.shopId);
        return {
          assignmentCount: assignments.length,
          draftSavedAt: recruitment?.draftSavedAt ?? null,
          shiftStaffSortMode: shop?.shiftStaffSortMode ?? null,
        };
      });

    it("未認証では拒否し、店舗の並び替えを変えない", async () => {
      const t = convexTest(schema, modules);
      const ids = await seedDraft(t);
      const before = await readState(t, ids);

      await expect(
        t.mutation(api.shiftBoard.mutations.setShiftStaffSortMode, {
          shopId: ids.shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, ids.shopId),
          mode: "workTime",
        }),
      ).rejects.toThrow();
      expect(await readState(t, ids)).toEqual(before);
    });

    it("他店舗の管理者は、この店舗の並び替えを変えられない", async () => {
      const t = convexTest(schema, modules);
      const ids = await seedDraft(t);
      const before = await readState(t, ids);
      await t.run(async (ctx) => {
        await seedManagerShop(ctx, { subject: "user_other", email: "other@example.com", shopName: "他店舗" });
      });

      await expect(
        t.withIdentity({ subject: "user_other" }).mutation(api.shiftBoard.mutations.setShiftStaffSortMode, {
          shopId: ids.shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, ids.shopId),
          mode: "workTime",
        }),
      ).rejects.toThrow(ConvexError);
      expect(await readState(t, ids)).toEqual(before);
    });

    it("管理者が選んだ並び替えを店舗に保存し、勤務と下書きには触れない", async () => {
      const t = convexTest(schema, modules);
      const ids = await seedDraft(t);
      const setMode = async (mode: "fixed" | "workTime") =>
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.setShiftStaffSortMode, {
          shopId: ids.shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, ids.shopId),
          mode,
        });

      await setMode("workTime");
      expect(await readState(t, ids)).toEqual({ assignmentCount: 1, draftSavedAt: 1, shiftStaffSortMode: "workTime" });

      await setMode("fixed");
      expect(await readState(t, ids)).toEqual({ assignmentCount: 1, draftSavedAt: 1, shiftStaffSortMode: "fixed" });
    });
  });

  describe("confirmRecruitment", () => {
    // scheduler.runAfter(0, ...) による "use node" アクションがテスト環境で
    // トランザクション外書き込みエラーを起こすため、タイマーを止めて実行を抑制する
    beforeEach(() => {
      vi.stubEnv("ANALYTICS_SOURCE_CAPTURE_START_AT", "");
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-20T00:00:00+09:00"));
    });
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.useRealTimers();
    });

    it("未認証の場合エラーをthrow", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId } = await setupTestData(t);
      await expect(
        t.mutation(api.shiftBoard.mutations.confirmRecruitment, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
        }),
      ).rejects.toThrow();
    });

    it("正常にステータスとconfirmedAtを更新する", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId } = await setupTestData(t);

      await t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.confirmRecruitment, {
        recruitmentId,
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
      });

      const recruitment = await t.run(async (ctx) => ctx.db.get(recruitmentId));
      expect(recruitment?.status).toBe("confirmed");
      expect(recruitment?.confirmedAt).toBeTypeOf("number");
      const scheduled = await t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").collect());
      expect(scheduled.filter((job) => job.name === "notification/actions:sendShiftConfirmationEmails")).toHaveLength(
        1,
      );
      expect(scheduled[0].args[0]?.isResend).toBe(false);
    });

    it("過去シフトの確定通知は拒否し、通知予約しない", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId } = await setupTestData(t);

      await t.run(async (ctx) => {
        await ctx.db.patch(recruitmentId, {
          periodStart: "2026-01-10",
          periodEnd: "2026-01-12",
          deadline: "2026-01-09",
        });
      });

      await expect(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.confirmRecruitment, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
        }),
      ).rejects.toThrow(PAST_SHIFT_NOTIFY_ERROR);

      const recruitment = await t.run(async (ctx) => ctx.db.get(recruitmentId));
      const scheduled = await t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").collect());
      expect(recruitment?.status).toBe("open");
      expect(recruitment?.confirmedAt).toBeUndefined();
      expect(scheduled.filter((job) => job.name === CONFIRMATION_EMAIL_JOB)).toHaveLength(0);
    });

    it("確定済み募集へのconfirm intentは通知を増やさない", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId } = await setupTestData(t);
      const asManager = t.withIdentity({ subject: "user_manager" });

      await asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        recruitmentId,
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
      });
      await asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        recruitmentId,
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        intent: "confirm",
      });

      const scheduled = await t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").collect());
      expect(scheduled.filter((job) => job.name === "notification/actions:sendShiftConfirmationEmails")).toHaveLength(
        1,
      );
    });

    it("確定済み募集へのresend intentは再通知として予約する", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId } = await setupTestData(t);
      const asManager = t.withIdentity({ subject: "user_manager" });

      await asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        recruitmentId,
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
      });
      await asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        recruitmentId,
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        intent: "resend",
      });

      const scheduled = await t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").collect());
      const confirmationJobs = scheduled.filter(
        (job) => job.name === "notification/actions:sendShiftConfirmationEmails",
      );
      expect(confirmationJobs).toHaveLength(2);
      expect(confirmationJobs.map((job) => job.args[0]?.isResend)).toEqual([false, true]);

      const analyticsDays = await t.run(async (ctx) =>
        ctx.db
          .query("analyticsShopDays")
          .withIndex("by_shopId_and_date", (q) => q.eq("shopId", shopId))
          .collect(),
      );
      expect(
        analyticsDays.map(({ registered, submitted, confirmed }) => ({ registered, submitted, confirmed })),
      ).toEqual([{ registered: false, submitted: false, confirmed: true }]);
    });

    it("再通知は前回通知時点から変更されたスタッフだけを対象にする", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1, staffId2 } = await setupTestData(t);
      const asManager = t.withIdentity({ subject: "user_manager" });

      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [
          { staffId: staffId1, date: "2026-01-20", startTime: "10:00", endTime: "18:00" },
          { staffId: staffId2, date: "2026-01-20", startTime: "12:00", endTime: "20:00" },
        ],
      });
      await asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        recruitmentId,
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
      });
      await seedCurrentConfirmationSnapshots(t, recruitmentId, [staffId1, staffId2]);
      await seedConfirmationEmailOutboxes(t, recruitmentId, [staffId1, staffId2], "sent");

      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [
          { staffId: staffId1, date: "2026-01-20", startTime: "11:00", endTime: "18:00" },
          { staffId: staffId2, date: "2026-01-20", startTime: "12:00", endTime: "20:00" },
        ],
      });
      const result = await asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        intent: "resend",
      });

      const scheduled = await t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").collect());
      const resendJob = scheduled
        .filter((job) => job.name === "notification/actions:sendShiftConfirmationEmails")
        .find((job) => job.args[0]?.isResend);
      expect(result).toEqual({ status: "scheduled", notifiedStaffCount: 1 });
      expect(resendJob?.args[0]?.targetStaffIds).toEqual([staffId1]);
      expect(resendJob?.args[0]?.notificationRunId).toBeTypeOf("number");
    });

    it("前回Outboxが未送信または未作成なら次の再通知へ引き継ぎ、処理中なら再確定を止める", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1, staffId2 } = await setupTestData(t);
      const asManager = t.withIdentity({ subject: "user_manager" });

      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [
          { staffId: staffId1, date: "2026-01-20", startTime: "10:00", endTime: "18:00" },
          { staffId: staffId2, date: "2026-01-20", startTime: "12:00", endTime: "20:00" },
        ],
      });
      await asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        recruitmentId,
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
      });
      await seedCurrentConfirmationSnapshots(t, recruitmentId, [staffId1, staffId2]);
      await seedConfirmationEmailOutboxes(t, recruitmentId, [staffId1, staffId2], "pending");

      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [
          { staffId: staffId1, date: "2026-01-20", startTime: "11:00", endTime: "18:00" },
          { staffId: staffId2, date: "2026-01-20", startTime: "12:00", endTime: "20:00" },
        ],
      });
      const result = await asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        intent: "resend",
      });
      const firstResendOperation = await t.run(async (ctx) => {
        const recruitment = await ctx.db.get(recruitmentId);
        const operationKey = recruitment?.lastConfirmationNotificationOperationKey;
        if (!operationKey) return null;
        return await ctx.db
          .query("notificationFanoutOperations")
          .withIndex("by_operationKey", (q) => q.eq("operationKey", operationKey))
          .unique();
      });

      expect(result).toEqual({ status: "scheduled", notifiedStaffCount: 2 });
      expect(firstResendOperation?.targetStaffIds.toSorted()).toEqual([staffId1, staffId2].toSorted());

      // 直前actionがまだOutboxを作っていなくても、さらに新しいoperationから対象を落とさない。
      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [
          { staffId: staffId1, date: "2026-01-20", startTime: "12:00", endTime: "18:00" },
          { staffId: staffId2, date: "2026-01-20", startTime: "12:00", endTime: "20:00" },
        ],
      });
      const chainedResult = await asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        intent: "resend",
      });
      const latestOperation = await t.run(async (ctx) => {
        const recruitment = await ctx.db.get(recruitmentId);
        const operationKey = recruitment?.lastConfirmationNotificationOperationKey;
        if (!operationKey) return null;
        return await ctx.db
          .query("notificationFanoutOperations")
          .withIndex("by_operationKey", (q) => q.eq("operationKey", operationKey))
          .unique();
      });

      expect(chainedResult).toEqual({ status: "scheduled", notifiedStaffCount: 2 });
      expect(latestOperation?.operationKey).not.toBe(firstResendOperation?.operationKey);
      expect(latestOperation?.targetStaffIds.toSorted()).toEqual([staffId1, staffId2].toSorted());

      // provider呼び出し中のOutboxを新operationで追い越すと二重送信になり得るため、一時的に拒否する。
      if (!latestOperation) throw new Error("latest confirmation operation was not created");
      const [processingOutboxId] = await seedConfirmationEmailOutboxes(t, recruitmentId, [staffId1], "processing");
      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [
          { staffId: staffId1, date: "2026-01-20", startTime: "13:00", endTime: "18:00" },
          { staffId: staffId2, date: "2026-01-20", startTime: "12:00", endTime: "20:00" },
        ],
      });

      await expect(
        asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          intent: "resend",
        }),
      ).rejects.toThrow("前回の確定シフト通知を送信中です");
      const stateAfterBlockedResend = await t.run(async (ctx) => ({
        recruitment: await ctx.db.get(recruitmentId),
        jobs: (await ctx.db.system.query("_scheduled_functions").collect()).filter(
          (job) => job.name === CONFIRMATION_EMAIL_JOB,
        ),
      }));
      expect(stateAfterBlockedResend.recruitment?.lastConfirmationNotificationOperationKey).toBe(
        latestOperation.operationKey,
      );
      expect(stateAfterBlockedResend.jobs).toHaveLength(3);

      // LINE失敗後のfallbackメールもprovider呼び出し中なら、同じ境界で再確定を止める。
      if (!processingOutboxId) throw new Error("processing confirmation outbox was not created");
      await t.run(async (ctx) => {
        const now = Date.now();
        await ctx.db.patch(processingOutboxId, {
          status: "failed",
          processingStartedAt: undefined,
          failedAt: now,
          terminalAt: now,
          updatedAt: now,
        });
      });
      await seedLineConfirmationWithFallback(t, recruitmentId, staffId2, "processing");

      await expect(
        asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          intent: "resend",
        }),
      ).rejects.toThrow("前回の確定シフト通知を送信中です");
      const jobsAfterFallbackBlockedResend = await t.run(async (ctx) =>
        (await ctx.db.system.query("_scheduled_functions").collect()).filter(
          (job) => job.name === CONFIRMATION_EMAIL_JOB,
        ),
      );
      expect(jobsAfterFallbackBlockedResend).toHaveLength(3);
    });

    it("異なるmanager・requestId・時刻でも同じsemantic再送を一つのdurable operationへ収束させる", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1, staffId2 } = await setupTestData(t);
      await t.run(async (ctx) => {
        const secondManagerUserId = await seedUser(ctx, "user_manager_second", "manager-second@example.com");
        await seedOrganizationMembership(ctx, { userId: secondManagerUserId, shopId });
      });
      const firstManager = t.withIdentity({ subject: "user_manager" });
      const secondManager = t.withIdentity({ subject: "user_manager_second" });

      await firstManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [{ staffId: staffId1, date: "2026-01-20", startTime: "10:00", endTime: "18:00" }],
      });
      await firstManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        intent: "confirm",
        requestId: "confirmation-client-first",
      });
      const confirmedOperation = await t.run(async (ctx) => await ctx.db.get(recruitmentId));
      await seedCurrentConfirmationSnapshots(t, recruitmentId, [staffId1, staffId2]);
      await seedConfirmationEmailOutboxes(t, recruitmentId, [staffId1, staffId2], "sent");

      await firstManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [{ staffId: staffId1, date: "2026-01-20", startTime: "11:00", endTime: "18:00" }],
      });
      vi.setSystemTime(new Date("2026-01-20T01:00:00+09:00"));
      const first = await firstManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        intent: "resend",
        requestId: "resend-client-first",
      });
      const afterFirst = await t.run(async (ctx) => await ctx.db.get(recruitmentId));

      vi.setSystemTime(new Date("2026-01-20T02:00:00+09:00"));
      const duplicate = await secondManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        intent: "resend",
        requestId: "resend-client-second",
      });
      const afterDuplicate = await t.run(async (ctx) => await ctx.db.get(recruitmentId));
      const jobsAfterDuplicate = await t.run(async (ctx) =>
        (await ctx.db.system.query("_scheduled_functions").collect()).filter(
          (job) => job.name === CONFIRMATION_EMAIL_JOB && job.args[0]?.isResend,
        ),
      );

      expect(first).toEqual({ status: "scheduled", notifiedStaffCount: 1 });
      expect(duplicate).toEqual({ status: "no_changes", notifiedStaffCount: 0 });
      expect(jobsAfterDuplicate).toHaveLength(1);
      expect(afterFirst?.lastConfirmationNotificationOperationKey).not.toBe(
        confirmedOperation?.lastConfirmationNotificationOperationKey,
      );
      expect(afterDuplicate?.lastConfirmationNotificationOperationKey).toBe(
        afterFirst?.lastConfirmationNotificationOperationKey,
      );
      expect(afterDuplicate?.lastConfirmationNotificationRunId).toBe(afterFirst?.lastConfirmationNotificationRunId);
      expect(afterDuplicate?.confirmedAt).toBe(afterFirst?.confirmedAt);

      await firstManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [
          { staffId: staffId1, date: "2026-01-20", startTime: "11:00", endTime: "18:00" },
          { staffId: staffId2, date: "2026-01-20", startTime: "12:00", endTime: "18:00" },
        ],
      });
      const changedTarget = await secondManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        intent: "resend",
        requestId: "resend-client-target-changed",
      });
      const afterTargetChange = await t.run(async (ctx) => await ctx.db.get(recruitmentId));
      expect(changedTarget).toEqual({ status: "scheduled", notifiedStaffCount: 2 });
      expect(afterTargetChange?.lastConfirmationNotificationOperationKey).not.toBe(
        afterFirst?.lastConfirmationNotificationOperationKey,
      );

      await t.run(async (ctx) => await ctx.db.patch(shopId, { name: "通知文面変更後の店舗" }));
      const changedMessage = await firstManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        intent: "resend",
        requestId: "resend-client-message-changed",
      });
      const finalState = await t.run(async (ctx) => {
        const recruitment = await ctx.db.get(recruitmentId);
        const jobs = (await ctx.db.system.query("_scheduled_functions").collect()).filter(
          (job) => job.name === CONFIRMATION_EMAIL_JOB && job.args[0]?.isResend,
        );
        return { recruitment, jobs };
      });
      expect(changedMessage).toEqual({ status: "scheduled", notifiedStaffCount: 2 });
      expect(finalState.recruitment?.lastConfirmationNotificationOperationKey).not.toBe(
        afterTargetChange?.lastConfirmationNotificationOperationKey,
      );
      expect(finalState.jobs).toHaveLength(3);
      expect(finalState.jobs.map((job) => job.args[0]?.notificationRunId)).toEqual([2, 3, 4]);
    });

    it("旧形式のキーで受付済みの変更通知をもう一度押しても、予約を増やさない", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId } = await setupTestData(t);
      const manager = t.withIdentity({ subject: "user_manager" });
      const args = { shopId, recruitmentId, expectedOrganizationId: await getExpectedOrganizationId(t, shopId) };
      await manager.mutation(api.shiftBoard.mutations.confirmRecruitment, args);
      const resend = () => manager.mutation(api.shiftBoard.mutations.confirmRecruitment, { ...args, intent: "resend" });
      await resend();

      // 旧版では、実行番号を含まない内容のハッシュだけを募集と配信処理に保存していた。
      const legacyKey = await t.run(async (ctx) => {
        const operation = await ctx.db
          .query("notificationFanoutOperations")
          .withIndex("by_recruitmentId_status", (q) => q.eq("recruitmentId", recruitmentId).eq("status", "pending"))
          .unique();
        if (!operation) throw new Error("変更通知が予約されていません");
        const key = operation.operationKey.replace(/^shift\.confirmation:v2:2:/, "");
        await ctx.db.patch(operation._id, { operationKey: key });
        await ctx.db.patch(recruitmentId, { lastConfirmationNotificationOperationKey: key });
        return key;
      });
      expect(legacyKey).toMatch(/^[0-9a-f]{64}$/);
      await expect(resend()).resolves.toEqual({ status: "no_changes", notifiedStaffCount: 0 });
      const recruitment = await t.run((ctx) => ctx.db.get(recruitmentId));
      expect(recruitment).toMatchObject({
        lastConfirmationNotificationOperationKey: legacyKey,
        lastConfirmationNotificationRunId: 2,
      });
      const jobs = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
      expect(jobs.filter((job) => job.name === CONFIRMATION_EMAIL_JOB && job.args[0]?.isResend)).toHaveLength(1);
    });

    it("新しい通知の実行番号が過去の処理と衝突したら、確定を取り消して予約を増やさない", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId } = await setupTestData(t);
      const manager = t.withIdentity({ subject: "user_manager" });
      const args = { shopId, recruitmentId, expectedOrganizationId: await getExpectedOrganizationId(t, shopId) };
      const confirm = () => manager.mutation(api.shiftBoard.mutations.confirmRecruitment, args);
      const original = await t.run((ctx) => ctx.db.get(recruitmentId));
      if (!original) throw new Error("募集がありません");
      await confirm();
      // 募集の記録だけが確定前に戻り、同じ番号の配信処理がすでに存在する状態を作る。
      await t.run((ctx) => ctx.db.replace(recruitmentId, original));
      await expect(confirm()).rejects.toThrowError("通知処理を開始できません");
      expect(await t.run((ctx) => ctx.db.get(recruitmentId))).toEqual(original);
      const jobs = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
      expect(jobs.filter((job) => job.name === CONFIRMATION_EMAIL_JOB)).toHaveLength(1);
    });

    it("再通知で変更対象がいない場合は通知を予約しない", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1, staffId2 } = await setupTestData(t);
      const asManager = t.withIdentity({ subject: "user_manager" });

      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [{ staffId: staffId1, date: "2026-01-20", startTime: "10:00", endTime: "18:00" }],
      });
      await asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        recruitmentId,
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
      });
      await seedCurrentConfirmationSnapshots(t, recruitmentId, [staffId1, staffId2]);
      await seedConfirmationEmailOutboxes(t, recruitmentId, [staffId1], "sent");
      await seedLineConfirmationWithFallback(t, recruitmentId, staffId2, "sent");

      const result = await asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        intent: "resend",
      });

      const scheduled = await t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").collect());
      const confirmationJobs = scheduled.filter(
        (job) => job.name === "notification/actions:sendShiftConfirmationEmails",
      );
      expect(result).toEqual({ status: "no_changes", notifiedStaffCount: 0 });
      expect(confirmationJobs).toHaveLength(1);
    });

    it("完了済みresendのcurrent snapshotが正しくOutboxがpendingなら補助再送を作らない", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1, staffId2 } = await setupTestData(t);
      const asManager = t.withIdentity({ subject: "user_manager" });

      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [{ staffId: staffId1, date: "2026-01-20", startTime: "10:00", endTime: "18:00" }],
      });
      await asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        recruitmentId,
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
      });
      await seedCurrentConfirmationSnapshots(t, recruitmentId, [staffId1, staffId2]);
      await seedConfirmationEmailOutboxes(t, recruitmentId, [staffId1], "sent");
      await seedLineConfirmationWithFallback(t, recruitmentId, staffId2, "sent");

      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [{ staffId: staffId1, date: "2026-01-20", startTime: "11:00", endTime: "18:00" }],
      });
      await expect(
        asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          intent: "resend",
        }),
      ).resolves.toEqual({ status: "scheduled", notifiedStaffCount: 1 });

      await t.run(async (ctx) => {
        const snapshots = await Promise.all(
          [staffId1, staffId2].map((staffId) =>
            ctx.db
              .query("shiftConfirmationSnapshots")
              .withIndex("by_recruitmentId_staffId", (q) => q.eq("recruitmentId", recruitmentId).eq("staffId", staffId))
              .unique(),
          ),
        );
        await Promise.all(snapshots.flatMap((snapshot) => (snapshot ? [ctx.db.delete(snapshot._id)] : [])));
      });
      await seedCurrentConfirmationSnapshots(t, recruitmentId, [staffId1, staffId2]);
      await seedConfirmationEmailOutboxes(t, recruitmentId, [staffId1], "pending");
      const completedResendOperation = await t.run(async (ctx) => {
        const recruitment = await ctx.db.get(recruitmentId);
        const operationKey = recruitment?.lastConfirmationNotificationOperationKey;
        if (!operationKey) throw new Error("completed resend operation key was not recorded");
        const operation = await ctx.db
          .query("notificationFanoutOperations")
          .withIndex("by_operationKey", (q) => q.eq("operationKey", operationKey))
          .unique();
        if (!operation) throw new Error("completed resend operation was not created");
        await ctx.db.patch(operation._id, {
          status: "completed",
          cursor: operation.targetStaffIds.length,
          completedAt: Date.now(),
          updatedAt: Date.now(),
          scheduledFunctionId: undefined,
        });
        return operation;
      });

      await expect(
        asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          intent: "resend",
        }),
      ).resolves.toEqual({ status: "no_changes", notifiedStaffCount: 0 });

      const supplementalState = await t.run(async (ctx) => {
        const operations = (await ctx.db.query("notificationFanoutOperations").collect()).filter(
          (operation) => operation.supersedesActiveOperations === false,
        );
        const operationIds = new Set(operations.map((operation) => operation._id));
        const jobs = (await ctx.db.system.query("_scheduled_functions").collect()).filter((job) =>
          operationIds.has(job.args[0]?.fanoutOperationId),
        );
        return { operations, jobs };
      });
      expect(completedResendOperation.purpose).toBe("confirmation_resend");
      expect(supplementalState).toEqual({ operations: [], jobs: [] });
    });

    it("旧split snapshotは意味比較し、壊れたsignatureは再通知対象にする", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1, staffId2 } = await setupTestData(t);
      const asManager = t.withIdentity({ subject: "user_manager" });

      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [{ staffId: staffId1, date: "2026-01-20", startTime: "10:00", endTime: "18:00" }],
      });
      await asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        recruitmentId,
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
      });
      await seedCurrentConfirmationSnapshots(t, recruitmentId, [staffId1, staffId2]);
      await seedConfirmationEmailOutboxes(t, recruitmentId, [staffId1], "sent");
      await seedLineConfirmationWithFallback(t, recruitmentId, staffId2, "sent");

      const snapshotId = await t.run(async (ctx) => {
        const assignment = await ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId_staffId", (q) => q.eq("recruitmentId", recruitmentId).eq("staffId", staffId1))
          .unique();
        const snapshot = await ctx.db
          .query("shiftConfirmationSnapshots")
          .withIndex("by_recruitmentId_staffId", (q) => q.eq("recruitmentId", recruitmentId).eq("staffId", staffId1))
          .unique();
        if (!assignment || !snapshot) throw new Error("snapshot fixture was not created");
        const legacyAssignments = [
          {
            date: assignment.date,
            startTime: "10:00",
            endTime: "12:00",
            positionId: assignment.positionId,
          },
          {
            date: assignment.date,
            startTime: "12:00",
            endTime: "18:00",
            positionId: assignment.positionId,
          },
        ];
        await ctx.db.patch(snapshot._id, {
          assignments: legacyAssignments,
          signature: buildConfirmationSnapshotSignature(legacyAssignments),
        });
        return snapshot._id;
      });

      await expect(
        asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          intent: "resend",
        }),
      ).resolves.toEqual({ status: "no_changes", notifiedStaffCount: 0 });

      await t.run(async (ctx) => await ctx.db.patch(snapshotId, { signature: "broken-signature" }));
      await expect(
        asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          intent: "resend",
        }),
      ).resolves.toEqual({ status: "scheduled", notifiedStaffCount: 1 });
      const resendTargets = await t.run(async (ctx) =>
        (await ctx.db.system.query("_scheduled_functions").collect())
          .filter((job) => job.name === CONFIRMATION_EMAIL_JOB && job.args[0]?.isResend)
          .map((job) => job.args[0]?.targetStaffIds),
      );
      expect(resendTargets).toEqual([[staffId1]]);

      await seedConfirmationEmailOutboxes(t, recruitmentId, [staffId1], "sent");
      const completedResend = await t.run(async (ctx) => {
        const recruitment = await ctx.db.get(recruitmentId);
        const assignment = await ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId_staffId", (q) => q.eq("recruitmentId", recruitmentId).eq("staffId", staffId1))
          .unique();
        const snapshot = await ctx.db.get(snapshotId);
        const operationKey = recruitment?.lastConfirmationNotificationOperationKey;
        const operation = operationKey
          ? await ctx.db
              .query("notificationFanoutOperations")
              .withIndex("by_operationKey", (q) => q.eq("operationKey", operationKey))
              .unique()
          : null;
        if (!recruitment || !assignment || !snapshot || !operation) {
          throw new Error("completed resend fixture was not created");
        }
        const canonicalAssignments = [
          {
            date: assignment.date,
            startTime: assignment.startTime,
            endTime: assignment.endTime,
            positionId: assignment.positionId,
          },
        ];
        await ctx.db.patch(snapshot._id, {
          assignments: canonicalAssignments,
          signature: buildConfirmationSnapshotSignature(canonicalAssignments),
        });
        await ctx.db.patch(operation._id, {
          status: "completed",
          cursor: operation.targetStaffIds.length,
          completedAt: Date.now(),
          updatedAt: Date.now(),
          scheduledFunctionId: undefined,
        });
        return { operationId: operation._id, operationKey: operation.operationKey };
      });
      await t.run(async (ctx) => await ctx.db.patch(snapshotId, { signature: "broken-again" }));

      await expect(
        asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          intent: "resend",
        }),
      ).resolves.toEqual({ status: "scheduled", notifiedStaffCount: 1 });
      await expect(
        asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          intent: "resend",
        }),
      ).resolves.toEqual({ status: "no_changes", notifiedStaffCount: 0 });

      const recoveryState = await t.run(async (ctx) => {
        const recruitment = await ctx.db.get(recruitmentId);
        const supplementalOperations = (await ctx.db.query("notificationFanoutOperations").collect()).filter(
          (operation) =>
            operation.supersedesActiveOperations === false &&
            operation.confirmationOperationKeyAtOrigin === completedResend.operationKey,
        );
        const jobs = (await ctx.db.system.query("_scheduled_functions").collect()).filter(
          (job) =>
            job.name === CONFIRMATION_EMAIL_JOB &&
            supplementalOperations.some((operation) => operation._id === job.args[0]?.fanoutOperationId),
        );
        return { recruitment, supplementalOperations, jobs };
      });
      expect(recoveryState.recruitment?.lastConfirmationNotificationOperationKey).toBe(completedResend.operationKey);
      expect(recoveryState.supplementalOperations).toHaveLength(1);
      expect(recoveryState.supplementalOperations[0]).toMatchObject({
        purpose: "confirmation_resend",
        targetStaffIds: [staffId1],
        status: "pending",
      });
      expect(recoveryState.jobs).toHaveLength(1);
      expect(recoveryState.jobs[0]?.args[0]).toMatchObject({
        recruitmentId,
        isResend: true,
        fanoutOperationId: recoveryState.supplementalOperations[0]?._id,
      });
    });

    it("snapshotがない既存の確定済み募集では初回再通知だけ全員を対象にする", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1, staffId2 } = await setupTestData(t);
      const asManager = t.withIdentity({ subject: "user_manager" });

      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        assignments: [{ staffId: staffId1, date: "2026-01-20", startTime: "10:00", endTime: "18:00" }],
      });
      await asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        recruitmentId,
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
      });
      const result = await asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        shopId,
        expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
        recruitmentId,
        intent: "resend",
      });

      const scheduled = await t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").collect());
      const resendJob = scheduled
        .filter((job) => job.name === "notification/actions:sendShiftConfirmationEmails")
        .find((job) => job.args[0]?.isResend);
      expect(result).toEqual({ status: "scheduled", notifiedStaffCount: 2 });
      expect(resendJob?.args[0]?.targetStaffIds).toEqual(expect.arrayContaining([staffId1, staffId2]));
    });

    it("過去シフトの再通知は拒否し、通知予約しない", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId } = await setupTestData(t);

      await t.run(async (ctx) => {
        await ctx.db.patch(recruitmentId, {
          periodStart: "2026-01-10",
          periodEnd: "2026-01-12",
          deadline: "2026-01-09",
          status: "confirmed",
          confirmedAt: 1_000,
        });
      });

      await expect(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.confirmRecruitment, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          intent: "resend",
        }),
      ).rejects.toThrow(PAST_SHIFT_NOTIFY_ERROR);

      const recruitment = await t.run(async (ctx) => ctx.db.get(recruitmentId));
      const scheduled = await t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").collect());
      expect(recruitment?.status).toBe("confirmed");
      expect(recruitment?.confirmedAt).toBe(1_000);
      expect(scheduled.filter((job) => job.name === CONFIRMATION_EMAIL_JOB)).toHaveLength(0);
    });

    it("未確定募集へのresend intentはエラー", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId } = await setupTestData(t);

      await expect(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.confirmRecruitment, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
          intent: "resend",
        }),
      ).rejects.toThrow("確定シフトだけ再送できます");
    });

    it("定休日に既存シフトが残っている場合は確定できない", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1 } = await setupTestData(t, { shopClosedDates: ["2026-01-21"] });
      await t.run(async (ctx) => {
        const recruitment = await ctx.db.get(recruitmentId);
        if (!recruitment) throw new Error("missing recruitment");
        const positionId = await ctx.db.insert("positions", {
          shopId: recruitment.shopId,
          name: "シフト",
          color: "#3b82f6",
          sortOrder: 0,
          isDefault: true,
          isDeleted: false,
        });
        await ctx.db.insert("shiftAssignments", {
          recruitmentId,
          staffId: staffId1,
          date: "2026-01-21",
          startTime: "10:00",
          endTime: "18:00",
          positionId,
        });
      });

      await expectValidationIssues(
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.confirmRecruitment, {
          shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, shopId),
          recruitmentId,
        }),
        [{ code: "CLOSED_DAY", date: "2026-01-21", staffId: staffId1 }],
      );
    });

    it("他店舗のrecruitmentではNot foundエラー", async () => {
      const t = convexTest(schema, modules);
      const { recruitmentId } = await setupTestData(t);

      const otherShopId = await t.run(async (ctx) => {
        const seeded = await seedManagerShop(ctx, {
          subject: "user_other2",
          email: "other2@example.com",
          shopName: "他店舗",
        });
        return seeded.shopId;
      });

      await expect(
        t.withIdentity({ subject: "user_other2" }).mutation(api.shiftBoard.mutations.confirmRecruitment, {
          recruitmentId,
          shopId: otherShopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, otherShopId),
        }),
      ).rejects.toThrow(ConvexError);
    });

    it("休憩だけを変えて再通知しても、通知の対象にしない。勤務の時刻を変えたスタッフだけを対象にする", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1, staffId2 } = await setupTestData(t);
      const asManager = t.withIdentity({ subject: "user_manager" });
      const scope = { shopId, expectedOrganizationId: await getExpectedOrganizationId(t, shopId) };
      const assignments = [
        { staffId: staffId1, date: "2026-01-20", startTime: "10:00", endTime: "18:00" },
        { staffId: staffId2, date: "2026-01-20", startTime: "12:00", endTime: "20:00" },
      ];

      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, { ...scope, recruitmentId, assignments });
      await asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, { ...scope, recruitmentId });
      // 休憩の導入前に通知した確定と同じく、休憩を持たないsnapshotを置く。
      await seedCurrentConfirmationSnapshots(t, recruitmentId, [staffId1, staffId2]);
      await seedConfirmationEmailOutboxes(t, recruitmentId, [staffId1, staffId2], "sent");

      // 休憩のない勤務を保存し直しただけでは、再通知の対象にならない。
      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, { ...scope, recruitmentId, assignments });
      await expect(
        asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, { ...scope, recruitmentId, intent: "resend" }),
      ).resolves.toEqual({ status: "no_changes", notifiedStaffCount: 0 });

      // 休憩は通知に出さないため、休憩だけを変えても再通知の対象にならない。
      const lunch = [{ startTime: "14:00", endTime: "15:00" }];
      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        ...scope,
        recruitmentId,
        assignments: [{ ...assignments[0], breaks: lunch }, assignments[1]],
      });
      await expect(
        asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, { ...scope, recruitmentId, intent: "resend" }),
      ).resolves.toEqual({ status: "no_changes", notifiedStaffCount: 0 });

      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        ...scope,
        recruitmentId,
        assignments: [
          { ...assignments[0], breaks: [{ startTime: "13:00", endTime: "14:00" }] },
          { ...assignments[1], endTime: "21:00" },
        ],
      });
      const result = await asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
        ...scope,
        recruitmentId,
        intent: "resend",
      });

      expect(result).toEqual({ status: "scheduled", notifiedStaffCount: 1 });
      const scheduled = await t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").collect());
      const resendJobs = scheduled.filter((job) => job.name === CONFIRMATION_EMAIL_JOB && job.args[0]?.isResend);
      expect(resendJobs.map((job) => job.args[0]?.targetStaffIds)).toEqual([[staffId2]]);
    });

    it("ポジションだけを変えて再通知しても、通知の対象にしない。ポジションが違う続いた勤務に分けただけでも対象にせず、勤務の時刻を変えたスタッフだけを対象にする", async () => {
      const t = convexTest(schema, modules);
      const { shopId, recruitmentId, staffId1, staffId2 } = await setupTestData(t);
      const { hallPositionId, kitchenPositionId } = await t.run(async (ctx) => ({
        hallPositionId: await ctx.db.insert("positions", {
          shopId,
          name: "ホール",
          color: "#3b82f6",
          sortOrder: 0,
          isDefault: true,
          isDeleted: false,
        }),
        kitchenPositionId: await ctx.db.insert("positions", {
          shopId,
          name: "キッチン",
          color: "#3b82f6",
          sortOrder: 1,
          isDefault: false,
          isDeleted: false,
        }),
      }));
      const asManager = t.withIdentity({ subject: "user_manager" });
      const scope = { shopId, expectedOrganizationId: await getExpectedOrganizationId(t, shopId) };
      const staff1Shift = { staffId: staffId1, date: "2026-01-20", startTime: "10:00", endTime: "18:00" };
      const staff2Shift = { staffId: staffId2, date: "2026-01-20", startTime: "12:00", endTime: "20:00" };
      const resend = () =>
        asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, { ...scope, recruitmentId, intent: "resend" });

      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        ...scope,
        recruitmentId,
        assignments: [
          { ...staff1Shift, positionId: hallPositionId },
          { ...staff2Shift, positionId: hallPositionId },
        ],
      });
      await asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, { ...scope, recruitmentId });
      await seedCurrentConfirmationSnapshots(t, recruitmentId, [staffId1, staffId2]);
      await seedConfirmationEmailOutboxes(t, recruitmentId, [staffId1, staffId2], "sent");

      // 通知の文にはポジション名を出さないため、ポジションだけを変えても再通知の対象にならない。
      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        ...scope,
        recruitmentId,
        assignments: [
          { ...staff1Shift, positionId: kitchenPositionId },
          { ...staff2Shift, positionId: hallPositionId },
        ],
      });
      await expect(resend()).resolves.toEqual({ status: "no_changes", notifiedStaffCount: 0 });

      // 10:00-14:00 ホールと14:00-18:00 キッチンに分けても、通知の文は「10:00-18:00」のままなので対象にならない。
      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        ...scope,
        recruitmentId,
        assignments: [
          { ...staff1Shift, endTime: "14:00", positionId: hallPositionId },
          { ...staff1Shift, startTime: "14:00", positionId: kitchenPositionId },
          { ...staff2Shift, positionId: hallPositionId },
        ],
      });
      await expect(resend()).resolves.toEqual({ status: "no_changes", notifiedStaffCount: 0 });

      await asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
        ...scope,
        recruitmentId,
        assignments: [
          { ...staff1Shift, positionId: kitchenPositionId },
          { ...staff2Shift, endTime: "21:00", positionId: kitchenPositionId },
        ],
      });
      const result = await resend();

      expect(result).toEqual({ status: "scheduled", notifiedStaffCount: 1 });
      const scheduled = await t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").collect());
      const resendJobs = scheduled.filter((job) => job.name === CONFIRMATION_EMAIL_JOB && job.args[0]?.isResend);
      expect(resendJobs.map((job) => job.args[0]?.targetStaffIds)).toEqual([[staffId2]]);
    });

    describe("確定した時点の必要人数", () => {
      const bar = (positionId: Id<"positions">, startTime: string, endTime: string) => ({
        positionId,
        startTime,
        endTime,
      });
      const confirm = async (
        t: TestConvex<typeof schema>,
        ids: { shopId: Id<"shops">; recruitmentId: Id<"recruitments"> },
        intent?: "confirm" | "resend",
      ) =>
        t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.confirmRecruitment, {
          shopId: ids.shopId,
          expectedOrganizationId: await getExpectedOrganizationId(t, ids.shopId),
          recruitmentId: ids.recruitmentId,
          ...(intent ? { intent } : {}),
        });
      const readSnapshots = async (t: TestConvex<typeof schema>) =>
        (await t.run(async (ctx) => ctx.db.query("recruitmentStaffingSnapshots").collect())).sort((a, b) =>
          a.date.localeCompare(b.date),
        );

      /**
       * 募集期間（2026-01-20 火 〜 01-26 月、受付時間 09:00-22:00）に、理由の違う必要人数が当たる設定を用意する。
       * 01-21（水）は祝日、01-22（木）はその日だけの必要人数、01-23（金）は種類の違うテンプレートが当たる。
       */
      async function seedStaffingSettings(t: TestConvex<typeof schema>) {
        const base = await setupTestData(t);
        const ids = await t.run(async (ctx) => {
          const insertPosition = (name: string, sortOrder: number, isDeleted = false) =>
            ctx.db.insert("positions", {
              shopId: base.shopId,
              name,
              color: "#3b82f6",
              sortOrder,
              isDefault: sortOrder === 0,
              isDeleted,
            });
          const hallPositionId = await insertPosition("ホール", 0);
          const kitchenPositionId = await insertPosition("キッチン", 1);
          const deletedPositionId = await insertPosition("削除済みポジション", 2, true);
          const weekdayTemplateId = await ctx.db.insert("shiftDayTemplates", {
            shopId: base.shopId,
            name: "平日",
            weekdays: ["tue", "wed"],
            sortOrder: 0,
            appliesToHolidays: false,
            requirements: {
              kind: "time",
              bars: [
                bar(hallPositionId, "09:00", "15:00"),
                bar(hallPositionId, "08:00", "10:00"),
                bar(deletedPositionId, "09:00", "15:00"),
              ],
            },
          });
          await ctx.db.insert("shiftDayTemplates", {
            shopId: base.shopId,
            name: "祝日",
            weekdays: [],
            sortOrder: 1,
            appliesToHolidays: true,
            requirements: { kind: "time", bars: [bar(kitchenPositionId, "11:00", "14:00")] },
          });
          await ctx.db.insert("shiftDayTemplates", {
            shopId: base.shopId,
            name: "集め方を変える前のテンプレート",
            weekdays: ["fri"],
            sortOrder: 2,
            appliesToHolidays: false,
            requirements: { kind: "dateOnly", counts: [{ positionId: hallPositionId, count: 2 }] },
          });
          await ctx.db.insert("nationalHolidays", { date: "2026-01-21", name: "テストの祝日" });
          await ctx.db.insert("shiftDayTemplateOverrides", {
            shopId: base.shopId,
            date: "2026-01-22",
            kind: "custom",
            requirements: { kind: "time", bars: [bar(kitchenPositionId, "17:00", "22:00")] },
          });
          return { hallPositionId, kitchenPositionId, deletedPositionId, weekdayTemplateId };
        });
        return { ...base, ...ids };
      }

      it("未確定から確定へ変わるとき、テンプレートが当たる日の必要人数とテンプレートの名前を保存し、当たらない日の行は作らない", async () => {
        const t = convexTest(schema, modules);
        const ids = await seedStaffingSettings(t);

        await confirm(t, ids);

        expect(
          (await readSnapshots(t)).map(({ recruitmentId, shopId, date, templateName, requirements }) => ({
            recruitmentId,
            shopId,
            date,
            templateName,
            requirements,
          })),
        ).toEqual(
          [
            // 火曜: 曜日のテンプレート。受付時間をまたぐバーは内側だけにし、削除済みのポジションのバーを除く。
            {
              date: "2026-01-20",
              templateName: "平日",
              requirements: {
                kind: "time",
                bars: [bar(ids.hallPositionId, "09:00", "10:00"), bar(ids.hallPositionId, "09:00", "15:00")],
              },
            },
            // 祝日の水曜: 祝日に使うテンプレート。
            {
              date: "2026-01-21",
              templateName: "祝日",
              requirements: { kind: "time", bars: [bar(ids.kitchenPositionId, "11:00", "14:00")] },
            },
            // 木曜: その日だけの必要人数。テンプレートの名前を持たない。
            {
              date: "2026-01-22",
              templateName: null,
              requirements: { kind: "time", bars: [bar(ids.kitchenPositionId, "17:00", "22:00")] },
            },
            // 金曜: 当たったテンプレートの種類が募集の集め方と違うため、必要人数は未設定になる。
            { date: "2026-01-23", templateName: "集め方を変える前のテンプレート", requirements: null },
          ].map((snapshot) => ({ recruitmentId: ids.recruitmentId, shopId: ids.shopId, ...snapshot })),
        );
      });

      it("未確定から確定へ変わるとき、有効なポジションのあとに、勤務が使っている削除済みのポジションを印付きで写す。必要人数の写しには入れない", async () => {
        const t = convexTest(schema, modules);
        const ids = await seedStaffingSettings(t);
        await t.run(async (ctx) => {
          const insertDeleted = (name: string, sortOrder: number) =>
            ctx.db.insert("positions", {
              shopId: ids.shopId,
              name,
              color: "#9ca3af",
              sortOrder,
              isDefault: false,
              isDeleted: true,
            });
          // 名前を付けないまま削除した最初のポジションは、ポジションを持たない勤務として扱うため写さない。
          const unnamedDeletedId = await insertDeleted("シフト", 0);
          // 勤務が使っていない削除済みのポジションも写さない。
          await insertDeleted("使っていないポジション", 3);
          for (const [staffId, date, positionId] of [
            [ids.staffId1, "2026-01-20", ids.deletedPositionId],
            [ids.staffId2, "2026-01-20", unnamedDeletedId],
            [ids.staffId1, "2026-01-24", ids.hallPositionId],
          ] as const) {
            await ctx.db.insert("shiftAssignments", {
              recruitmentId: ids.recruitmentId,
              staffId,
              date,
              startTime: "10:00",
              endTime: "15:00",
              positionId,
            });
          }
        });

        await confirm(t, ids);

        const recruitment = await t.run(async (ctx) => ctx.db.get(ids.recruitmentId));
        expect(recruitment?.confirmedPositions).toEqual([
          { positionId: ids.hallPositionId, name: "ホール", color: "#3b82f6", isDefault: true },
          { positionId: ids.kitchenPositionId, name: "キッチン", color: "#3b82f6", isDefault: false },
          {
            positionId: ids.deletedPositionId,
            name: "削除済みポジション",
            color: "#3b82f6",
            isDefault: false,
            isDeleted: true,
          },
        ]);
        // 必要人数の写しは、有効なポジションだけで作る。削除済みのポジションのバーは入らない。
        const tuesday = (await readSnapshots(t)).find((snapshot) => snapshot.date === "2026-01-20");
        expect(tuesday?.requirements).toEqual({
          kind: "time",
          bars: [bar(ids.hallPositionId, "09:00", "10:00"), bar(ids.hallPositionId, "09:00", "15:00")],
        });
      });

      it("「シフト」を持つ店舗では、ポジションを付けずに保存した勤務が「シフト」に入り、確定した時点の一覧に「シフト」も写す。必要人数の写しには「シフト」のバーを入れない", async () => {
        const t = convexTest(schema, modules);
        const base = await setupTestData(t);
        const ids = await t.run(async (ctx) => {
          const insertPosition = (name: string, sortOrder: number) =>
            ctx.db.insert("positions", {
              shopId: base.shopId,
              name,
              color: "#60a5fa",
              sortOrder,
              isDefault: sortOrder === 0,
              isDeleted: false,
            });
          const simplePositionId = await insertPosition("シフト", 0);
          const workPositionId = await insertPosition("勤務", 1);
          // 「シフト」を指すバーは、移行の前の設定などで残っていても、必要人数の写しに入れない。
          await ctx.db.insert("shiftDayTemplates", {
            shopId: base.shopId,
            name: "平日",
            weekdays: ["tue"],
            sortOrder: 0,
            appliesToHolidays: false,
            requirements: {
              kind: "time",
              bars: [bar(simplePositionId, "09:00", "15:00"), bar(workPositionId, "10:00", "14:00")],
            },
          });
          return { simplePositionId, workPositionId };
        });
        const scope = { shopId: base.shopId, expectedOrganizationId: await getExpectedOrganizationId(t, base.shopId) };
        await t.withIdentity({ subject: "user_manager" }).mutation(api.shiftBoard.mutations.saveShiftAssignments, {
          ...scope,
          recruitmentId: base.recruitmentId,
          assignments: [
            { staffId: base.staffId1, date: "2026-01-20", startTime: "10:00", endTime: "13:00" },
            {
              staffId: base.staffId1,
              date: "2026-01-20",
              startTime: "13:00",
              endTime: "18:00",
              positionId: ids.workPositionId,
            },
          ],
        });

        await confirm(t, { shopId: base.shopId, recruitmentId: base.recruitmentId });

        const saved = await t.run(async (ctx) => ({
          recruitment: await ctx.db.get(base.recruitmentId),
          assignments: await ctx.db
            .query("shiftAssignments")
            .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", base.recruitmentId))
            .take(10),
        }));
        expect(
          saved.assignments
            .map(({ startTime, endTime, positionId }) => ({ startTime, endTime, positionId }))
            .sort((a, b) => a.startTime.localeCompare(b.startTime)),
        ).toEqual([
          { startTime: "10:00", endTime: "13:00", positionId: ids.simplePositionId },
          { startTime: "13:00", endTime: "18:00", positionId: ids.workPositionId },
        ]);
        expect(saved.recruitment?.confirmedPositions).toEqual([
          { positionId: ids.simplePositionId, name: "シフト", color: "#60a5fa", isDefault: true },
          { positionId: ids.workPositionId, name: "勤務", color: "#60a5fa", isDefault: false },
        ]);
        expect(
          (await readSnapshots(t)).map(({ date, templateName, requirements }) => ({
            date,
            templateName,
            requirements,
          })),
        ).toEqual([
          {
            date: "2026-01-20",
            templateName: "平日",
            requirements: { kind: "time", bars: [bar(ids.workPositionId, "10:00", "14:00")] },
          },
        ]);
      });

      it("確定済みの募集の再確定と再通知では、テンプレートを直していても、保存した必要人数を書き直さない", async () => {
        const t = convexTest(schema, modules);
        const ids = await seedStaffingSettings(t);
        await confirm(t, ids);
        const saved = await readSnapshots(t);
        expect(saved).toHaveLength(4);
        await t.run(async (ctx) => {
          await ctx.db.patch(ids.weekdayTemplateId, {
            name: "平日（改）",
            weekdays: ["tue", "wed", "sat"],
            requirements: { kind: "time", bars: [bar(ids.kitchenPositionId, "09:00", "22:00")] },
          });
        });

        await confirm(t, ids, "confirm");
        await confirm(t, ids, "resend");

        expect(await readSnapshots(t)).toEqual(saved);
      });

      it("テンプレートを持たない店舗の確定では、必要人数を保存しない", async () => {
        const t = convexTest(schema, modules);
        const ids = await setupTestData(t);

        await confirm(t, ids);

        expect((await t.run(async (ctx) => ctx.db.get(ids.recruitmentId)))?.status).toBe("confirmed");
        expect(await readSnapshots(t)).toEqual([]);
      });

      it("確定が拒否された場合は、必要人数を保存しない", async () => {
        const t = convexTest(schema, modules);
        const ids = await seedStaffingSettings(t);
        await t.run(async (ctx) => {
          await ctx.db.patch(ids.recruitmentId, { shopClosedDates: ["2026-01-21"] });
          await ctx.db.insert("shiftAssignments", {
            recruitmentId: ids.recruitmentId,
            staffId: ids.staffId1,
            date: "2026-01-21",
            startTime: "10:00",
            endTime: "18:00",
            positionId: ids.hallPositionId,
          });
        });

        await expectValidationIssues(confirm(t, ids), [
          { code: "CLOSED_DAY", date: "2026-01-21", staffId: ids.staffId1 },
        ]);

        expect((await t.run(async (ctx) => ctx.db.get(ids.recruitmentId)))?.status).toBe("open");
        expect(await readSnapshots(t)).toEqual([]);
      });
    });
  });
});
