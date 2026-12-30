import { MAX_SHIFT_TYPE_OPTIONS } from "./_lib/submissionPatternConstants";
import { ORGANIZATION_PLAN_LIMITS } from "./organizationBilling/planLimits";

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

export const MAGIC_LINK_DEFAULT_TTL_MS = DAY_MS;
export const STAFF_SESSION_TTL_MS = 14 * DAY_MS;
export const STAFF_SESSION_EXPIRY_RECOVERY_BATCH_SIZE = 50;
export const LINE_LINK_TOKEN_TTL_MS = 72 * HOUR_MS;
// メール経由の発行で既存tokenを使い回すのに必要な残り有効期間。同時に届くメールのリンクをそろえつつ、短命なリンクは送らない。
export const LINE_LINK_TOKEN_REUSE_MIN_REMAINING_MS = 48 * HOUR_MS;
export const LINE_WEBHOOK_MESSAGE_RECEIPT_RETENTION_MS = 30 * DAY_MS;
export const LINE_WEBHOOK_MESSAGE_RECEIPT_PRUNE_BATCH_SIZE = 100;
export const LINE_FRIENDSHIP_FANOUT_RETENTION_MS = 30 * DAY_MS;
export const LINE_FRIENDSHIP_FANOUT_BATCH_SIZE = 5;
export const LINE_FRIENDSHIP_FANOUT_LEASE_MS = MINUTE_MS;
export const LINE_FRIENDSHIP_FANOUT_MAX_ATTEMPTS = 8;
export const LINE_FRIENDSHIP_FANOUT_RECOVERY_BATCH_SIZE = 24;
export const LINE_FRIENDSHIP_FANOUT_PRUNE_BATCH_SIZE = 100;
export const LINE_ORGANIZATION_PERSON_ACTIVE_STAFF_MAX = 20;
// 削除済み店舗の所属履歴は現在所属の上限へ数えない一方、人物単位の履歴走査自体は有限で停止する。
export const LINE_ORGANIZATION_PERSON_STAFF_HISTORY_SCAN_LIMIT = 100;
export const LEGAL_CONSENT_TOKEN_TTL_MS = 30 * DAY_MS;
export const RATE_LIMIT_RETRY_FALLBACK_MS = MINUTE_MS;
export const RESEND_EMAIL_SEND_INTERVAL_MS = 600;
export const RESEND_EMAIL_SEND_TIMEOUT_MS = 10_000;
export const RESEND_RETRY_DELAY_PADDING_MS = 250;
export const SUBMIT_ACTION_GUARD_WINDOW_MS = MINUTE_MS;
export const NOTIFICATION_OUTBOX_WORKER_BATCH_SIZE = 10;
export const NOTIFICATION_OUTBOX_ENQUEUE_DELAY_MS = 1_000;
// Convex の Node action 上限より長く保ち、provider 呼び出し中の job を横取りしない。
export const NOTIFICATION_OUTBOX_PROCESSING_LEASE_MS = 15 * MINUTE_MS;
export const NOTIFICATION_OUTBOX_MAX_ATTEMPTS = 5;
export const NOTIFICATION_OUTBOX_RETRY_BASE_MS = MINUTE_MS;
export const NOTIFICATION_OUTBOX_RETRY_MAX_MS = HOUR_MS;
export const NOTIFICATION_DELIVERY_EVENT_RETENTION_MS = 90 * DAY_MS;
export const NOTIFICATION_DELIVERY_EVENT_PRUNE_BATCH_SIZE = 100;
export const RESEND_DELAYED_FAILURE_GRACE_MS = 30 * MINUTE_MS;
export const RESEND_DELAYED_FAILURE_RECOVERY_BATCH_SIZE = 100;
export const NOTIFICATION_FAILURE_INBOX_RETENTION_MS = 30 * DAY_MS;
export const NOTIFICATION_FAILURE_INBOX_EXPIRE_BATCH_SIZE = 100;
export const NOTIFICATION_OUTBOX_TERMINAL_PAYLOAD_RETENTION_MS = 30 * DAY_MS;
export const NOTIFICATION_OUTBOX_TERMINAL_REDACTION_BATCH_SIZE = 100;
// 店舗の通知可能manager状態を判定するために読み取るactive manager上限。
export const SHOP_MANAGER_NOTIFICATION_RECIPIENT_SCAN_LIMIT = 20;
// 募集・確定通知は対象を永続化し、この件数ずつcursorを進める。
export const NOTIFICATION_FANOUT_BATCH_SIZE = 10;
export const NOTIFICATION_FANOUT_SCOPE_LIMIT = ORGANIZATION_PLAN_LIMITS.pro.maxPeople;
export const NOTIFICATION_FANOUT_CANCELLATION_BATCH_SIZE = 20;
// cron一回で再予約するfanout operation上限。予約漏れと期限切れleaseをboundedに回収する。
export const NOTIFICATION_FANOUT_RECOVERY_BATCH_SIZE = 20;
// Node action上限より長く保ち、中断時だけ通常schedulerから回収する。
export const NOTIFICATION_FANOUT_PROCESSING_LEASE_MS = 15 * MINUTE_MS;

export const SHIFT_BOARD_STAFF_LIMIT = 200;
export const DASHBOARD_ANNOUNCEMENT_CANDIDATE_LIMIT = 100;
export const DASHBOARD_RESPONSE_COUNT_LIMIT = 1000;
export const DASHBOARD_CURRENT_RECRUITMENT_SCAN_LIMIT = 500;
export const DASHBOARD_OPEN_RECRUITMENT_SCAN_LIMIT = 500;
export const DASHBOARD_RECRUITMENT_CANDIDATE_GROUP_LIMIT = 100;
// 組織横断シフト一覧は一店舗でも募集・staff・legacy提出を合わせて多数読むため、
// 店舗cursorを一件ずつ進めて単一queryのworkを固定上限内に保つ。
export const APP_ORGANIZATION_RECRUITMENT_SHOP_PAGE_SIZE = 1;
// 全店舗表示の過去シフトは、各店舗からこの件数だけ候補を取得して組織内の直近分へ絞る。
// 直近N件の全体候補は各店舗の直近N件に必ず含まれるため、schemaのdenormalizeなしでboundedに取得できる。
export const APP_ORGANIZATION_PAST_RECRUITMENT_PREVIEW_LIMIT = 5;
// recruitmentStats欠損時は正確な提出数ではなく、安全に確認できた下限値を返す。
// 一募集あたり1件とoverflow検知用1件に絞り、最悪時も単一queryのdocument read上限内に収める。
export const APP_ORGANIZATION_RECRUITMENT_LEGACY_SUBMISSION_COUNT_LIMIT = 1;
// ユーザー詳細で削除済み店舗の履歴を含む店舗所属を安全に走査する上限。
export const ORGANIZATION_USER_DETAIL_STAFF_SCAN_LIMIT = 100;
// 50件の一括スタッフ追加でも、同一メールの人物履歴を一transactionで安全に分類できる上限。
export const ORGANIZATION_PERSON_EMAIL_HISTORY_SCAN_LIMIT = 20;
// ユーザー詳細へ返す同一組織店舗を安全に走査する上限。
export const ORGANIZATION_USER_DETAIL_SHOP_SCAN_LIMIT = 100;
// 人物削除を単一transactionで確定できる、今日以降のシフト割当上限。
export const ORGANIZATION_PERSON_REMOVAL_ASSIGNMENT_LIMIT = 500;
// 店舗所属変更時に、open募集の回答数をactiveなシフト対象staffだけで再計算できる上限。
export const SHOP_MEMBERSHIP_STATS_OPEN_RECRUITMENT_LIMIT = 50;
export const SHOP_MEMBERSHIP_STATS_ACTIVE_STAFF_LIMIT = 200;
export const SHOP_MEMBERSHIP_STATS_RECALCULATION_WORK_LIMIT = 8_000;
// 一人の利用者が自分で作成して保持できる組織数。招待による所属は数えない。
export const ORGANIZATION_SELF_CREATED_LIMIT = 3;
// 組織作成の日次上限。同時保持数は上記で決まるため、ここでは作り直しの回数だけを抑える。
export const ORGANIZATION_CREATE_DAILY_LIMIT = 10;
export const SHIFT_BOARD_SHIFT_REQUEST_LIMIT = 2000;
export const SHIFT_ASSIGNMENT_LIMIT = 2000;
// シフトの自動作成が参考にする、直近に確定した募集の数。
// 1つの募集で読むのは勤務、希望、提出の各上限までで、3つの募集を読んでも1回の実行の読み取り上限に収まる。
export const AUTO_CREATE_HISTORY_RECRUITMENT_LIMIT = 3;
// スタッフ個別通知の再送上限。actorを替えた回避も組織単位の上限で抑止する。
export const STAFF_NOTIFICATION_RESEND_ACTOR_DAILY_LIMIT = 10;
export const STAFF_NOTIFICATION_RESEND_ORGANIZATION_DAILY_LIMIT = 20;
// 宛先を替えた回避も、organization（legacy店舗ではshop）×通知種別の配送対象数で抑止する。
export const STAFF_NOTIFICATION_RESEND_SCOPE_TARGET_SHORT_LIMIT = 200;
export const STAFF_NOTIFICATION_RESEND_SCOPE_TARGET_DAILY_LIMIT = 1000;
export const NOTIFICATION_RESEND_COOLDOWN_MS = 10 * MINUTE_MS;
// canonical人物の最大20所属と所属履歴の照合を含めてread上限内に収める、
// 1staffあたりの有限走査上限。
// 上限まで到達した場合は、未走査履歴を取りこぼさないよう安全側のcooldownを返す。
export const NOTIFICATION_RESEND_COOLDOWN_HISTORY_SCAN_LIMIT = 180;
export const RECRUITMENT_DUPLICATE_SCAN_LIMIT = 500;
export const OPEN_RECRUITMENT_NOTIFICATION_LIMIT = 50;
// スタッフ個別の確定シフト再送で、一度の操作に固定できる募集数。
export const CURRENT_SHIFT_NOTIFICATION_LIMIT = 40;
// 時間で提出する募集と、出勤日だけを提出する募集の1回の提出件数。どちらも1日1件に限る。
export const SHIFT_REQUESTS_PER_SUBMISSION_LIMIT = 31;
// 希望シフトに添える日付ごとのメモ。管理画面の2行表示とSPの折り返しで読める長さに収める。
export const SHIFT_DATE_NOTE_MAX_LENGTH = 100;
export const SHIFT_BOARD_TIME_UNIT_MINUTES = 30;
// 未認証のLINE OAuth callback全体で、無効stateによるDB lookupを抑止する上限。
export const LINE_LINK_REDEEM_GLOBAL_LIMIT = 100;
// 72時間内に異常発行されたtokenを一transactionで安全に失効できる上限。
export const LINE_LINK_ACTIVE_TOKEN_SCAN_LIMIT = 100;
export const STAFF_REGISTRATION_PENDING_LIMIT = 20;
export const STAFF_REGISTRATION_DAILY_DIGEST_PENDING_PAGE_SIZE = 100;
export const STAFF_REGISTRATION_DAILY_DIGEST_MANAGER_LIMIT = 20;
export const SHOP_NAME_MAX_LENGTH = 80;
export const ORGANIZATION_NAME_MAX_LENGTH = 80;
// 作成時の初期値にだけ使い、編集時は強制しない。
export const ORGANIZATION_NAME_SUFFIX = "グループ";
export const PERSON_NAME_MAX_LENGTH = 80;
export const SHIFT_TYPE_NAME_MAX_LENGTH = 30;
export const EMAIL_MAX_LENGTH = 254;
export const STAFF_ADD_ENTRIES_MAX = 50;
export const RECRUITMENT_PERIOD_DAYS_MAX = 31;
// 勤務パターンで提出する募集は、1日に複数のパターンを選べる。
// そのため1回の提出件数は「募集期間の最大日数×勤務パターンの最大件数」まで受け付ける。
// 募集ごとの実際の上限（その募集の日数×パターン数）は、期間内の日付と同じ日の同じパターンの重複を拒否する検証で守る。
export const SHIFT_TYPE_SELECTIONS_PER_SUBMISSION_LIMIT = RECRUITMENT_PERIOD_DAYS_MAX * MAX_SHIFT_TYPE_OPTIONS;
// 提出時の検証で1スタッフ1日1件に限るため、募集あたりのメモは「スタッフ数×募集日数」を超えない。
export const SHIFT_BOARD_DATE_NOTE_LIMIT = SHIFT_BOARD_STAFF_LIMIT * RECRUITMENT_PERIOD_DAYS_MAX;
export const FEATURE_REQUEST_COMMENT_MAX_LENGTH = 200;
export const FEATURE_REQUEST_REQUEST_ID_MAX_LENGTH = 64;
export const FEATURE_REQUEST_LIST_LIMIT = 50;
export const LINE_WEBHOOK_BODY_MAX_BYTES = 1024 * 1024;
export const LINE_WEBHOOK_EVENT_MAX_COUNT = 100;
export const LINE_WEBHOOK_MESSAGE_REQUEST_LIMIT = 100;
/** 一つのprovider userへ明示連携できるactive organization link上限。 */
export const LINE_PROVIDER_ACTIVE_ORGANIZATION_LINK_MAX = 50;
/** staged dual-write中に一provider userへ存在し得るlegacy店舗projectionのbounded scan上限。 */
export const LINE_LEGACY_ACTIVE_ACCOUNT_SCAN_MAX =
  LINE_PROVIDER_ACTIVE_ORGANIZATION_LINK_MAX * LINE_ORGANIZATION_PERSON_ACTIVE_STAFF_MAX;
/** @deprecated canonical link上限にはLINE_PROVIDER_ACTIVE_ORGANIZATION_LINK_MAXを使う。 */
export const LINE_USER_ACTIVE_ACCOUNT_MAX = LINE_PROVIDER_ACTIVE_ORGANIZATION_LINK_MAX;
export const RESEND_WEBHOOK_BODY_MAX_BYTES = 64 * 1024;
export const STRIPE_WEBHOOK_BODY_MAX_BYTES = 128 * 1024;
export const STRIPE_WEBHOOK_SIGNATURE_MAX_LENGTH = 4096;
export const STRIPE_WEBHOOK_EVENT_RETENTION_MS = 90 * DAY_MS;
export const STRIPE_OPERATION_RETENTION_MS = 90 * DAY_MS;
export const STRIPE_OPERATION_PROCESSING_LEASE_MS = 15 * MINUTE_MS;
export const STRIPE_OPERATION_MAX_ATTEMPTS = 8;
export const CONTACT_NAME_MAX_LENGTH = 100;
export const CONTACT_ORGANIZATION_MAX_LENGTH = 100;
export const CONTACT_MESSAGE_MAX_LENGTH = 2000;
export const CONTACT_TURNSTILE_TOKEN_MAX_LENGTH = 2048;
export const CONTACT_HTTP_BODY_MAX_BYTES = 16 * 1024;
export const CONTACT_TURNSTILE_GLOBAL_SHORT_LIMIT = 100;
export const STAFF_REGISTRATION_TURNSTILE_TOKEN_MAX_LENGTH = 2048;
export const STAFF_REGISTRATION_HTTP_BODY_MAX_BYTES = 8 * 1024;
// 公開登録はpending上限だけに依存せず、bot proof後の受付頻度も複数の安定keyで制限する。
export const STAFF_REGISTRATION_EMAIL_SHORT_LIMIT = 3;
export const STAFF_REGISTRATION_EMAIL_DAILY_LIMIT = 10;
export const STAFF_REGISTRATION_LINK_SHORT_LIMIT = 5;
export const STAFF_REGISTRATION_LINK_DAILY_LIMIT = 40;
export const STAFF_REGISTRATION_IP_SHORT_LIMIT = 10;
export const STAFF_REGISTRATION_IP_DAILY_LIMIT = 100;
export const STAFF_REGISTRATION_GLOBAL_SHORT_LIMIT = 100;
// 参加申請のメール確認。コードは短命にし、総当たりは桁数ではなく試行回数の上限で止める。
export const STAFF_REGISTRATION_VERIFICATION_CODE_LENGTH = 6;
export const STAFF_REGISTRATION_VERIFICATION_CODE_TTL_MS = 10 * MINUTE_MS;
export const STAFF_REGISTRATION_VERIFICATION_MAX_FAILED_ATTEMPTS = 5;
// 1回の申請で送れる確認コードの総数（初回を含む）。超えたら入力からやり直す。
export const STAFF_REGISTRATION_VERIFICATION_MAX_SENDS = 5;
// 同じ店舗の同じメールアドレスへ確認コードを送る最短間隔。初回は待たない。
export const STAFF_REGISTRATION_VERIFICATION_RESEND_INTERVAL_MS = MINUTE_MS;
// 確認が済まなかった名前とメールアドレスを、コードの期限切れからこの時間で削除する。
export const STAFF_REGISTRATION_VERIFICATION_RETENTION_AFTER_EXPIRY_MS = HOUR_MS;
export const STAFF_REGISTRATION_VERIFICATION_PRUNE_BATCH_SIZE = 100;
// 全角や空白まじりの入力を受けるため、正規化前の文字数だけを緩く制限する。
export const STAFF_REGISTRATION_VERIFICATION_CODE_INPUT_MAX_LENGTH = 32;
// コード確認と再送は申請1件につき複数回呼ばれるため、受付用とは別のbudgetで入口を制限する。
export const STAFF_REGISTRATION_VERIFICATION_IP_SHORT_LIMIT = 30;
export const STAFF_REGISTRATION_VERIFICATION_GLOBAL_SHORT_LIMIT = 300;
// 承認依頼digestの通知期間。最新依頼からこの期間を過ぎたら通知しない（日次cronでは通常1回）
export const STAFF_REGISTRATION_DIGEST_WINDOW_MS = DAY_MS;

// シフト確定催促リマインダーで一度に通知するマネージャーの上限
export const SHIFT_CONFIRMATION_REMINDER_MANAGER_LIMIT = 20;

// 初回店舗登録後の本番募集リマインダーで一度に通知するマネージャーの上限
export const SHOP_ACTIVATION_REMINDER_MANAGER_LIMIT = 20;

// 失敗通知リマインダーの通知期間。最新の失敗からこの期間を過ぎたら通知しない（日次cronでは通常1回）
export const NOTIFICATION_FAILURE_REMINDER_WINDOW_MS = DAY_MS;
export const NOTIFICATION_FAILURE_REMINDER_PENDING_PAGE_SIZE = 100;
export const NOTIFICATION_FAILURE_REMINDER_MANAGER_LIMIT = 20;

// 店舗がいつも1件持つ、「シンプル」表示だけが使う既定のポジションの名前。画面、通知、出力には出さない。
export const DEFAULT_POSITION_NAME = "シフト";
export const DEFAULT_POSITION_COLOR = "#60a5fa";
// 「くわしく」表示で使うポジションとして、店舗を作ったときに1件作るポジションの名前。色は既定と同じ。
export const INITIAL_DETAIL_POSITION_NAME = "勤務";
// 画面は、勤務の中の休憩を、名前が「休憩」の特別なポジションとして扱う（src/domains/shift/constants.tsのBREAK_POSITION）。
// 見分けられなくなるため、ポジション名には使えない。
export const BREAK_POSITION_NAME = "休憩";
// 既存の読み手はpositionsを50件の窓で読む。画面で選び分けられる数に収めるため、有効な件数を10件までにする。
export const POSITION_ACTIVE_LIMIT = 10;
export const POSITION_NAME_MAX_LENGTH = 20;
// 同じ名前で足したポジションを戻すときに読む、削除済みのポジションの件数。作成が新しいものから読み、超えた分は戻さずに新しく作る。
export const POSITION_RESTORE_SCAN_LIMIT = 50;
// ポジションの色は自由入力にせず、シフト表で見分けられる用意済みの色から選ぶ。
// 色の上には白い文字を載せる。明るい色でそろえつつ、白い文字が沈む黄・青緑・黄緑・水色は一段濃くしている。
// グレー（#94a3b8）は入れない。シフト表で削除したポジションを示す灰色と取り違えやすいためである。
export const POSITION_COLOR_PALETTE = [
  "#60a5fa",
  "#fb923c",
  "#a78bfa",
  "#f472b6",
  "#eda40a",
  "#14b8a6",
  "#f87171",
  "#78bd14",
  "#06b6d4",
] as const;
// 以前の色の一覧。保存済みのポジションと、確定した時点のポジションに残っている。
// 選択肢には出さないが、保存では受け付け、画面にもそのままの色で表示する。
// 今の色との対応は並びでは決まらない。対応が要る所は、色の組を自分で持つ。
export const LEGACY_POSITION_COLOR_PALETTE = [
  "#3b82f6",
  "#c2410c",
  "#7c3aed",
  "#db2777",
  "#b45309",
  "#0f766e",
  "#dc2626",
  "#475569",
  "#4d7c0f",
  "#0e7490",
] as const;
// テンプレート: 曜日ごとのテンプレートに、祝日や年末年始のような日のテンプレートを足しても、一覧で選び分けられる件数に収める。
export const SHIFT_DAY_TEMPLATE_LIMIT = 10;
export const SHIFT_DAY_TEMPLATE_NAME_MAX_LENGTH = 20;
export const SHIFT_DAY_TEMPLATE_REQUIRED_COUNT_MAX = 50;
// 時間指定の必要人数は、1本のバーが1人分を表す。1つのテンプレートに置けるバーと、1ポジションで同時に重なるバーに上限を持つ。
export const SHIFT_DAY_TEMPLATE_BAR_LIMIT = 200;
export const SHIFT_DAY_TEMPLATE_CONCURRENT_BAR_LIMIT = 50;
// 祝日の表の更新で、1年分として受け付ける件数。
export const NATIONAL_HOLIDAY_YEAR_LIMIT = 50;
export const NATIONAL_HOLIDAY_NAME_MAX_LENGTH = 30;
// 1つの勤務に入れられる休憩の件数。画面では件数を気にせず入れられるよう、負荷を防ぐための大きめの値にする。
export const SHIFT_ASSIGNMENT_BREAK_LIMIT = 20;
export const SHIFT_BREAK_RULE_MAX_MINUTES = 24 * 60;
// AIサポートへ渡す店の状況。保存もログ出力もしないが、外部へ渡す将来の入力として上限を持つ。
export const SHIFT_SETUP_ASSIST_SITUATION_MAX_LENGTH = 500;
export const SHIFT_SETUP_ASSIST_SHORT_LIMIT = 5;
// シフトのAI作成。外部のAIの利用料がかかるため、続けて押す回数と、1つの募集で作成できる回数を抑える。
export const AI_SHIFT_DRAFT_SHORT_LIMIT = 2;
// 1つの募集（シフト）でAIが作成できる回数の既定。時間がたっても戻らない。環境変数のAI_SHIFT_DRAFT_RECRUITMENT_LIMITで変えられる。
export const AI_SHIFT_DRAFT_RECRUITMENT_LIMIT_DEFAULT = 5;
// 環境変数で設定できる回数の最大。使った回の記録を、この件数まで読んで数えるため、上限を持つ。
export const AI_SHIFT_DRAFT_RECRUITMENT_LIMIT_MAX = 1000;
