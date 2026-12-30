import type { Doc, Id } from "../_generated/dataModel";
import type { DatabaseReader } from "../_generated/server";
import { buildNotificationFanoutTargetKey } from "./fanout";

type PreviousConfirmationDelivery = {
  state: "delivered" | "queued" | "undelivered" | "processing";
  summary: "sent" | "pending" | "failed" | "unknown";
};

function belongsToConfirmationOperation(
  outbox: Doc<"notificationOutbox"> | null,
  operation: Doc<"notificationFanoutOperations">,
  staffId: Id<"staffs">,
) {
  return (
    outbox?.fanoutOperationId === operation._id &&
    outbox.recruitmentId === operation.recruitmentId &&
    outbox.shopId === operation.shopId &&
    outbox.staffId === staffId
  );
}

/** 再通知判定と帳票が同じfallback配送を読む。summaryは送信抑止と証拠欠落を成功へ倒さない。 */
export async function getPreviousConfirmationDelivery(
  ctx: { db: DatabaseReader },
  operation: Doc<"notificationFanoutOperations">,
  staffId: Id<"staffs">,
): Promise<PreviousConfirmationDelivery> {
  const emailDedupeKey = `email:confirmation:${operation.recruitmentId}:${staffId}:${operation.dedupeSuffix}`;
  const [primaryOutbox, sentEmail, processingEmail, pendingEmail] = await Promise.all([
    ctx.db
      .query("notificationOutbox")
      .withIndex("by_fanoutTargetKey", (q) =>
        q.eq("fanoutTargetKey", buildNotificationFanoutTargetKey(operation.operationKey, staffId)),
      )
      .first(),
    ctx.db
      .query("notificationOutbox")
      .withIndex("by_dedupeKey_status", (q) => q.eq("dedupeKey", emailDedupeKey).eq("status", "sent"))
      .first(),
    ctx.db
      .query("notificationOutbox")
      .withIndex("by_dedupeKey_status", (q) => q.eq("dedupeKey", emailDedupeKey).eq("status", "processing"))
      .first(),
    ctx.db
      .query("notificationOutbox")
      .withIndex("by_dedupeKey_status", (q) => q.eq("dedupeKey", emailDedupeKey).eq("status", "pending"))
      .first(),
  ]);
  const primary = belongsToConfirmationOperation(primaryOutbox, operation, staffId) ? primaryOutbox : null;
  const sent =
    primary?.status === "sent"
      ? primary
      : belongsToConfirmationOperation(sentEmail, operation, staffId)
        ? sentEmail
        : null;
  if (sent) {
    return { state: "delivered", summary: sent.deliverySuppressed ? "unknown" : "sent" };
  }
  if (primary?.status === "processing" || belongsToConfirmationOperation(processingEmail, operation, staffId)) {
    return { state: "processing", summary: "pending" };
  }
  if (primary?.status === "pending" || belongsToConfirmationOperation(pendingEmail, operation, staffId)) {
    return { state: "queued", summary: "pending" };
  }
  return { state: "undelivered", summary: primary?.status === "failed" ? "failed" : "unknown" };
}

export type PreviousConfirmationDeliveryState = PreviousConfirmationDelivery["state"];

/**
 * 前回の確定通知の配送の状態を、渡したスタッフのうち前回の通知の対象だった人について読む。
 * 再通知の対象を決める`confirmRecruitment`と、通知の前の確認に出す`getShiftConfirmationUndelivered`が同じ判定を使う。
 * 前回の通知がない場合と、前回の通知がこの募集と店舗の確定通知でない場合は、空のMapを返す。
 */
export async function listPreviousConfirmationDeliveryStates(
  ctx: { db: DatabaseReader },
  args: {
    operationKey?: string;
    recruitmentId: Id<"recruitments">;
    shopId: Id<"shops">;
    staffIds: readonly Id<"staffs">[];
  },
): Promise<Map<Id<"staffs">, PreviousConfirmationDeliveryState>> {
  const states = new Map<Id<"staffs">, PreviousConfirmationDeliveryState>();
  const operationKey = args.operationKey;
  if (!operationKey) return states;
  const operation = await ctx.db
    .query("notificationFanoutOperations")
    .withIndex("by_operationKey", (q) => q.eq("operationKey", operationKey))
    .unique();
  if (
    operation?.kind !== "confirmation" ||
    operation.recruitmentId !== args.recruitmentId ||
    operation.shopId !== args.shopId ||
    operation.supersedesActiveOperations === false
  ) {
    return states;
  }

  const operationStaffIds = new Set(operation.targetStaffIds);
  const entries = await Promise.all(
    args.staffIds.flatMap((staffId) =>
      operationStaffIds.has(staffId)
        ? [getPreviousConfirmationDelivery(ctx, operation, staffId).then(({ state }) => [staffId, state] as const)]
        : [],
    ),
  );
  for (const [staffId, state] of entries) states.set(staffId, state);
  return states;
}

/** 再通知で、シフトが変わっていなくてももう一度送る状態か。送る処理が終わっていない通知も含める。 */
export const isUndeliveredConfirmationState = (state: PreviousConfirmationDeliveryState) =>
  state === "undelivered" || state === "queued";
