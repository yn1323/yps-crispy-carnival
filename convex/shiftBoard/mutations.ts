import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { toAuditRequestKey } from "../_lib/auditCorrelation";
import { isAiShiftDraftConfigured } from "../_lib/config";
import { isPastShiftPeriod, jstDayRangeMs } from "../_lib/dateFormat";
import { expectedConvexError, observedInternalMutation as internalMutation } from "../_lib/errorObservability";
import { managerMutation, resolveManagerShopAccessByTokenIdentifier } from "../_lib/functions";
import { rateLimit } from "../_lib/rateLimits";
import { assertRecruitmentEditVersion } from "../_lib/recruitmentEditing";
import { sha256Hex } from "../_lib/sha256";
import { normalizeExactAdjacentTimeAssignments, sortShiftBreaks } from "../_lib/shiftAssignmentNormalization";
import { shiftAssignmentBreakValidator, toShiftAssignmentCore } from "../_lib/shiftAssignmentValidators";
import { shiftStaffSortModeValidator } from "../_lib/shiftStaffSortMode";
import { normalizeEmail } from "../_lib/validation";
import { recordAnalyticsUsage } from "../analytics/record";
import { NOTIFICATION_FANOUT_SCOPE_LIMIT, SHIFT_ASSIGNMENT_LIMIT, SHIFT_BOARD_STAFF_LIMIT } from "../constants";
import { getPreviousConfirmationDelivery } from "../notification/confirmationDelivery";
import {
  buildConfirmationSnapshotsForStaffs,
  confirmationSnapshotMatchesAssignments,
} from "../notification/confirmationSnapshots";
import { ensureNotificationFanoutOperation } from "../notification/fanout";
import { getBusinessNotificationOrigin } from "../notificationOutbox/origin";
import { ensureDefaultPosition, filterDetailPositions } from "../position/service";
import { getActiveRecruitmentInShop } from "../recruitment/service";
import {
  listActivePositions,
  listDayTemplates,
  listDeletedPositionsInUse,
  listRecruitmentPositions,
  resolveRecruitmentStaffingDays,
  usesConfirmedPositions,
} from "../shiftSetup/service";
import { getActiveStaffInShop, isShiftTargetStaff } from "../staff/service";
import type { AiDraftSource } from "./autoCreate/ai/aiDraftPrompt";
import { countAiDraftRemaining, loadAiDraftSource } from "./autoCreateSource";
import { buildAssignmentIssue, SHIFT_ASSIGNMENT_VALIDATION, validateShiftAssignments } from "./validation";

const PAST_SHIFT_SAVE_ERROR = "過去のシフトは保存できません。";
const PAST_SHIFT_DETAIL_MODE_ERROR = "過去のシフトでは、表示を切り替えられません";
const PAST_SHIFT_NOTIFY_ERROR = "過去のシフトはスタッフに通知できません。";
const PREVIOUS_CONFIRMATION_NOTIFICATION_PROCESSING_ERROR =
  "前回の確定シフト通知を送信中です。\n少し時間をおいて、もう一度お試しください。";
const SHIFT_CONFIRMATION_OPERATION_VERSION = 1;

async function getUndeliveredPreviousConfirmationStaffIds(
  ctx: MutationCtx,
  args: {
    operationKey?: string;
    recruitmentId: Id<"recruitments">;
    shopId: Id<"shops">;
    staffIds: readonly Id<"staffs">[];
  },
) {
  const operationKey = args.operationKey;
  if (!operationKey) {
    return {
      undeliveredStaffIds: new Set<Id<"staffs">>(),
      queuedStaffIds: new Set<Id<"staffs">>(),
    };
  }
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
    return {
      undeliveredStaffIds: new Set<Id<"staffs">>(),
      queuedStaffIds: new Set<Id<"staffs">>(),
    };
  }

  const operationStaffIds = new Set(operation.targetStaffIds);
  const deliveryStates = await Promise.all(
    args.staffIds.flatMap((staffId) =>
      operationStaffIds.has(staffId)
        ? [getPreviousConfirmationDelivery(ctx, operation, staffId).then(({ state }) => ({ staffId, state }))]
        : [],
    ),
  );
  if (deliveryStates.some(({ state }) => state === "processing")) {
    throw expectedConvexError("stale_state", PREVIOUS_CONFIRMATION_NOTIFICATION_PROCESSING_ERROR);
  }
  return {
    undeliveredStaffIds: new Set(
      deliveryStates.flatMap(({ staffId, state }) => (state === "undelivered" || state === "queued" ? [staffId] : [])),
    ),
    queuedStaffIds: new Set(deliveryStates.flatMap(({ staffId, state }) => (state === "queued" ? [staffId] : []))),
  };
}

async function buildConfirmationNotificationOperationKey(args: {
  organizationId: string;
  shopId: string;
  shopName: string;
  recruitmentId: string;
  periodStart: string;
  periodEnd: string;
  purpose: "confirm" | "resend";
  recipients: Array<{ staffId: string; name: string; email: string; snapshotSignature: string }>;
}) {
  const semanticInput = JSON.stringify({
    version: SHIFT_CONFIRMATION_OPERATION_VERSION,
    organizationId: args.organizationId,
    shopId: args.shopId,
    shopName: args.shopName,
    recipient: {
      kind: "recruitment",
      recruitmentId: args.recruitmentId,
      staffs: [...args.recipients].sort((a, b) => a.staffId.localeCompare(b.staffId)),
    },
    purpose: `shift.confirmation.${args.purpose}`,
    periodStart: args.periodStart,
    periodEnd: args.periodEnd,
  });
  return await sha256Hex(semanticInput);
}

async function scheduleSupplementalConfirmationResends(
  ctx: MutationCtx,
  args: {
    recruitment: Doc<"recruitments">;
    shopId: Id<"shops">;
    targetStaffIds: readonly Id<"staffs">[];
  },
) {
  const activeOperations = (
    await Promise.all(
      (["pending", "processing"] as const).map((status) =>
        ctx.db
          .query("notificationFanoutOperations")
          .withIndex("by_recruitmentId_status", (q) => q.eq("recruitmentId", args.recruitment._id).eq("status", status))
          .take(NOTIFICATION_FANOUT_SCOPE_LIMIT + 1),
      ),
    )
  ).flat();
  if (activeOperations.length > NOTIFICATION_FANOUT_SCOPE_LIMIT) {
    throw new Error("Notification fanout scope exceeds the supported limit");
  }
  const activeSupplementalStaffIds = new Set(
    activeOperations.flatMap((operation) =>
      operation.kind === "confirmation" &&
      operation.supersedesActiveOperations === false &&
      operation.confirmationOperationKeyAtOrigin ===
        (args.recruitment.lastConfirmationNotificationOperationKey ?? null) &&
      operation.recruitmentDraftSavedAtAtOrigin === (args.recruitment.draftSavedAt ?? null) &&
      operation.targetStaffIds.length === 1
        ? operation.targetStaffIds
        : [],
    ),
  );
  const operationGroupKey = crypto.randomUUID();
  const notificationOrigin = await getBusinessNotificationOrigin(ctx, { shopId: args.shopId });
  let scheduledStaffCount = 0;

  for (const staffId of args.targetStaffIds) {
    if (activeSupplementalStaffIds.has(staffId)) continue;
    // 通常の個別再送と同じoperation/dedupe契約を使い、完了済みcanonical operationと共存させる。
    const operationKey = `shift.confirmation.staff-resend:v1:${args.recruitment._id}:${staffId}:${operationGroupKey}`;
    const { operation, created } = await ensureNotificationFanoutOperation(ctx, {
      operationKey,
      kind: "confirmation",
      purpose: "confirmation_resend",
      recruitmentId: args.recruitment._id,
      shopId: args.shopId,
      targetStaffIds: [staffId],
      dedupeSuffix: `staff-resend:${operationGroupKey}`,
      supersedeActiveOperations: false,
      confirmationOperationKeyAtOrigin: args.recruitment.lastConfirmationNotificationOperationKey ?? null,
      recruitmentDraftSavedAtAtOrigin: args.recruitment.draftSavedAt ?? null,
      ...notificationOrigin,
    });
    if (!created) continue;

    const scheduledFunctionId = await ctx.scheduler.runAfter(
      0,
      internal.notification.actions.sendShiftConfirmationEmails,
      {
        recruitmentId: args.recruitment._id,
        isResend: true,
        fanoutOperationId: operation._id,
        ...notificationOrigin,
      },
    );
    await ctx.db.patch(operation._id, { scheduledFunctionId });
    scheduledStaffCount += 1;
  }
  return scheduledStaffCount;
}

/**
 * 募集の保存済みの勤務をすべて読む。
 * 一部だけを置き換えたり消したりしないよう、上限を超える募集では処理ごと受け付けない。
 */
async function listSavedAssignments(ctx: MutationCtx, recruitmentId: Id<"recruitments">) {
  const assignments = await ctx.db
    .query("shiftAssignments")
    .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", recruitmentId))
    .take(SHIFT_ASSIGNMENT_LIMIT + 1);
  if (assignments.length > SHIFT_ASSIGNMENT_LIMIT) {
    throw new ConvexError("保存済みシフト割当が上限を超えています");
  }
  return assignments;
}

export const saveShiftAssignments = managerMutation({
  args: {
    recruitmentId: v.id("recruitments"),
    expectedEditVersion: v.optional(v.number()),
    assignments: v.array(
      v.object({
        staffId: v.id("staffs"),
        date: v.string(),
        startTime: v.string(),
        endTime: v.string(),
        positionId: v.optional(v.id("positions")),
        optionId: v.optional(v.string()),
        breaks: v.optional(v.array(shiftAssignmentBreakValidator)),
      }),
    ),
    // 自動作成した勤務を含む下書きか。計測で、自動作成を経た確定かを分けるためだけに使う。
    includesAutoCreated: v.optional(v.boolean()),
    // 画面が開いている表示。trueは「くわしく」、falseは「シンプル」。募集に記録し、次に開くときの表示に使う。
    isDetailMode: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const recruitment = await getActiveRecruitmentInShop(ctx, ctx.shop._id, args.recruitmentId);
    if (!recruitment) {
      throw new ConvexError("Not found");
    }
    assertRecruitmentEditVersion(recruitment, args.expectedEditVersion);
    if (isPastShiftPeriod(recruitment.periodEnd)) {
      throw expectedConvexError("time_passed", PAST_SHIFT_SAVE_ERROR);
    }
    if (args.assignments.length > SHIFT_ASSIGNMENT_LIMIT) {
      throw new ConvexError("シフト割当が上限を超えています");
    }

    const submissionPattern = recruitment.submissionPattern;
    // 違反は全件収集して構造化エラーで返し、フロントのエラー一覧UIにマップする
    const issues = validateShiftAssignments({
      assignments: args.assignments,
      periodStart: recruitment.periodStart,
      periodEnd: recruitment.periodEnd,
      closedDates: recruitment.shopClosedDates,
      pattern: submissionPattern,
    });
    if (issues.length > 0) {
      throw expectedConvexError("business_rule", { code: SHIFT_ASSIGNMENT_VALIDATION, issues });
    }
    const uniqueStaffIds = [...new Set(args.assignments.map((a) => a.staffId))];
    const uniquePositionIds = [...new Set(args.assignments.flatMap((a) => (a.positionId ? [a.positionId] : [])))];
    const recruitmentPositions = await listRecruitmentPositions(ctx, recruitment);
    const hasConfirmedPositions = usesConfirmedPositions(recruitment);
    const confirmedPositionIds = hasConfirmedPositions
      ? new Set(recruitmentPositions.map((position) => position._id))
      : null;
    await Promise.all(
      [
        uniqueStaffIds.map(async (staffId) => {
          const staff = await getActiveStaffInShop(ctx, ctx.shop._id, staffId);
          if (!staff) {
            throw new ConvexError("Not found");
          }
        }),
        uniquePositionIds.map(async (positionId) => {
          // 確定済みの募集では、確定した時点のポジションを、あとで削除していても使える。
          if (confirmedPositionIds?.has(positionId)) return;
          const position = await ctx.db.get(positionId);
          // 確定時の一覧を持たない募集では、同じ店舗のポジションなら削除済みでも受け付ける。
          // シフト表を開いたまま別の画面でポジションを削除しても、編集中の勤務を保存できるようにするためである。
          // ほかの店舗のポジションと存在しないIDは、区別せずに拒否する。
          if (!position || position.shopId !== ctx.shop._id || (hasConfirmedPositions && position.isDeleted)) {
            throw new ConvexError("Not found");
          }
        }),
      ].flat(),
    );

    // 削除前に上限超過を検出し、一部だけを置換する状態を作らない。
    const existing = await listSavedAssignments(ctx, args.recruitmentId);

    const draftSavedAt = Date.now();
    // 確定済みの募集では、確定した時点の既定のポジションへ寄せる。
    const defaultPositionId =
      (hasConfirmedPositions ? recruitmentPositions.find((position) => position.isDefault)?._id : undefined) ??
      (await ensureDefaultPosition(ctx, ctx.shop._id));
    const resolvedAssignments = args.assignments.map(({ breaks, ...assignment }) => ({
      ...assignment,
      positionId: assignment.positionId ?? defaultPositionId,
      // 休憩を扱うのは時間指定だけである。パターン選択と日付選択は、受け取っても保存しない。
      ...(submissionPattern.kind === "time" && breaks && breaks.length > 0 ? { breaks: sortShiftBreaks(breaks) } : {}),
    }));
    const canonicalAssignments =
      submissionPattern.kind === "time"
        ? normalizeExactAdjacentTimeAssignments(resolvedAssignments)
        : resolvedAssignments;
    if (canonicalAssignments.length > SHIFT_ASSIGNMENT_LIMIT) {
      throw new ConvexError("シフト割当が上限を超えています");
    }

    // シフト表は1募集分をまとめて編集するため、保存時は全置換にしてクライアント状態を正とする。
    // 個別 patch にすると、削除された行や日付移動の扱いが複雑になりやすい。
    await Promise.all(existing.map((a) => ctx.db.delete(a._id)));

    await Promise.all(
      canonicalAssignments.map((assignment) =>
        ctx.db.insert("shiftAssignments", {
          recruitmentId: args.recruitmentId,
          staffId: assignment.staffId,
          date: assignment.date,
          startTime: assignment.startTime,
          endTime: assignment.endTime,
          positionId: assignment.positionId,
          ...(assignment.optionId ? { optionId: assignment.optionId } : {}),
          ...(assignment.breaks ? { breaks: assignment.breaks } : {}),
        }),
      ),
    );

    // 一度自動作成した下書きは、そのあと手で直して保存しても、自動作成を経たものとして残す。
    // 開いている表示を募集に記録する。確定の直前の保存も同じである。
    await ctx.db.patch(args.recruitmentId, {
      draftSavedAt,
      ...(args.includesAutoCreated ? { draftAutoCreatedAt: draftSavedAt } : {}),
      ...(args.isDetailMode !== undefined ? { shiftDetailMode: args.isDetailMode } : {}),
    });
    return null;
  },
});

/**
 * シフト表の「シンプル / くわしく」を切り替え、選んだ表示を募集と店舗の両方に保存する。
 * 募集の記録は、その募集を開くときの表示になる。店舗の値は、記録も勤務もない募集を開くときに使う。
 * 表示が変わると勤務の持ち方（ポジション、休憩）が合わなくなるため、この募集の下書きの勤務をすべて消し、
 * 下書き保存の前の状態（希望から勤務の候補を作る状態）へ戻す。ほかの募集の下書きは変えない。
 * 確定済みの募集と、期間が終わった募集では受け付けない。期間が終わった募集は保存できず、消した下書きを入れ直せないためである。
 */
export const switchShiftDetailMode = managerMutation({
  args: {
    recruitmentId: v.id("recruitments"),
    expectedEditVersion: v.optional(v.number()),
    isDetailMode: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const recruitment = await getActiveRecruitmentInShop(ctx, ctx.shop._id, args.recruitmentId);
    if (!recruitment) {
      throw new ConvexError("Not found");
    }
    assertRecruitmentEditVersion(recruitment, args.expectedEditVersion);
    if (recruitment.status === "confirmed") {
      throw expectedConvexError("business_rule", "確定済みのシフトでは、表示を切り替えられません");
    }
    if (isPastShiftPeriod(recruitment.periodEnd)) {
      throw expectedConvexError("time_passed", PAST_SHIFT_DETAIL_MODE_ERROR);
    }

    // 消し残しを作らないよう、上限を超える下書きでは切り替えごと受け付けない。
    const existing = await listSavedAssignments(ctx, args.recruitmentId);
    await Promise.all(existing.map((assignment) => ctx.db.delete(assignment._id)));
    // 勤務のない募集は「下書き未保存」が正しいため、下書き保存の時刻と、自動作成した下書きの記録も消す。
    await ctx.db.patch(args.recruitmentId, {
      draftSavedAt: undefined,
      draftAutoCreatedAt: undefined,
      shiftDetailMode: args.isDetailMode,
    });
    await ctx.db.patch(ctx.shop._id, { shiftDetailMode: args.isDetailMode });
    return null;
  },
});

/**
 * シフト表のスタッフの並び替え（固定 / 勤務時間順）を店舗へ保存する。
 * 表示の好みだけを変え、勤務、下書き、通知には触れない。確定済みの募集を開いているときも変えられる。
 */
export const setShiftStaffSortMode = managerMutation({
  args: { mode: shiftStaffSortModeValidator },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (ctx.shop.shiftStaffSortMode === args.mode) return null;
    await ctx.db.patch(ctx.shop._id, { shiftStaffSortMode: args.mode });
    return null;
  },
});

/**
 * 確定した時点の、募集期間の各日の必要人数（募集の集め方へ写したもの）とテンプレートの名前を保存する。
 * 確定済みのシフト表は、この内容だけを表示する。テンプレートが当たらない日は行を作らない。
 */
async function saveRecruitmentStaffingSnapshots(
  ctx: MutationCtx,
  recruitment: Doc<"recruitments">,
  positions: ReadonlyArray<Doc<"positions">>,
) {
  const templates = await listDayTemplates(ctx, recruitment.shopId);
  const days = await resolveRecruitmentStaffingDays(ctx, {
    shopId: recruitment.shopId,
    recruitment,
    templates,
    activePositionIds: new Set(positions.map((position) => position._id)),
  });
  await Promise.all(
    days
      .filter((day) => day.source !== "none")
      .map((day) =>
        ctx.db.insert("recruitmentStaffingSnapshots", {
          recruitmentId: recruitment._id,
          shopId: recruitment.shopId,
          date: day.date,
          templateName: day.templateName,
          requirements: day.requirements,
        }),
      ),
  );
}

export const confirmRecruitment = managerMutation({
  args: {
    recruitmentId: v.id("recruitments"),
    expectedEditVersion: v.optional(v.number()),
    intent: v.optional(v.union(v.literal("confirm"), v.literal("resend"))),
    requestId: v.optional(v.string()),
  },
  returns: v.union(
    v.null(),
    v.object({
      status: v.union(v.literal("no_changes"), v.literal("scheduled")),
      notifiedStaffCount: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    const recruitment = await getActiveRecruitmentInShop(ctx, ctx.shop._id, args.recruitmentId);
    if (!recruitment) {
      throw new ConvexError("Not found");
    }
    assertRecruitmentEditVersion(recruitment, args.expectedEditVersion);
    if (args.requestId !== undefined) {
      // client request IDは入力契約だけ検証し、通知operationのidentityには使わない。
      await toAuditRequestKey(args.requestId);
    }
    if (isPastShiftPeriod(recruitment.periodEnd)) {
      throw expectedConvexError("time_passed", PAST_SHIFT_NOTIFY_ERROR);
    }

    const isResend = recruitment.status === "confirmed";
    const intent = args.intent ?? "confirm";
    if (intent === "resend" && !isResend) {
      throw expectedConvexError("business_rule", "確定シフトだけ再送できます");
    }
    if (intent === "confirm" && isResend) {
      return null;
    }

    const shopClosedDateSet = new Set(recruitment.shopClosedDates);
    const existingAssignments = await listSavedAssignments(ctx, args.recruitmentId);
    const closedDateAssignments =
      shopClosedDateSet.size > 0
        ? existingAssignments.filter((assignment) => shopClosedDateSet.has(assignment.date))
        : [];
    if (closedDateAssignments.length > 0) {
      throw expectedConvexError("business_rule", {
        code: SHIFT_ASSIGNMENT_VALIDATION,
        issues: closedDateAssignments.map((assignment) =>
          buildAssignmentIssue("CLOSED_DAY", assignment.date, assignment.staffId),
        ),
      });
    }

    const staffs = await ctx.db
      .query("staffs")
      .withIndex("by_shopId_isDeleted", (q) => q.eq("shopId", recruitment.shopId).eq("isDeleted", false))
      .take(SHIFT_BOARD_STAFF_LIMIT + 1);
    if (staffs.length > SHIFT_BOARD_STAFF_LIMIT) {
      throw new ConvexError("通知対象が上限を超えています");
    }
    const notificationStaffs = staffs.filter(isShiftTargetStaff);
    const currentSnapshots = buildConfirmationSnapshotsForStaffs(
      notificationStaffs.map((staff) => staff._id),
      existingAssignments.map((assignment) => ({ staffId: assignment.staffId, ...toShiftAssignmentCore(assignment) })),
      recruitment.submissionPattern.kind === "time",
    );
    // シフトボードで扱うスタッフ上限に合わせ、snapshotも差分判定対象のスタッフ分だけ読む。
    const sentSnapshots = isResend
      ? await Promise.all(
          currentSnapshots.map((snapshot) =>
            ctx.db
              .query("shiftConfirmationSnapshots")
              .withIndex("by_recruitmentId_staffId", (q) =>
                q.eq("recruitmentId", args.recruitmentId).eq("staffId", snapshot.staffId),
              )
              .first(),
          ),
        )
      : [];
    const sentSnapshotByStaffId = new Map(
      sentSnapshots.flatMap((snapshot) => (snapshot ? [[snapshot.staffId, snapshot] as const] : [])),
    );
    const previousOperationKey = recruitment.lastConfirmationNotificationOperationKey;
    const previousDelivery = isResend
      ? await getUndeliveredPreviousConfirmationStaffIds(ctx, {
          ...(previousOperationKey ? { operationKey: previousOperationKey } : {}),
          recruitmentId: args.recruitmentId,
          shopId: ctx.shop._id,
          staffIds: currentSnapshots.map((snapshot) => snapshot.staffId),
        })
      : {
          undeliveredStaffIds: new Set<Id<"staffs">>(),
          queuedStaffIds: new Set<Id<"staffs">>(),
        };

    const snapshotMismatchStaffIds = new Set(
      currentSnapshots.flatMap((snapshot) => {
        const sentSnapshot = sentSnapshotByStaffId.get(snapshot.staffId);
        return !sentSnapshot ||
          !confirmationSnapshotMatchesAssignments(
            sentSnapshot,
            snapshot.assignments,
            recruitment.submissionPattern.kind === "time",
          )
          ? [snapshot.staffId]
          : [];
      }),
    );

    const targetStaffIds = isResend
      ? currentSnapshots
          .filter(
            (snapshot) =>
              snapshotMismatchStaffIds.has(snapshot.staffId) ||
              previousDelivery.undeliveredStaffIds.has(snapshot.staffId),
          )
          .map((snapshot) => snapshot.staffId)
      : currentSnapshots.map((snapshot) => snapshot.staffId);

    if (isResend && targetStaffIds.length === 0) {
      return { status: "no_changes" as const, notifiedStaffCount: 0 };
    }

    const targetStaffIdSet = new Set(targetStaffIds);
    const currentSnapshotByStaffId = new Map(currentSnapshots.map((snapshot) => [snapshot.staffId, snapshot]));
    const operationKey = await buildConfirmationNotificationOperationKey({
      organizationId: String(ctx.shop.organizationId),
      shopId: String(ctx.shop._id),
      shopName: ctx.shop.name,
      recruitmentId: String(args.recruitmentId),
      periodStart: recruitment.periodStart,
      periodEnd: recruitment.periodEnd,
      purpose: isResend ? "resend" : "confirm",
      recipients: notificationStaffs
        .filter((staff) => targetStaffIdSet.has(staff._id))
        .map((staff) => ({
          staffId: String(staff._id),
          name: staff.name,
          email: normalizeEmail(staff.email),
          snapshotSignature: currentSnapshotByStaffId.get(staff._id)?.signature ?? "",
        })),
    });
    if (previousOperationKey === operationKey) {
      const previousOperation = await ctx.db
        .query("notificationFanoutOperations")
        .withIndex("by_operationKey", (q) => q.eq("operationKey", previousOperationKey))
        .unique();
      if (previousOperation?.status === "pending" || previousOperation?.status === "processing") {
        return isResend ? { status: "no_changes" as const, notifiedStaffCount: 0 } : null;
      }
      const recoverableTargetStaffIds = targetStaffIds.filter(
        (staffId) => !previousDelivery.queuedStaffIds.has(staffId) || snapshotMismatchStaffIds.has(staffId),
      );
      if (recoverableTargetStaffIds.length === 0) {
        return { status: "no_changes" as const, notifiedStaffCount: 0 };
      }
      const scheduledStaffCount = await scheduleSupplementalConfirmationResends(ctx, {
        recruitment,
        shopId: ctx.shop._id,
        targetStaffIds: recoverableTargetStaffIds,
      });
      return scheduledStaffCount > 0
        ? { status: "scheduled" as const, notifiedStaffCount: scheduledStaffCount }
        : { status: "no_changes" as const, notifiedStaffCount: 0 };
    }
    const notificationRunId = (recruitment.lastConfirmationNotificationRunId ?? 0) + 1;
    if (!Number.isSafeInteger(notificationRunId)) {
      throw new ConvexError("通知処理を開始できません");
    }
    const confirmedAt = Date.now();
    // 再確定も同じ導線で許可する。再通知では前回通知時点から変わったスタッフだけに届ける。
    // 未確定から確定へ変わるときだけ、確定した時点のポジションと必要人数を残す。再確定では書き直さない。
    const positionsAtConfirmation = isResend ? null : await listActivePositions(ctx, recruitment.shopId);
    // 削除したあとも勤務が使っているポジションも、削除済みの印付きで写す。確定済みのシフト表と通知で、元の名前と色を使うためである。
    const deletedPositionsInUse = positionsAtConfirmation
      ? await listDeletedPositionsInUse(ctx, {
          shopId: recruitment.shopId,
          activePositions: positionsAtConfirmation,
          positionIds: existingAssignments.map((assignment) => assignment.positionId),
        })
      : [];
    await ctx.db.patch(args.recruitmentId, {
      status: "confirmed",
      confirmedAt,
      ...(positionsAtConfirmation
        ? {
            confirmedPositions: [
              ...positionsAtConfirmation.map((position) => ({
                positionId: position._id,
                name: position.name,
                color: position.color,
                isDefault: position.isDefault,
              })),
              ...deletedPositionsInUse.map((position) => ({
                positionId: position._id,
                name: position.name,
                color: position.color,
                isDefault: false,
                isDeleted: true,
              })),
            ],
          }
        : {}),
      lastConfirmationNotificationOperationKey: operationKey,
      lastConfirmationNotificationRunId: notificationRunId,
    });
    // 写しには「シフト」も残す。確定済みの募集で、ポジションを持たない勤務の入れ先を、写しの既定から引くためである。
    // 必要人数の写しは、「くわしく」表示で使うポジションの分だけを残す。
    if (positionsAtConfirmation) {
      await saveRecruitmentStaffingSnapshots(ctx, recruitment, filterDetailPositions(positionsAtConfirmation));
    }
    // 配送だけの再送は利用実績へ加えない。確定後に保存したシフトの再確定は記録する。
    if (!isResend || (recruitment.draftSavedAt ?? 0) > (recruitment.confirmedAt ?? 0)) {
      await recordAnalyticsUsage(ctx, {
        shopId: ctx.shop._id,
        metric: "confirmed",
        recruitmentId: args.recruitmentId,
        confirmedPeriodStartAt: jstDayRangeMs(recruitment.periodStart).startMs,
      });
    }
    const notificationOrigin = await getBusinessNotificationOrigin(ctx, { shopId: ctx.shop._id });
    const { operation: fanoutOperation } = await ensureNotificationFanoutOperation(ctx, {
      operationKey,
      kind: "confirmation",
      purpose: isResend ? "confirmation_resend" : "confirmation",
      recruitmentId: args.recruitmentId,
      shopId: ctx.shop._id,
      targetStaffIds,
      dedupeSuffix: isResend ? `resend:${notificationRunId}` : "confirm",
      ...(previousOperationKey ? { previousOperationKey } : {}),
      notificationRunId,
      ...notificationOrigin,
    });

    const fanoutScheduledFunctionId = await ctx.scheduler.runAfter(
      0,
      internal.notification.actions.sendShiftConfirmationEmails,
      {
        recruitmentId: args.recruitmentId,
        isResend,
        fanoutOperationId: fanoutOperation._id,
        ...notificationOrigin,
        ...(isResend ? { targetStaffIds, notificationRunId } : {}),
      },
    );
    await ctx.db.patch(fanoutOperation._id, { scheduledFunctionId: fanoutScheduledFunctionId });
    return { status: "scheduled" as const, notifiedStaffCount: targetStaffIds.length };
  },
});

export type PreparedAiDraftRequest =
  | { status: "notConfigured" | "notFound" | "unsupported" | "limitReached" | "rateLimited" }
  | { status: "ready"; shopId: Id<"shops">; recruitmentId: Id<"recruitments">; source: AiDraftSource };

/**
 * シフトのAI作成のactionから呼び、権限の確認、回数の確認、AIへ渡す材料の読み取りを1回で行う。
 * 勤務は変えない。書き込むのは、続けて押した回数の消費だけである。
 * 材料には日付メモを含むため、店舗の管理者であることを確かめたあとでだけ読む。
 * 募集ごとの回数は、AIが下書きを返せた回の記録の数で数える。ここでは残りを確かめるだけで、記録は`recordAiDraftUsage`が足す。
 */
export const prepareAiDraftRequest = internalMutation({
  args: {
    tokenIdentifier: v.string(),
    shopId: v.id("shops"),
    expectedOrganizationId: v.id("organizations"),
    recruitmentId: v.id("recruitments"),
    includesBreaks: v.boolean(),
  },
  handler: async (ctx, args): Promise<PreparedAiDraftRequest> => {
    if (!isAiShiftDraftConfigured()) return { status: "notConfigured" };

    const access = await resolveManagerShopAccessByTokenIdentifier(ctx, args);
    if (!access) return { status: "notFound" };
    const recruitment = await getActiveRecruitmentInShop(ctx, access.shop._id, args.recruitmentId);
    if (recruitment?.status !== "open") return { status: "notFound" };
    if (recruitment.submissionPattern.kind !== "time") return { status: "unsupported" };

    if ((await countAiDraftRemaining(ctx, recruitment._id)) <= 0) return { status: "limitReached" };
    const short = await rateLimit(ctx, { name: "aiShiftDraftShort", key: `${access.user._id}:${access.shop._id}` });
    if (!short.ok) return { status: "rateLimited" };

    return {
      status: "ready",
      shopId: access.shop._id,
      recruitmentId: recruitment._id,
      source: await loadAiDraftSource(ctx, { shop: access.shop, recruitment, includesBreaks: args.includesBreaks }),
    };
  },
});

/**
 * 外部のAIを呼んだ1回を記録する。AIがトークンを使った回だけ、返答を受け取ったあとで呼ぶ。
 * 下書きを返せた回の記録が、その募集で使った回数になる。応じなかった回は、記録だけを残し、回数には数えない。
 * 組織は、渡された値を使わずに、店舗から読む。
 */
export const recordAiDraftUsage = internalMutation({
  args: {
    shopId: v.id("shops"),
    recruitmentId: v.id("recruitments"),
    outcome: v.union(v.literal("created"), v.literal("declined")),
    mode: v.union(v.literal("scratch"), v.literal("revise")),
    model: v.string(),
    effort: v.union(v.literal("low"), v.literal("medium"), v.literal("high")),
    maxTokens: v.number(),
    requestCount: v.number(),
    inputTokens: v.number(),
    outputTokens: v.number(),
    thinkingTokens: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<null> => {
    const shop = await ctx.db.get(args.shopId);
    // 呼んでいる間に店舗が消えた場合は、組織を特定できないため記録しない。
    if (!shop) return null;
    await ctx.db.insert("aiShiftDraftUsages", { organizationId: shop.organizationId, ...args });
    return null;
  },
});
