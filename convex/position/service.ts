import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { DEFAULT_POSITION_COLOR, DEFAULT_POSITION_NAME, INITIAL_DETAIL_POSITION_NAME } from "../constants";

type DbCtx = Pick<QueryCtx | MutationCtx, "db">;

export async function getDefaultPosition(ctx: DbCtx, shopId: Id<"shops">) {
  const positions = await ctx.db
    .query("positions")
    .withIndex("by_shopId_isDeleted", (q) => q.eq("shopId", shopId).eq("isDeleted", false))
    .take(50);
  return positions.find((position) => position.isDefault) ?? null;
}

/**
 * 「シンプル」表示だけが使うポジションかを返す。既定で、名前が「シフト」のもの。
 * 画面、通知、出力には出さず、「くわしく」表示で使うポジションにも数えない。
 * 確定した時点の写しにも同じ判定を使えるよう、名前と既定かどうかだけで決める。
 */
export function isSimpleOnlyPosition(position: { name: string; isDefault: boolean }): boolean {
  return position.isDefault && position.name === DEFAULT_POSITION_NAME;
}

/** 「くわしく」表示で使うポジションだけを返す。「シンプル」表示だけが使うポジションを除く。 */
export function filterDetailPositions<Position extends { name: string; isDefault: boolean }>(
  positions: readonly Position[],
): Position[] {
  return positions.filter((position) => !isSimpleOnlyPosition(position));
}

/**
 * 「くわしく」表示で使うポジションを1件も持たない店舗かを返す。有効なポジションがないか、「シフト」だけの店舗。
 * 「勤務」を足す移行（m051）が終わる前の店舗が当たる。
 * 画面側の判定（src/domains/shift/operations.tsのisPositionsUnsplit）と同じ条件にする。
 */
export function isPositionsUnsplit(positions: ReadonlyArray<{ name: string; isDefault: boolean }>): boolean {
  return (
    positions.length === 0 ||
    (positions.length === 1 && positions[0].isDefault && positions[0].name === DEFAULT_POSITION_NAME)
  );
}

/**
 * 新しい店舗に、最初のポジションを作る。
 * 「シンプル」表示だけが使う既定の「シフト」と、「くわしく」表示で使う「勤務」の2件である。
 */
export async function createInitialPositions(ctx: MutationCtx, shopId: Id<"shops">): Promise<void> {
  await ensureDefaultPosition(ctx, shopId);
  await insertInitialDetailPosition(ctx, shopId);
}

/** 「くわしく」表示で使う最初のポジション「勤務」を足す。並びは「シフト」のあとにする。 */
export async function insertInitialDetailPosition(ctx: MutationCtx, shopId: Id<"shops">): Promise<Id<"positions">> {
  return await ctx.db.insert("positions", {
    shopId,
    name: INITIAL_DETAIL_POSITION_NAME,
    color: DEFAULT_POSITION_COLOR,
    sortOrder: 1,
    isDefault: false,
    isDeleted: false,
  });
}

export async function ensureDefaultPosition(ctx: MutationCtx, shopId: Id<"shops">) {
  const existing = await getDefaultPosition(ctx, shopId);
  if (existing) {
    return existing._id;
  }

  return await ctx.db.insert("positions", {
    shopId,
    name: DEFAULT_POSITION_NAME,
    color: DEFAULT_POSITION_COLOR,
    sortOrder: 0,
    isDefault: true,
    isDeleted: false,
  });
}
