import { createInitialPositions, filterDetailPositions, insertInitialDetailPosition } from "../position/service";
import { listActivePositions } from "../shiftSetup/service";
import { migrations } from "./index";

/**
 * 「くわしく」表示で使うポジションを持たない店舗に、「勤務」を1件足す。
 * 「シフト」だけの店舗には「勤務」だけを足し、有効なポジションが1件もない店舗には「シフト」と「勤務」を作る。
 * すでに「くわしく」表示で使うポジションがある店舗（名前を付けたポジションが既定の店舗を含む）と、削除済みの店舗は変えない。
 * 「シフト」、勤務、確定した時点の写しは書き換えない。2回目以降は対象がなくなるため、再実行しても同じ結果になる。
 */
export const migration = migrations.define({
  table: "shops",
  migrateOne: async (ctx, shop) => {
    if (shop.isDeleted) return;
    const activePositions = await listActivePositions(ctx, shop._id);
    if (activePositions.length === 0) {
      await createInitialPositions(ctx, shop._id);
      return;
    }
    if (filterDetailPositions(activePositions).length > 0) return;
    await insertInitialDetailPosition(ctx, shop._id);
  },
});
