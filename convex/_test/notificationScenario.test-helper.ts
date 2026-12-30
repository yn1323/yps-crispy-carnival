import { vi } from "vitest";
// 配送の処理は初回の読み込みに実時間がかかる。偽の時計を進める前に読み込みを済ませておく。
import "../notificationOutbox/actions";
import { internal } from "../_generated/api";
import {
  NOTIFICATION_OUTBOX_ENQUEUE_DELAY_MS,
  NOTIFICATION_OUTBOX_WORKER_BATCH_SIZE,
  RESEND_EMAIL_SEND_INTERVAL_MS,
} from "../constants";
import type { ScenarioTest } from "./scenarioBuilders";

export type DeliveredEmail = { to: string; subject: string; html: string };
export type DeliveredLineMessage = { to: string; body: string };

/**
 * メールとLINEの送信先を、実際の外部サービスの代わりに受け取る。
 * 送った内容は配列へ残すだけにし、何を期待するかはシナリオ本体で書く。
 */
export function stubNotificationProviders() {
  vi.stubEnv("RESEND_API_KEY", "resend-token");
  vi.stubEnv("LINE_MESSAGING_CHANNEL_ACCESS_TOKEN", "line-token");
  const emails: DeliveredEmail[] = [];
  const lineMessages: DeliveredLineMessage[] = [];
  // ここに入れた宛先へのメールは、送信サービスが受け付けなかったことにする。
  const rejectedEmailRecipients = new Set<string>();
  const rejectedEmails: DeliveredEmail[] = [];
  const fetchMock = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    const rawBody = typeof init?.body === "string" ? init.body : "";
    if (url.includes("api.resend.com/emails")) {
      const body = JSON.parse(rawBody) as { to: string | string[]; subject: string; html: string };
      const email = {
        to: Array.isArray(body.to) ? body.to.join(",") : body.to,
        subject: body.subject,
        html: body.html,
      };
      if (rejectedEmailRecipients.has(email.to)) {
        rejectedEmails.push(email);
        return new Response(
          JSON.stringify({ name: "validation_error", message: "rejected by scenario", statusCode: 422 }),
          { status: 422 },
        );
      }
      emails.push(email);
      return new Response(JSON.stringify({ id: `scenario_email_${emails.length + rejectedEmails.length}` }), {
        status: 200,
      });
    }
    if (url.includes("/v2/bot/message/push")) {
      const body = JSON.parse(rawBody) as { to: string };
      lineMessages.push({ to: body.to, body: rawBody });
      return new Response("{}", { status: 200 });
    }
    throw new Error("Scenario test reached an unexpected external endpoint");
  });
  vi.stubGlobal("fetch", fetchMock);
  return { emails, lineMessages, rejectedEmailRecipients, rejectedEmails, fetchMock };
}

/** 実行時刻が来ている予約だけを最後まで進める。未来の催促や期限切れの予約は進めない。 */
export async function runDueScheduledFunctions(t: ScenarioTest) {
  vi.advanceTimersByTime(0);
  await t.finishInProgressScheduledFunctions();
}

/**
 * すぐに実行される予約を、その中で新しく予約された分も含めて、なくなるまで進める。
 * 未来の時刻の予約（催促や期限切れ）は進めない。
 */
export async function drainDueScheduledFunctions(t: ScenarioTest) {
  for (let round = 0; round < 50; round += 1) {
    await runDueScheduledFunctions(t);
    const dueJobs = await t.run(async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").collect()).filter(
        (job) => job.state.kind === "pending" && job.scheduledTime <= Date.now(),
      ),
    );
    if (dueJobs.length === 0) return;
  }
  throw new Error("Scheduled functions did not settle");
}

/** 送信待ちの通知を、定期実行と同じ入口（送信直前の確認を含む）から配送する。 */
export async function deliverPendingNotifications(t: ScenarioTest) {
  await vi.advanceTimersByTimeAsync(NOTIFICATION_OUTBOX_ENQUEUE_DELAY_MS);
  await t.finishInProgressScheduledFunctions();
  let settled = false;
  const delivery = t.action(internal.notificationOutbox.actions.processPending, {}).finally(() => {
    settled = true;
  });
  // メールは一定の間隔を空けて送る。配送が終わるまで、その間隔ずつ時刻を進める。
  // 1回の配送で扱う件数には上限があるため、進める回数もその件数までにする。
  for (let step = 0; step < NOTIFICATION_OUTBOX_WORKER_BATCH_SIZE && !settled; step += 1) {
    await vi.advanceTimersByTimeAsync(RESEND_EMAIL_SEND_INTERVAL_MS);
  }
  await delivery;
  await t.finishInProgressScheduledFunctions();
}

/** 予約された時刻まで時計を進め、その時刻に実行される予約を最後まで進める。 */
export async function advanceToAndRunScheduledFunctions(t: ScenarioTest, at: number) {
  const delay = at - Date.now();
  if (delay < 0) throw new Error("Scenario clock cannot move backwards");
  vi.advanceTimersByTime(delay);
  await t.finishInProgressScheduledFunctions();
}
