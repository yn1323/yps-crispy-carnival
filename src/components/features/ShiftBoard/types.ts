import type { Id } from "@/convex/_generated/dataModel";
import type { DayRequirements } from "@/convex/shiftSetup/dayTemplates";
import type { ShiftSubmissionPattern } from "@/convex/shop/schemas";
import type { StaffSortMode, TimeRange } from "@/src/domains/shift/types";

export type ShiftBoardData = {
  shopId: Id<"shops">;
  /**
   * シフト表を開くときの表示。trueは「くわしく」、falseは「シンプル」。
   * 募集の記録、保存済みの勤務（あれば「シンプル」）、店舗が最後に選んだ表示の順でサーバーが決める。決まらなければnull。
   */
  shiftDetailMode?: boolean | null;
  /** 店舗が選んだスタッフの並び替え。まだ選んでいない店舗は「勤務時間順」。 */
  shiftStaffSortMode?: StaffSortMode;
  /** スタッフのページで決めた並び順。画面の並びと出力の両方に使う。 */
  exportStaffOrder?: Id<"staffs">[];
  canWriteBusinessData: boolean;
  businessWriteBlockReason: "paymentResultPending" | "usageLimitExceeded" | "usageLimitEvaluationUnavailable" | null;
  recruitment: {
    editVersion?: number;
    _id: Id<"recruitments">;
    periodStart: string;
    periodEnd: string;
    deadline: string;
    shopClosedDates: string[];
    status: "open" | "confirmed";
    confirmedAt: number | null;
    reminderScheduledAt: number | null;
    lastReminderSentAt: number | null;
    draftSavedAt: number | null;
    /** 保存した下書きに、自動作成した勤務が含まれるか。確定の計測に使う。 */
    draftAutoCreated: boolean;
    /** この募集で記録した表示。下書きの保存と表示の切り替えで記録する。まだ記録がなければnull。 */
    shiftDetailMode?: boolean | null;
  };
  submissionPattern: ShiftSubmissionPattern;
  staffs: Array<{
    _id: Id<"staffs">;
    name: string;
    isRemoved?: boolean;
    isSubmitted: boolean;
    createdAt?: number;
    wasSubmittedAtDraft: boolean;
    /** 有効な管理者かどうか。未提出の管理者へシフト対象外の設定を案内するために使う。 */
    isManager?: boolean;
  }>;
  requestedSlots: Array<{
    staffId: Id<"staffs">;
    date: string;
    startTime: string;
    endTime: string;
    optionId?: string | null;
  }>;
  requestedDates: Array<{
    staffId: Id<"staffs">;
    date: string;
  }>;
  shiftAssignments: Array<{
    staffId: Id<"staffs">;
    date: string;
    startTime: string;
    endTime: string;
    positionId: Id<"positions">;
    optionId?: string | null;
    breaks?: Array<{ startTime: string; endTime: string }>;
  }>;
  /**
   * 有効なポジションのあとに、削除したあとも勤務が使っているポジションを、削除済みの印（isDeleted）付きで並べる。
   * 削除済みのポジションは、すでにある勤務の表示にだけ使う。
   */
  positions: Array<{
    _id: Id<"positions">;
    name: string;
    color: string;
    isDefault: boolean;
    isDeleted?: boolean;
  }>;
  timeRange: TimeRange;
};

/** シフト表の「くわしく」表示に使う、日ごとの必要人数、店舗の設定、スタッフの属性。 */
export type ShiftBoardStaffingData = {
  breakRule: { minWorkMinutes: number; breakMinutes: number } | null;
  /** ポジションごとの値（担当外、見習い、リーダー）を持つスタッフ。一人前のポジションと、値のないスタッフは含まない。 */
  staffProfiles: Array<{
    staffId: Id<"staffs">;
    positionSkills: Array<{ positionId: Id<"positions">; level: "unavailable" | "newcomer" | "lead" }>;
  }>;
  /** シフトのAI作成を使える環境か。 */
  isAiDraftConfigured: boolean;
  /** この募集で、AIでの作成をあと何回使えるか。 */
  aiDraftRemainingCount: number;
  /** 確定済みで、テンプレートの当て直しとその日だけの変更ができない。 */
  isLocked: boolean;
  /** その日に当てられるテンプレート。 */
  templates: Array<{ _id: Id<"shiftDayTemplates">; name: string }>;
  /** 募集期間の全日。requirementsがnullの日は未設定として扱う。 */
  days: Array<{
    date: string;
    source: "confirmed" | "dateCustom" | "dateTemplate" | "dateNone" | "holiday" | "weekday" | "none";
    templateId: Id<"shiftDayTemplates"> | null;
    templateName: string | null;
    requirements: DayRequirements<Id<"positions">> | null;
  }>;
};
