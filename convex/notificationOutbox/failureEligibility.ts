import type { GenericDatabaseReader } from "convex/server";
import type { DataModel, Doc } from "../_generated/dataModel";
import { isManagerActionableNotificationFailure } from "./failureResend";
import type { ResendBounceReason } from "./resendProviderEvents";
import type { SafeNotificationErrorCode } from "./safeError";

type NotificationFailureEligibilityCtx = {
  db: GenericDatabaseReader<DataModel>;
};

type NotificationFailureEligibilityInput = Pick<
  Doc<"notificationFailureInbox">,
  "notificationContext" | "recruitmentId" | "shopId"
>;

export async function isManagerVisibleNotificationFailure(
  ctx: NotificationFailureEligibilityCtx,
  failure: NotificationFailureEligibilityInput,
) {
  if (!isManagerActionableNotificationFailure(failure.notificationContext)) return false;
  return await hasOpenRecruitmentScope(ctx, failure);
}

export async function hasOpenRecruitmentScope(
  ctx: NotificationFailureEligibilityCtx,
  failure: Pick<Doc<"notificationFailureInbox">, "recruitmentId" | "shopId">,
) {
  if (!failure.recruitmentId) return true;

  const recruitment = await ctx.db.get(failure.recruitmentId);
  return Boolean(
    recruitment && recruitment.shopId === failure.shopId && !recruitment.isDeleted && recruitment.status === "open",
  );
}

const RESEND_BOUNCED_ERROR_CODE: SafeNotificationErrorCode = "email_delivery_bounced";

/**
 * 要対応のカードに専用の案内を出せるbounceの理由を返す。
 * 失敗の記録がResendのbounceで、同じ店舗の送信記録の最後のprovider eventもbounceのときだけ返す。
 */
export async function getNotificationFailureBounceReason(
  ctx: NotificationFailureEligibilityCtx,
  failure: Pick<Doc<"notificationFailureInbox">, "sourceType" | "channel" | "lastError" | "outboxId" | "shopId">,
): Promise<ResendBounceReason | undefined> {
  if (
    failure.sourceType !== "provider" ||
    failure.channel !== "email" ||
    failure.lastError !== RESEND_BOUNCED_ERROR_CODE ||
    !failure.outboxId
  ) {
    return undefined;
  }

  const outbox = await ctx.db.get(failure.outboxId);
  if (!outbox || outbox.shopId !== failure.shopId || outbox.resendLastEventType !== "email.bounced") return undefined;
  return outbox.resendBounceReason;
}
