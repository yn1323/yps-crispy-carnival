import type { ActionInboxGuidance } from "./types";

/** Resendのbounceのうち、カードに専用の案内を出す理由。ほかの理由は今の注意書きのままにする。 */
export type ActionInboxBounceReason = "permanent" | "mailbox_full";

/** 案内の宛先。管理者招待には送ったあとにアドレスを変える操作がないため、次にすることの文が変わる。 */
export type ActionInboxBounceTarget = "staffNotification" | "managerInvitation";

const BOUNCE_CAUSE: Record<ActionInboxBounceReason, string> = {
  permanent: "メールアドレスが誤っています。",
  mailbox_full: "メールボックスの容量がいっぱいで届きませんでした。",
};

const BOUNCE_ACTION: Record<ActionInboxBounceTarget, Record<ActionInboxBounceReason, string>> = {
  staffNotification: {
    permanent: "受信者に確認して正しいメールアドレスに変更してください。",
    mailbox_full: "空き容量を作ってもらってから再送してください。",
  },
  managerInvitation: {
    permanent: "招待を取り消して、正しいメールアドレスで招待し直してください。",
    mailbox_full: "空き容量を作ってもらってから再送してください。",
  },
};

export function getBounceGuidance(
  reason: ActionInboxBounceReason,
  target: ActionInboxBounceTarget,
): ActionInboxGuidance {
  return { cause: BOUNCE_CAUSE[reason], action: BOUNCE_ACTION[target][reason] };
}
