export const RESEND_PROVIDER_EVENT_TYPES = [
  "email.delivered",
  "email.delivery_delayed",
  "email.failed",
  "email.bounced",
  "email.suppressed",
] as const;

export type ResendProviderEventType = (typeof RESEND_PROVIDER_EVENT_TYPES)[number];

export const RESEND_PROVIDER_ISSUE_EVENT_TYPES = [
  "email.delivery_delayed",
  "email.failed",
  "email.bounced",
  "email.suppressed",
] as const;

export type ResendProviderIssueEventType = (typeof RESEND_PROVIDER_ISSUE_EVENT_TYPES)[number];

export const RESEND_PROVIDER_DELIVERY_STATUSES = ["delivery_delayed", "failed", "bounced", "suppressed"] as const;

export type ResendProviderDeliveryStatus = (typeof RESEND_PROVIDER_DELIVERY_STATUSES)[number];

export const RESEND_PROVIDER_DELIVERY_STATUS_BY_EVENT = {
  "email.delivery_delayed": "delivery_delayed",
  "email.failed": "failed",
  "email.bounced": "bounced",
  "email.suppressed": "suppressed",
} satisfies Record<ResendProviderIssueEventType, ResendProviderDeliveryStatus>;

// 要対応のカードに専用の案内を出すbounceの理由。ほかの種類は理由なしとして扱う。
export const RESEND_BOUNCE_REASONS = ["permanent", "mailbox_full"] as const;

export type ResendBounceReason = (typeof RESEND_BOUNCE_REASONS)[number];

/**
 * `email.bounced`の`data.bounce`から、`type`と`subType`だけを読んで理由を決める。
 * `message`と`diagnosticCode`は受信側サーバーの文で個人情報を含みうるため、読まない。
 */
export function readResendBounceReason(bounce: unknown): ResendBounceReason | undefined {
  if (!bounce || typeof bounce !== "object") return undefined;
  const { type, subType } = bounce as { type?: unknown; subType?: unknown };
  if (type === "Permanent" && subType === "General") return "permanent";
  if (type === "Transient" && subType === "MailboxFull") return "mailbox_full";
  return undefined;
}

export function isResendProviderIssueEventType(value: string): value is ResendProviderIssueEventType {
  return RESEND_PROVIDER_ISSUE_EVENT_TYPES.includes(value as ResendProviderIssueEventType);
}

export function isResendProviderEventType(value: string): value is ResendProviderEventType {
  return RESEND_PROVIDER_EVENT_TYPES.includes(value as ResendProviderEventType);
}

export function resendProviderDeliveryStatus(eventType: ResendProviderIssueEventType): ResendProviderDeliveryStatus {
  return RESEND_PROVIDER_DELIVERY_STATUS_BY_EVENT[eventType];
}

export function resendProviderIssueErrorMessage(eventType: ResendProviderIssueEventType): string {
  switch (eventType) {
    case "email.delivery_delayed":
      return "Resend reported email delivery delayed";
    case "email.failed":
      return "Resend reported email failed";
    case "email.bounced":
      return "Resend reported email bounced";
    case "email.suppressed":
      return "Resend reported email suppressed";
  }
}
