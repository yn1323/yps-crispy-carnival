/** 本人用BFFとの契約。集計DTOへ問い合わせの個人情報を混ぜない。 */
export type AnalyticsMetric = "registered" | "submitted" | "confirmed";
export type AnalyticsRangeDays = 7 | 30 | 90;
export type AnalyticsCountsDto = Record<AnalyticsMetric, number>;
export type AnalyticsDayStatus = "before_start" | "pending" | "running" | "failed" | "complete" | "partial";
export type AnalyticsPageInfoDto = {
  cursor: string | null;
  continueCursor: string | null;
  isDone: boolean;
  pageSize: number;
  returnedCount: number;
};
/**
 * 日の終わりまでの直近14日に通知を受け付けた組織・店舗の数。管理者を含めた人数の区分ごとに数える。
 * 人数は集計した時点の値。集計時に記録しなかった日と、集計が終わっていない日はnull。
 */
export type AnalyticsEngagedCountsDto = Record<`min${AnalyticsMinStaff}`, { organizations: number; shops: number }>;
export type AnalyticsDayDto = {
  date: string;
  status: AnalyticsDayStatus;
  counts: AnalyticsCountsDto | null;
  engaged: AnalyticsEngagedCountsDto | null;
  observationStartAt: number | null;
  observationEndAt: number | null;
  computedAt: number | null;
  errorCode: string | null;
};
export type OverviewResponse = {
  kind: "overview";
  asOf: number;
  definitionVersion: number;
  startedAt: number | null;
  nextAggregationAt: number;
  range: { from: string; to: string; days: AnalyticsRangeDays };
  yesterday: AnalyticsDayDto;
  series: AnalyticsDayDto[];
  period: {
    status: "complete" | "partial" | "unavailable";
    counts: AnalyticsCountsDto | null;
    observedDays: number;
    observationStartAt: number | null;
  };
  billing: BillingOverviewDto;
};
export type AnalyticsShopRowDto = {
  shopId: string;
  name: string;
  organizationId: string | null;
  organizationName: string | null;
  registeredAt: number | null;
  isDeleted: boolean;
};
export type OrganizationBillingSummaryDto = {
  kind:
    | "trial"
    | "initialPaymentPending"
    | "pendingActivation"
    | "active"
    | "complimentary"
    | "scheduledChange"
    | "paymentTerminationPending";
  /** 現在利用中のプラン。トライアルと切替待ちでは未確定のためnull。 */
  plan: "free" | "standard" | "pro" | null;
  /** 選択済み・切替先・変更予定のプラン。 */
  targetPlan: "free" | "standard" | "pro" | null;
  /** トライアル終了日時または変更予定日時。 */
  dueAt: number | null;
};
/**
 * 店舗一覧の契約絞り込み。日次分析の契約状況カードと対応する。
 * paidはStandard・Pro、freeはFreeの有効な契約、pendingは初回支払い待ちと有効化待ち。
 */
export type ShopBillingFilter =
  | "trial"
  | "paid"
  | "free"
  | "complimentary"
  | "pending"
  | "scheduledChange"
  | "paymentTerminationPending";
/** 一覧の人数の絞り込み。管理者を含めて、この人数以上の組織・店舗だけにする。 */
export type AnalyticsMinStaff = 2 | 6;
/** 募集の提出方法。時間指定・日付選択・パターン選択に対応する。 */
export type SubmissionPatternKind = "time" | "dateOnly" | "shiftType";
/** 店舗一覧で問い合わせ前に気づきたい状態。 */
export type AnalyticsShopAttention = "shift_ended" | "inactive";
export type AnalyticsShopListRowDto = AnalyticsShopRowDto & {
  staffCount: number | null;
  /** スタッフ数のうち、組織の有効な管理者の数。スタッフ数を確認できない場合はnull。 */
  managerCount: number | null;
  latestShift: { periodStart: string; periodEnd: string; submissionPattern: SubmissionPatternKind } | null;
  /** 計測開始後に提出・確定を記録した最終日。 */
  lastActivityDate: string | null;
  /** 店舗宛の通知を最後に受け付けた時刻。取り消した通知は含めない。 */
  lastNotifiedAt: number | null;
  billing: OrganizationBillingSummaryDto | null;
  attention: AnalyticsShopAttention[];
};
export type BillingOverviewDto = {
  organizationCount: number;
  counts: Record<OrganizationBillingSummaryDto["kind"], number>;
  activeByPlan: Record<"free" | "standard" | "pro", number>;
  trialEndingWithin7Days: number;
  /** 走査上限に達し、件数が下限値であることを示す。 */
  isPartial: boolean;
};
export type ShopsResponse = {
  kind: "shops";
  asOf: number;
  rows: AnalyticsShopListRowDto[];
  pageInfo: AnalyticsPageInfoDto;
  /** 実績の内訳の対象期間。1日だけの内訳ではfromとtoが同じ日になる。 */
  scope: { from: string; to: string; metric: AnalyticsMetric } | null;
  scopeStatus: "current" | "available" | "unavailable" | "outside_retention";
};
export type AnalyticsOrganizationListRowDto = {
  organizationId: string;
  name: string;
  registeredAt: number;
  billing: OrganizationBillingSummaryDto | null;
  /** プラン上限と同じ数え方の利用人数。走査上限を超えて確定できない場合はnull。 */
  peopleCount: number | null;
  activeManagerCount: number | null;
  shopCount: number | null;
  /** 組織宛または所属店舗宛の通知を最後に受け付けた時刻。取り消した通知は含めない。 */
  lastNotifiedAt: number | null;
  /** 現在の店舗。登録の古い順に表示上限まで返す。 */
  shops: Array<{ shopId: string; name: string }>;
};
export type OrganizationsResponse = {
  kind: "organizations";
  asOf: number;
  rows: AnalyticsOrganizationListRowDto[];
  pageInfo: AnalyticsPageInfoDto;
};
export type StaffRowDto = {
  staffId: string;
  name: string;
  accountLinked: boolean;
  isManager: boolean;
  excludedFromShift: boolean;
  lineStatus: "unlinked" | "linked_following" | "linked_unfollowed" | "unavailable";
};
export type CycleRowDto = {
  recruitmentId: string;
  periodStart: string;
  periodEnd: string;
  deadline: string;
  /** 募集を作成した時刻。本体で募集を始めた日時に当たる。 */
  createdAt: number;
  status: "open" | "confirmed";
  confirmedAt: number | null;
  /** 募集を作成した時点の提出方法。店舗の現在の設定とは異なる場合がある。 */
  submissionPattern: SubmissionPatternKind;
};
export type CycleEvidenceDto = {
  recruitmentId: string;
  isDeleted: boolean;
  firstSubmittedAt: number | null;
  lastSubmittedAt: number | null;
  firstConfirmedAt: number | null;
  lastConfirmedAt: number | null;
  confirmedPeriodStartAt: number | null;
};
export type ShopDetailResponse = {
  kind: "shop";
  asOf: number;
  shop: AnalyticsShopRowDto;
  regularClosedDays: string[];
  submissionPattern: string;
  billing: OrganizationBillingSummaryDto | null;
  staff: StaffRowDto[];
  pageInfo: AnalyticsPageInfoDto;
  cycles: CycleRowDto[];
  activity: {
    startedAt: number | null;
    from: string;
    to: string;
    days: Array<{ date: string; registered: boolean; submitted: boolean; confirmed: boolean }>;
    evidence: CycleEvidenceDto[];
    hasMoreEvidence: boolean;
  };
};
export type StaffNotificationDto = {
  id: string;
  channel: "email" | "line";
  notificationKind: string;
  sendStatus: "queued" | "sent" | "failed" | "cancelled";
  deliveryStatus: "not_supported" | "unknown" | "delivered" | "delayed" | "failed" | "bounced" | "suppressed";
  requestedAt: number;
  sentAt: number | null;
  deliveredAt: number | null;
  failedAt: number | null;
};
export type StaffDetailResponse = {
  kind: "staff";
  asOf: number;
  shop: AnalyticsShopRowDto;
  staff: StaffRowDto & { email: string; personId: string; userId: string | null };
  memberships: Array<{ shopId: string; shopName: string; staffId: string; excludedFromShift: boolean }>;
  submissions: Array<CycleRowDto & { firstSubmittedAt: number | null; submittedAt: number | null }>;
  notifications: StaffNotificationDto[];
  pageInfo: AnalyticsPageInfoDto;
};
export type CycleDetailResponse = {
  kind: "cycle";
  asOf: number;
  shop: AnalyticsShopRowDto;
  cycle: CycleRowDto;
  currentSubmission: { numerator: number; denominator: number; rate: number | null } | null;
  currentSubmissionStatus: "available" | "scan_limit";
  confirmedBeforeStart: boolean | null;
  deadlineSubmissionRate: null;
};
export type FeatureRequestRowDto = {
  id: string;
  targetKind: "shop" | "organization";
  organizationId: string | null;
  organizationName: string | null;
  shopId: string | null;
  shopName: string;
  senderType: "manager" | "staff";
  comment: string;
  createdAt: number;
  isDeleted: boolean;
};
export type FeatureRequestsResponse = {
  kind: "requests";
  asOf: number;
  rows: FeatureRequestRowDto[];
  pageInfo: AnalyticsPageInfoDto;
};
export type FeatureRequestUpdateResponse = { kind: "requestUpdated"; id: string; isDeleted: boolean };
export type NotificationOutboxStatus = "pending" | "processing" | "sent" | "failed" | "cancelled";
export type NotificationCategory =
  | "recruitment"
  | "reminder"
  | "confirmation"
  | "lineInvite"
  | "legalConsent"
  | "manager"
  | "other";
export type RecruitmentPeriodDto = { recruitmentId: string; periodStart: string; periodEnd: string };
/** 宛先、本文、capability URL、dedupeKey、lease、providerの生エラーは含めない。 */
export type NotificationSearchRowDto = {
  id: string;
  createdAt: number;
  status: NotificationOutboxStatus;
  channel: "email" | "line";
  purpose: "business" | "billing";
  category: NotificationCategory;
  notificationContext: string;
  shop: { shopId: string; name: string; isDeleted: boolean } | null;
  organizationName: string | null;
  recipient: {
    kind: "staff" | "manager" | "invitation" | "none";
    name: string | null;
    /** 現在も同じ店舗に所属するスタッフだけ。詳細へのリンクに使う。 */
    staffId: string | null;
  };
  recruitment: RecruitmentPeriodDto | null;
  /** 削除済みの対象も含め、Outboxに記録された内部ID。 */
  ids: {
    organizationId: string;
    shopId: string | null;
    staffId: string | null;
    userId: string | null;
    recruitmentId: string | null;
    invitationId: string | null;
  };
  attemptCount: number;
  nextRunAt: number | null;
  sentAt: number | null;
  failedAt: number | null;
  cancelledAt: number | null;
  errorCode: string | null;
  cancelReason: string | null;
  deliverySuppressed: boolean;
  resendEmailId: string | null;
  /** スタッフ宛は通知履歴、それ以外はResendの配送問題から求める。記録がなければnull。 */
  deliveryStatus: StaffNotificationDto["deliveryStatus"] | null;
  deliveredAt: number | null;
  payloadRedacted: boolean;
};
export type NotificationSearchResponse = {
  kind: "notifications";
  asOf: number;
  mode: "filter" | "lookup";
  range: { from: string; to: string } | null;
  shop: AnalyticsShopRowDto | null;
  rows: NotificationSearchRowDto[];
  /** この要求で読み取った候補数。条件で除いた行を含む。 */
  scannedCount: number;
  pageInfo: AnalyticsPageInfoDto;
};
export type NotificationSummaryResponse = {
  kind: "notificationSummary";
  asOf: number;
  month: { month: string; email: number; line: number; shopCount: number; isPartial: boolean };
  failedLast7Days: { count: number; isPartial: boolean };
  delayed: { pending: number; processing: number; isPartial: boolean };
  lineQuota: {
    status: "normal" | "exceeded";
    remaining: number;
    totalQuota: number;
    checkedAt: number;
  } | null;
};
export type StaffTimelineEventType =
  | "staff_created"
  | "registration_requested"
  | "registration_reviewed"
  | "legal_consent_link_issued"
  | "legal_consent_link_used"
  | "legal_consented"
  | "submit_link_issued"
  | "view_link_issued"
  | "view_link_used"
  | "session_started"
  | "first_submitted"
  | "last_submitted"
  | "line_link_issued"
  | "line_link_used"
  | "line_linked"
  | "line_unlinked"
  | "line_unfollowed"
  | "notification_requested"
  | "feature_request_sent";
export type StaffTimelineEventDto = {
  at: number;
  type: StaffTimelineEventType;
  recruitment: RecruitmentPeriodDto | null;
  /** 種類ごとの安全な分類値。同意経路、通知種別、画面の種類などに限る。 */
  detail: string | null;
  /** 出来事の結果。参加申請は承認・却下、通知は`send.{送信状態}`または`delivery.{到達状態}`。 */
  status: string | null;
};
export type StaffTimelineResponse = {
  kind: "staffTimeline";
  asOf: number;
  events: StaffTimelineEventDto[];
  /** 表示件数の上限で古い出来事を省いた場合にtrue。 */
  isTruncated: boolean;
};
export type OrganizationEventDto = {
  id: string;
  occurredAt: number;
  action: string;
  actorName: string | null;
  actorUserId: string | null;
  targetKind: string | null;
  targetId: string | null;
  targetName: string | null;
  fromState: string | null;
  toState: string | null;
};
export type OrganizationEventsResponse = {
  kind: "organizationEvents";
  asOf: number;
  organizationId: string;
  organizationName: string;
  rows: OrganizationEventDto[];
  pageInfo: AnalyticsPageInfoDto;
};
export type MagicLinkDiagnosisReason =
  | "ok"
  | "duplicate_token"
  | "revoked"
  | "recruitment_mismatch"
  | "recruitment_deleted"
  | "staff_unavailable"
  | "shop_unavailable"
  | "recruitment_status"
  | "submit_cutoff"
  | "expired"
  | "used";
/** tokenとsession tokenは含めない。 */
export type MagicLinkLookupResponse = {
  kind: "magicLinkLookup";
  asOf: number;
  link: {
    id: string;
    accessKind: "submit" | "view";
    createdAt: number;
    expiresAt: number;
    usedAt: number | null;
    revokedAt: number | null;
    ids: {
      organizationId: string | null;
      shopId: string;
      staffId: string;
      personId: string | null;
      userId: string | null;
      recruitmentId: string;
    };
    /** 利用できない店舗・組織は名称を返さない。 */
    shopName: string | null;
    organizationName: string | null;
    shopAvailable: boolean;
    staff: { name: string | null; isDeleted: boolean; excludedFromShift: boolean } | null;
    recruitment: {
      periodStart: string;
      periodEnd: string;
      deadline: string;
      status: "open" | "confirmed";
      isDeleted: boolean;
    } | null;
    submitCutoffAt: number | null;
    /** 同じスタッフ・募集で現在残っている画面の記録。期限切れは削除済み。 */
    sessions: Array<{ createdAt: number; expiresAt: number; accessKind: "submit" | "view"; revokedAt: number | null }>;
    /** リンクを開いたときに`verifyToken`が返す結果と、その理由。 */
    diagnosis: {
      result: "ok" | "invalid_link" | "recruitment_deleted" | "submission_closed";
      reason: MagicLinkDiagnosisReason;
    };
  } | null;
};
/**
 * 分析用JSONの元データ。人物名、メールアドレス、パターン名、日付メモなどの自由記述を型に持たない。
 * 店舗名・組織名は画面の対応表だけに使い、ファイルには組織・店舗・スタッフ・ユーザーをDBのIDで出力する。
 */
export type ExportSubmissionPatternDto =
  | { kind: "time"; startTime: string; endTime: string }
  | { kind: "dateOnly" }
  | { kind: "shiftType"; options: Array<{ startTime: string; endTime: string }> };
export type ShopExportMemberDto = {
  staffId: string;
  /** アカウント連携済みの人物のユーザーID。未連携はnull。 */
  userId: string | null;
  /** 同じメールアドレスを持つ最も古いスタッフのID。店舗・組織をまたいで同じ人物を照合する。 */
  personKey: string;
  isManager: boolean;
  excludedFromShift: boolean;
  accountLinked: boolean;
  lineStatus: StaffRowDto["lineStatus"];
  joinedAt: number;
};
export type ShopExportSubmissionDto = {
  /** 現在の有効なスタッフでなければ、staffIdとpersonKeyはnull。 */
  staffId: string | null;
  personKey: string | null;
  firstSubmittedAt: number;
  lastSubmittedAt: number;
  /** 初回提出が提出期限の当日中だったか。 */
  firstSubmittedByDeadline: boolean;
  needsResubmission: boolean;
  /** 割当の走査が上限に達した募集ではnull。 */
  assigned: boolean | null;
};
export type ShopExportRecruitmentDto = {
  periodStart: string;
  periodEnd: string;
  deadline: string;
  createdAt: number;
  status: "open" | "confirmed";
  confirmedAt: number | null;
  confirmedBeforeStart: boolean | null;
  submissionPattern: ExportSubmissionPatternDto;
  shopClosedDateCount: number;
  editCount: number;
  reminderScheduledAt: number | null;
  reminderSentAt: number | null;
  draftSavedAt: number | null;
  /** 最後に提出数を更新した時点の提出人数とシフト対象人数。 */
  stats: { submittedCount: number; shiftTargetCount: number } | null;
  submissions: ShopExportSubmissionDto[];
  submissionsTruncated: boolean;
  assignment: { assignedStaffCount: number; assignmentCount: number; isTruncated: boolean };
};
export type ShopExportResponse = {
  kind: "shopExport";
  asOf: number;
  shop: {
    shopId: string;
    name: string;
    organizationId: string;
    organizationName: string;
    registeredAt: number;
    regularClosedDays: string[];
    submissionPattern: ExportSubmissionPatternDto;
  };
  usage: {
    analyticsStartedAt: number | null;
    staffCount: number | null;
    lastActivityDate: string | null;
    lastNotifiedAt: number | null;
    attention: AnalyticsShopAttention[];
    /** 直近90日のうち、提出・確定を記録した日。 */
    activeDays: Array<{ date: string; submitted: boolean; confirmed: boolean }>;
  };
  members: ShopExportMemberDto[];
  membersTruncated: boolean;
  recruitments: ShopExportRecruitmentDto[];
  recruitmentsTruncated: boolean;
};
export type OrganizationExportResponse = {
  kind: "organizationExport";
  asOf: number;
  organization: Omit<AnalyticsOrganizationListRowDto, "shops">;
  /** 現在の店舗。登録の古い順。 */
  shops: Array<{ shopId: string; name: string }>;
  shopsTruncated: boolean;
};
export type AnalyticsDashboardResponse =
  | OverviewResponse
  | ShopsResponse
  | OrganizationsResponse
  | ShopDetailResponse
  | StaffDetailResponse
  | CycleDetailResponse
  | FeatureRequestsResponse
  | NotificationSearchResponse
  | NotificationSummaryResponse
  | StaffTimelineResponse
  | OrganizationEventsResponse
  | MagicLinkLookupResponse
  | ShopExportResponse
  | OrganizationExportResponse;
