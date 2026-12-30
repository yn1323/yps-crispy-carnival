import { describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
  createConvexTestWithMigrations,
  createMigrationHistoryTestWithMigrations,
  runMigrationToCompletion,
} from "../_test/migrations.test-helper";
import { seedStaff } from "../_test/scenarioBuilders";
import { seedShop } from "../_test/seed";

const migration = internal.migrations.m051_shops_add_work_position.migration;

type Test = ReturnType<typeof createConvexTestWithMigrations>;
type PositionSeed = { name: string; color?: string; sortOrder: number; isDefault?: boolean; isDeleted?: boolean };

async function seedShopWithPositions(
  t: Test,
  name: string,
  positions: PositionSeed[],
  options?: { isDeleted?: boolean },
) {
  return await t.run(async (ctx) => {
    const shopId = await seedShop(ctx, name);
    if (options?.isDeleted) await ctx.db.patch(shopId, { isDeleted: true });
    for (const position of positions) {
      await ctx.db.insert("positions", {
        shopId,
        name: position.name,
        color: position.color ?? "#60a5fa",
        sortOrder: position.sortOrder,
        isDefault: position.isDefault ?? false,
        isDeleted: position.isDeleted ?? false,
      });
    }
    return shopId;
  });
}

async function readPositions(t: Test, shopId: Id<"shops">) {
  return await t.run(async (ctx) => {
    const readByDeleted = (isDeleted: boolean) =>
      ctx.db
        .query("positions")
        .withIndex("by_shopId_isDeleted", (q) => q.eq("shopId", shopId).eq("isDeleted", isDeleted))
        .take(20);
    const positions = [...(await readByDeleted(false)), ...(await readByDeleted(true))];
    return positions
      .map(({ name, color, sortOrder, isDefault, isDeleted }) => ({ name, color, sortOrder, isDefault, isDeleted }))
      .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name));
  });
}

const SIMPLE_ONLY = { name: "シフト", color: "#60a5fa", sortOrder: 0, isDefault: true, isDeleted: false };
const WORK = { name: "勤務", color: "#60a5fa", sortOrder: 1, isDefault: false, isDeleted: false };

describe("m051 shops add work position", () => {
  it("デプロイ時の一括移行で「シフト」だけの店舗に「勤務」が追加される", async () => {
    vi.useFakeTimers();
    try {
      // 一括移行ではm009が廃止済みのoperatingStatusも書き込むため、履歴検証用のDBを使う。
      const t = createMigrationHistoryTestWithMigrations();
      const shopId = await seedShopWithPositions(t, "シフトだけの店舗", [SIMPLE_ONLY]);

      await t.mutation(internal.migrations.index.run, {});
      await t.finishAllScheduledFunctions(vi.runAllTimers);

      expect(await readPositions(t, shopId)).toEqual([SIMPLE_ONLY, WORK]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("「シフト」だけの店舗に「勤務」を足し、有効なポジションのない店舗に「シフト」と「勤務」を作る。ほかの店舗は変えず、再実行しても同じ結果になる", async () => {
    const t = createConvexTestWithMigrations();
    const simpleOnlyShopId = await seedShopWithPositions(t, "シフトだけの店舗", [
      { name: "シフト", sortOrder: 0, isDefault: true },
      // 削除済みのポジションは、「くわしく」で使うポジションに数えない。
      { name: "ホール", color: "#7c3aed", sortOrder: 1, isDeleted: true },
    ]);
    const emptyShopId = await seedShopWithPositions(t, "ポジションのない店舗", []);
    const splitShopId = await seedShopWithPositions(t, "分けた店舗", [
      { name: "シフト", sortOrder: 0, isDefault: true },
      { name: "ホール", color: "#7c3aed", sortOrder: 1 },
    ]);
    const namedDefaultShopId = await seedShopWithPositions(t, "名前つきの既定の店舗", [
      { name: "フロア", color: "#0f766e", sortOrder: 0, isDefault: true },
    ]);
    const deletedShopId = await seedShopWithPositions(
      t,
      "削除済みの店舗",
      [{ name: "シフト", sortOrder: 0, isDefault: true }],
      {
        isDeleted: true,
      },
    );
    // 「シフト」に入っている勤務は書き換えない。
    const assignmentBefore = await t.run(async (ctx) => {
      const simplePosition = await ctx.db
        .query("positions")
        .withIndex("by_shopId_isDeleted", (q) => q.eq("shopId", simpleOnlyShopId).eq("isDeleted", false))
        .unique();
      if (!simplePosition) throw new Error("position fixture is missing");
      const recruitmentId = await ctx.db.insert("recruitments", {
        shopId: simpleOnlyShopId,
        periodStart: "2026-12-07",
        periodEnd: "2026-12-13",
        deadline: "2026-12-04",
        shopClosedDates: [],
        status: "confirmed",
        confirmedAt: 1_000,
        isDeleted: false,
        submissionPattern: { kind: "time", startTime: "09:00", endTime: "22:00" },
        confirmedPositions: [{ positionId: simplePosition._id, name: "シフト", color: "#60a5fa", isDefault: true }],
      });
      const staffId = await seedStaff(ctx, {
        shopId: simpleOnlyShopId,
        name: "移行確認スタッフ",
        email: "migration-staff@example.com",
      });
      const assignmentId = await ctx.db.insert("shiftAssignments", {
        recruitmentId,
        staffId,
        date: "2026-12-07",
        startTime: "10:00",
        endTime: "18:00",
        positionId: simplePosition._id,
      });
      return {
        assignment: await ctx.db.get(assignmentId),
        recruitment: await ctx.db.get(recruitmentId),
      };
    });
    const before = {
      split: await readPositions(t, splitShopId),
      namedDefault: await readPositions(t, namedDefaultShopId),
      deleted: await readPositions(t, deletedShopId),
    };

    await runMigrationToCompletion(t, migration);

    const snapshot = async () => ({
      simpleOnly: await readPositions(t, simpleOnlyShopId),
      empty: await readPositions(t, emptyShopId),
      split: await readPositions(t, splitShopId),
      namedDefault: await readPositions(t, namedDefaultShopId),
      deleted: await readPositions(t, deletedShopId),
    });
    const migrated = await snapshot();
    expect(migrated).toEqual({
      simpleOnly: [
        SIMPLE_ONLY,
        { name: "ホール", color: "#7c3aed", sortOrder: 1, isDefault: false, isDeleted: true },
        WORK,
      ],
      empty: [SIMPLE_ONLY, WORK],
      ...before,
    });
    const assignmentAfter = await t.run(async (ctx) => ({
      assignment: assignmentBefore.assignment ? await ctx.db.get(assignmentBefore.assignment._id) : null,
      recruitment: assignmentBefore.recruitment ? await ctx.db.get(assignmentBefore.recruitment._id) : null,
    }));
    expect(assignmentAfter).toEqual(assignmentBefore);

    await runMigrationToCompletion(t, migration, { cursor: null });
    expect(await snapshot()).toEqual(migrated);
  });
});
