import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import {
  formatDateLabel,
  formatPeriodLabel,
  generateDateRange,
  getDeadlineCutoff,
  getSubmitLinkCutoff,
  todayJST,
} from "../_lib/dateFormat";
import { observedInternalQuery as internalQuery } from "../_lib/errorObservability";
import { getRecruitmentEditVersion } from "../_lib/recruitmentEditing";
import { normalizeExactAdjacentTimeAssignments } from "../_lib/shiftAssignmentNormalization";
import { toShiftAssignmentCore } from "../_lib/shiftAssignmentValidators";
import { isShopAvailable } from "../_lib/shopAvailability";
import { buildShiftTimeLabel } from "../_lib/time";
import { normalizeEmail } from "../_lib/validation";
import {
  CURRENT_SHIFT_NOTIFICATION_LIMIT,
  NOTIFICATION_FANOUT_SCOPE_LIMIT,
  OPEN_RECRUITMENT_NOTIFICATION_LIMIT,
  SHIFT_ASSIGNMENT_LIMIT,
} from "../constants";
import { resolveCanonicalStaffScope, resolveStaffLineRecipient } from "../line/service";
import { type NotificationLineRecipient, toNotificationLineRecipient } from "../notificationOutbox/types";
import { listRecruitmentDetailPositions, projectAssignmentsOntoSoleDetailPosition } from "../shiftSetup/service";
import { isShiftTargetStaff } from "../staff/service";
import {
  buildConfirmationSnapshotSignature,
  type ConfirmationSnapshotAssignment,
  canonicalizeConfirmationSnapshotAssignments,
  normalizeConfirmationSnapshotAssignments,
} from "./confirmationSnapshots";
import { canSendRecruitmentNotification } from "./recruitmentPolicy";

type AssignmentTime = {
  startTime: string;
  endTime: string;
  optionId?: string;
  positionName?: string;
  breaks?: ReadonlyArray<{ startTime: string; endTime: string }>;
};

type ConfirmationStaffEntry = {
  staffId: Id<"staffs">;
  name: string;
  email: string;
  lineUserId?: string;
  lineFollowing?: boolean;
  lineRecipient: NotificationLineRecipient | null;
  shifts: { date: string; timeLabel: string | null }[];
  snapshotAssignments: ConfirmationSnapshotAssignment[];
  snapshotSignature: string;
};

async function resolveLineRecipientSnapshot(
  ctx: QueryCtx,
  staff: Pick<Doc<"staffs">, "_id" | "shopId">,
): Promise<NotificationLineRecipient | null> {
  const recipient = await resolveStaffLineRecipient(ctx, { staffId: staff._id, shopId: staff.shopId });
  return toNotificationLineRecipient(recipient);
}

async function resolveCanonicalStaffNotificationContact(
  ctx: QueryCtx,
  staff: Doc<"staffs">,
  knownLineRecipient?: NotificationLineRecipient | null,
) {
  const scope = await resolveCanonicalStaffScope(ctx, { staffId: staff._id, shopId: staff.shopId });
  if (!scope) return null;
  const lineRecipient =
    knownLineRecipient !== undefined ? knownLineRecipient : await resolveLineRecipientSnapshot(ctx, scope.staff);
  return { scope, lineRecipient };
}

async function getConfirmationAssignments(
  ctx: QueryCtx,
  recruitmentId: Id<"recruitments">,
  targetStaffIds?: readonly Id<"staffs">[],
) {
  if (!targetStaffIds) {
    const assignments = await ctx.db
      .query("shiftAssignments")
      .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", recruitmentId))
      .take(SHIFT_ASSIGNMENT_LIMIT + 1);
    if (assignments.length > SHIFT_ASSIGNMENT_LIMIT) {
      throw new Error("Shift assignment scope exceeds the supported limit");
    }
    return assignments;
  }

  const assignments: Doc<"shiftAssignments">[] = [];
  let remainingAssignmentCapacity = SHIFT_ASSIGNMENT_LIMIT;
  for (const staffId of new Set(targetStaffIds)) {
    const staffAssignments = await ctx.db
      .query("shiftAssignments")
      .withIndex("by_recruitmentId_staffId", (q) => q.eq("recruitmentId", recruitmentId).eq("staffId", staffId))
      .take(remainingAssignmentCapacity + 1);
    if (staffAssignments.length > remainingAssignmentCapacity) {
      throw new Error("Shift assignment scope exceeds the supported limit");
    }
    assignments.push(...staffAssignments);
    remainingAssignmentCapacity -= staffAssignments.length;
  }
  return assignments;
}

async function buildConfirmationStaffEntries(
  ctx: QueryCtx,
  recruitment: Doc<"recruitments">,
  staffs: Doc<"staffs">[],
  assignments: Doc<"shiftAssignments">[],
  knownLineRecipient?: NotificationLineRecipient | null,
): Promise<ConfirmationStaffEntry[]> {
  const dates = generateDateRange(recruitment.periodStart, recruitment.periodEnd);
  const shopClosedDateSet = new Set(recruitment.shopClosedDates);
  const submissionPattern = recruitment.submissionPattern;
  // ポジション名は、「くわしく」で作ったシフト（募集の記録が「くわしく」）で、「くわしく」表示で使うポジションが2つ以上あるときだけ伝える。
  // 数には、削除したあとも勤務が使っているポジションを含める。「シンプル」表示だけが使う「シフト」は数えず、名前も伝えない。
  // それ以外は、従来どおり時刻だけを伝える。
  // 確定済みの募集の再送と再確定では、確定した時点のポジションの名前で伝える。
  // 確定した時点で削除していたポジションの勤務も、写しにある元の名前で伝える。スタッフには削除済みの印を見せない。
  const positions = await listRecruitmentDetailPositions(ctx, recruitment);
  // 「くわしく」表示で使うポジションが1件の間は、「シフト」の勤務をその1件の勤務として扱い、続いた勤務を1つの時間にまとめる。
  // 置き換えるのは文面に使う勤務だけで、前回の通知と比べるための記録には、保存してあるポジションのまま使う。
  const detailAssignments = projectAssignmentsOntoSoleDetailPosition(assignments, positions);
  const displayAssignments =
    submissionPattern.kind === "time" ? normalizeExactAdjacentTimeAssignments(detailAssignments) : detailAssignments;
  const projectedAssignments =
    submissionPattern.kind === "time" ? normalizeExactAdjacentTimeAssignments(assignments) : assignments;
  const positionNameById =
    recruitment.shiftDetailMode === true && positions.length >= 2
      ? new Map(positions.map((position) => [position._id, position.name]))
      : null;
  // 一覧にないポジションの勤務は、名前を付けたポジションが既定の店舗に限り、シフト表と同じく既定のポジションとして伝える。
  // 既定が「シフト」の店舗では、「シフト」に入っている勤務は時刻だけを伝える。
  const defaultPositionName = positions.find((position) => position.isDefault)?.name;

  const entries = await Promise.all(
    staffs.map(async (staff) => {
      const contact = await resolveCanonicalStaffNotificationContact(
        ctx,
        staff,
        staffs.length === 1 ? knownLineRecipient : undefined,
      );
      if (!contact) return null;
      const staffAssignments = projectedAssignments.filter((a) => a.staffId === staff._id);
      const assignmentsByDate = new Map<string, AssignmentTime[]>();
      for (const assignment of displayAssignments.filter((a) => a.staffId === staff._id)) {
        const items = assignmentsByDate.get(assignment.date) ?? [];
        const positionName = positionNameById
          ? (positionNameById.get(assignment.positionId) ?? defaultPositionName)
          : undefined;
        items.push({
          startTime: assignment.startTime,
          endTime: assignment.endTime,
          ...(assignment.optionId ? { optionId: assignment.optionId } : {}),
          ...(positionName ? { positionName } : {}),
          ...(assignment.breaks ? { breaks: assignment.breaks } : {}),
        });
        assignmentsByDate.set(assignment.date, items);
      }
      const shifts = dates.map((date) => {
        const timeLabel = shopClosedDateSet.has(date)
          ? "定休日"
          : buildShiftTimeLabel(assignmentsByDate.get(date) ?? [], submissionPattern);
        return {
          date: formatDateLabel(date),
          timeLabel,
        };
      });
      const rawSnapshotAssignments = staffAssignments.map(toShiftAssignmentCore);
      const snapshotAssignments =
        submissionPattern.kind === "time"
          ? canonicalizeConfirmationSnapshotAssignments(rawSnapshotAssignments)
          : normalizeConfirmationSnapshotAssignments(rawSnapshotAssignments);

      return {
        staffId: staff._id,
        name: contact.scope.person.name,
        email: contact.scope.person.email,
        lineUserId: contact.lineRecipient?.lineUserId,
        lineFollowing: contact.lineRecipient?.following,
        lineRecipient: contact.lineRecipient,
        shifts,
        snapshotAssignments,
        snapshotSignature: buildConfirmationSnapshotSignature(snapshotAssignments),
      };
    }),
  );
  return entries.filter((entry): entry is NonNullable<(typeof entries)[number]> => entry !== null);
}

async function getOpenRecruitmentNotificationDataForStaffInternal(ctx: QueryCtx, staffId: Id<"staffs">) {
  const staff = await ctx.db.get(staffId);
  if (!staff || !isShiftTargetStaff(staff)) return null;
  const contact = await resolveCanonicalStaffNotificationContact(ctx, staff);
  if (!contact) return null;

  const now = Date.now();
  const today = todayJST();
  const recruitments = await ctx.db
    .query("recruitments")
    .withIndex("by_shopId_and_isDeleted_and_status_and_periodStart", (q) =>
      q.eq("shopId", staff.shopId).eq("isDeleted", false).eq("status", "open").gt("periodStart", today),
    )
    .take(OPEN_RECRUITMENT_NOTIFICATION_LIMIT);

  const openRecruitments = recruitments
    .filter((r) => now < getSubmitLinkCutoff(r.periodStart) && now < getDeadlineCutoff(r.deadline))
    .map((r) => ({
      recruitmentId: r._id,
      periodLabel: formatPeriodLabel(r.periodStart, r.periodEnd),
      periodStart: r.periodStart,
      deadline: r.deadline,
    }));

  return {
    shopId: staff.shopId,
    shopName: contact.scope.shop.name,
    staff: {
      staffId: staff._id,
      name: contact.scope.person.name,
      email: contact.scope.person.email,
      emailNormalized: contact.scope.person.emailNormalized,
      lineUserId: contact.lineRecipient?.lineUserId,
      lineFollowing: contact.lineRecipient?.following,
      lineRecipient: contact.lineRecipient,
    },
    recruitments: openRecruitments,
  };
}

/**
 * シフト確定メール送信に必要なデータを一括取得
 */
export const getConfirmationEmailData = internalQuery({
  args: {
    recruitmentId: v.id("recruitments"),
    targetStaffIds: v.optional(v.array(v.id("staffs"))),
  },
  handler: async (ctx, { recruitmentId, targetStaffIds }) => {
    if (targetStaffIds && targetStaffIds.length > NOTIFICATION_FANOUT_SCOPE_LIMIT) {
      throw new Error("Notification fanout scope exceeds the supported limit");
    }
    const recruitment = await ctx.db.get(recruitmentId);
    if (!recruitment || recruitment.isDeleted) return null;
    if (recruitment.status !== "confirmed") return null;

    const shop = await ctx.db.get(recruitment.shopId);
    if (!shop || shop.isDeleted) return null;

    const [allStaffs, assignments] = await Promise.all([
      targetStaffIds
        ? Promise.all(targetStaffIds.map((staffId) => ctx.db.get(staffId)))
        : ctx.db
            .query("staffs")
            .withIndex("by_shopId_isDeleted", (q) => q.eq("shopId", recruitment.shopId).eq("isDeleted", false))
            .take(NOTIFICATION_FANOUT_SCOPE_LIMIT + 1),
      getConfirmationAssignments(ctx, recruitmentId, targetStaffIds),
    ]);
    if (allStaffs.length > NOTIFICATION_FANOUT_SCOPE_LIMIT) {
      throw new Error("Notification fanout scope exceeds the supported limit");
    }
    const staffs = allStaffs.flatMap((staff) =>
      staff && !staff.isDeleted && staff.shopId === recruitment.shopId ? [staff] : [],
    );

    const targetStaffIdSet = targetStaffIds ? new Set(targetStaffIds) : null;
    // シフト対象外スタッフには確定通知を送らない。
    const eligibleStaffs = staffs.filter(isShiftTargetStaff);
    const targetStaffs = targetStaffIdSet
      ? eligibleStaffs.filter((staff) => targetStaffIdSet.has(staff._id))
      : eligibleStaffs;
    const staffEntries = await buildConfirmationStaffEntries(ctx, recruitment, targetStaffs, assignments);

    return {
      shopId: recruitment.shopId,
      shopName: shop.name,
      periodLabel: formatPeriodLabel(recruitment.periodStart, recruitment.periodEnd),
      staffEntries,
    };
  },
});

/**
 * 募集開始メール送信に必要なデータを取得
 */
export const getRecruitmentEmailData = internalQuery({
  args: {
    recruitmentId: v.id("recruitments"),
    targetStaffIds: v.optional(v.array(v.id("staffs"))),
    isUpdate: v.optional(v.boolean()),
  },
  handler: async (ctx, { recruitmentId, targetStaffIds, isUpdate }) => {
    if (targetStaffIds && targetStaffIds.length > NOTIFICATION_FANOUT_SCOPE_LIMIT) {
      throw new Error("Notification fanout scope exceeds the supported limit");
    }
    const recruitment = await ctx.db.get(recruitmentId);
    if (!recruitment || recruitment.isDeleted) return null;
    const now = Date.now();
    if (!canSendRecruitmentNotification(recruitment, isUpdate === true, now)) {
      return null;
    }

    const shop = await ctx.db.get(recruitment.shopId);
    if (!shop || shop.isDeleted) return null;

    const staffs = targetStaffIds
      ? (await Promise.all(targetStaffIds.map((staffId) => ctx.db.get(staffId)))).flatMap((staff) =>
          staff && !staff.isDeleted && staff.shopId === recruitment.shopId ? [staff] : [],
        )
      : await ctx.db
          .query("staffs")
          .withIndex("by_shopId_isDeleted", (q) => q.eq("shopId", recruitment.shopId).eq("isDeleted", false))
          .take(NOTIFICATION_FANOUT_SCOPE_LIMIT + 1);
    if (staffs.length > NOTIFICATION_FANOUT_SCOPE_LIMIT) {
      throw new Error("Notification fanout scope exceeds the supported limit");
    }
    const contacts = await Promise.all(
      // シフト対象外スタッフには募集通知を送らない。
      staffs.filter(isShiftTargetStaff).map(async (staff) => {
        return await resolveCanonicalStaffNotificationContact(ctx, staff);
      }),
    );

    return {
      shopId: recruitment.shopId,
      shopName: shop.name,
      periodLabel: formatPeriodLabel(recruitment.periodStart, recruitment.periodEnd),
      periodStart: recruitment.periodStart,
      deadline: recruitment.deadline,
      shopClosedDates: recruitment.shopClosedDates,
      staffEntries: contacts.flatMap((contact) =>
        contact
          ? [
              {
                staffId: contact.scope.staff._id,
                name: contact.scope.person.name,
                email: contact.scope.person.email,
                lineUserId: contact.lineRecipient?.lineUserId,
                lineFollowing: contact.lineRecipient?.following,
                lineRecipient: contact.lineRecipient,
              },
            ]
          : [],
      ),
    };
  },
});

/**
 * 不達再通知用に、1スタッフ・1募集のシフト募集通知データを取得する。
 */
export const getRecruitmentNotificationDataForStaff = internalQuery({
  args: {
    recruitmentId: v.id("recruitments"),
    staffId: v.id("staffs"),
    isUpdate: v.optional(v.boolean()),
  },
  handler: async (ctx, { recruitmentId, staffId, isUpdate }) => {
    const [recruitment, staff] = await Promise.all([ctx.db.get(recruitmentId), ctx.db.get(staffId)]);
    if (!recruitment || recruitment.isDeleted || !staff || !isShiftTargetStaff(staff)) return null;
    if (staff.shopId !== recruitment.shopId) return null;

    const now = Date.now();
    if (!canSendRecruitmentNotification(recruitment, isUpdate === true, now)) {
      return null;
    }

    const shop = await ctx.db.get(recruitment.shopId);
    if (!shop || shop.isDeleted) return null;
    const contact = await resolveCanonicalStaffNotificationContact(ctx, staff);
    if (!contact) return null;
    // 明示的な不達再通知は最新の編集を使う。旧operationの比較前データは復元しない。
    const updateOperation = isUpdate
      ? await ctx.db
          .query("notificationFanoutOperations")
          .withIndex("by_operationKey", (q) =>
            q.eq(
              "operationKey",
              `shift.recruitment.update:v1:${recruitmentId}:${getRecruitmentEditVersion(recruitment)}`,
            ),
          )
          .unique()
      : null;
    const recruitmentUpdate =
      updateOperation?.kind === "recruitment" &&
      updateOperation.purpose === "recruitment_update" &&
      updateOperation.shopId === recruitment.shopId &&
      updateOperation.recruitmentId === recruitmentId
        ? updateOperation.recruitmentUpdate
        : undefined;
    return {
      shopId: recruitment.shopId,
      shopName: shop.name,
      ...(recruitmentUpdate === undefined ? {} : { recruitmentUpdate }),
      recruitment: {
        recruitmentId: recruitment._id,
        periodLabel: formatPeriodLabel(recruitment.periodStart, recruitment.periodEnd),
        periodStart: recruitment.periodStart,
        deadline: recruitment.deadline,
        shopClosedDates: recruitment.shopClosedDates,
      },
      staff: {
        staffId: staff._id,
        name: contact.scope.person.name,
        email: contact.scope.person.email,
        lineUserId: contact.lineRecipient?.lineUserId,
        lineFollowing: contact.lineRecipient?.following,
        lineRecipient: contact.lineRecipient,
      },
    };
  },
});

/**
 * rolling deploy中にin-progressの旧個別通知actionが読む互換query。
 * 旧return shapeを維持しつつ、40件上限・dirty・tenant状態を現在値でfail closedに再検証する。
 * TODO[narrow]: 全deploymentで旧個別通知actionのschedulerが0件になり、drain期間が終わった後に削除する。
 */
export const getCurrentConfirmationEmailDataForStaff = internalQuery({
  args: { staffId: v.id("staffs") },
  handler: async (ctx, { staffId }) => {
    const staff = await ctx.db.get(staffId);
    if (!staff || !isShiftTargetStaff(staff)) return null;

    const shop = await ctx.db.get(staff.shopId);
    if (!shop || !(await isShopAvailable(ctx, shop))) return null;
    const contact = await resolveCanonicalStaffNotificationContact(ctx, staff);
    if (!contact) return null;

    const recruitments = await ctx.db
      .query("recruitments")
      .withIndex("by_shopId_and_isDeleted_and_status_and_periodEnd", (q) =>
        q.eq("shopId", staff.shopId).eq("isDeleted", false).eq("status", "confirmed").gte("periodEnd", todayJST()),
      )
      .order("asc")
      .take(CURRENT_SHIFT_NOTIFICATION_LIMIT + 1);
    if (
      recruitments.length > CURRENT_SHIFT_NOTIFICATION_LIMIT ||
      recruitments.some(
        (recruitment) =>
          recruitment.draftSavedAt !== undefined &&
          (recruitment.confirmedAt === undefined || recruitment.draftSavedAt > recruitment.confirmedAt),
      )
    ) {
      return null;
    }

    const assignmentsByRecruitment: Doc<"shiftAssignments">[][] = [];
    let remainingAssignmentCapacity = SHIFT_ASSIGNMENT_LIMIT;
    for (const recruitment of recruitments) {
      const assignments = await ctx.db
        .query("shiftAssignments")
        .withIndex("by_recruitmentId_staffId", (q) => q.eq("recruitmentId", recruitment._id).eq("staffId", staff._id))
        .take(remainingAssignmentCapacity + 1);
      if (assignments.length > remainingAssignmentCapacity) return null;
      assignmentsByRecruitment.push(assignments);
      remainingAssignmentCapacity -= assignments.length;
    }

    const recruitmentEntries = await Promise.all(
      recruitments.map(async (recruitment, index) => {
        const assignments = assignmentsByRecruitment[index];
        const staffEntries = await buildConfirmationStaffEntries(
          ctx,
          recruitment,
          [staff],
          assignments,
          contact.lineRecipient,
        );
        const staffEntry = staffEntries[0];
        return staffEntry
          ? {
              recruitmentId: recruitment._id,
              periodLabel: formatPeriodLabel(recruitment.periodStart, recruitment.periodEnd),
              staffEntry,
            }
          : null;
      }),
    );

    return {
      shopId: staff.shopId,
      shopName: shop.name,
      staff: {
        staffId: staff._id,
        name: contact.scope.person.name,
        email: contact.scope.person.email,
        lineUserId: contact.lineRecipient?.lineUserId,
        lineFollowing: contact.lineRecipient?.following,
        lineRecipient: contact.lineRecipient,
      },
      recruitments: recruitmentEntries.filter(
        (entry): entry is NonNullable<(typeof recruitmentEntries)[number]> => entry !== null,
      ),
    };
  },
});

/**
 * 後から追加・LINE連携された1スタッフに、現在募集中の希望シフト提出通知を送るためのデータを取得する。
 */
export const getOpenRecruitmentNotificationDataForStaff = internalQuery({
  args: { staffId: v.id("staffs") },
  handler: async (ctx, { staffId }) => {
    return await getOpenRecruitmentNotificationDataForStaffInternal(ctx, staffId);
  },
});

/**
 * メール変更後に現在募集中の希望シフト提出リンクを追送するためのデータを取得する。
 * 連続更新で古い予約が残っても、現在メールと一致しないものは送らない。
 */
export const getOpenRecruitmentEmailChangeNotificationDataForStaff = internalQuery({
  args: {
    staffId: v.id("staffs"),
    expectedEmailNormalized: v.string(),
  },
  handler: async (ctx, { staffId, expectedEmailNormalized }) => {
    const data = await getOpenRecruitmentNotificationDataForStaffInternal(ctx, staffId);
    if (!data) return null;

    const currentEmailNormalized = normalizeEmail(data.staff.emailNormalized);
    if (currentEmailNormalized === "" || currentEmailNormalized !== expectedEmailNormalized) return null;

    return data;
  },
});

/**
 * 再発行メール送信に必要なデータを取得
 */
export const getReissueEmailData = internalQuery({
  args: {
    staffId: v.id("staffs"),
    recruitmentId: v.id("recruitments"),
  },
  handler: async (ctx, { staffId, recruitmentId }) => {
    const [staff, recruitment] = await Promise.all([ctx.db.get(staffId), ctx.db.get(recruitmentId)]);
    if (!staff || !isShiftTargetStaff(staff) || !recruitment || recruitment.isDeleted) return null;
    if (staff.shopId !== recruitment.shopId) return null;
    if (recruitment.status !== "confirmed") return null;

    const shop = await ctx.db.get(recruitment.shopId);
    if (!shop || shop.isDeleted) return null;
    const contact = await resolveCanonicalStaffNotificationContact(ctx, staff);
    if (!contact) return null;

    return {
      shopId: recruitment.shopId,
      shopName: shop.name,
      staffName: contact.scope.person.name,
      staffEmail: contact.scope.person.email,
      lineUserId: contact.lineRecipient?.lineUserId,
      lineFollowing: contact.lineRecipient?.following,
      lineRecipient: contact.lineRecipient,
      periodLabel: formatPeriodLabel(recruitment.periodStart, recruitment.periodEnd),
    };
  },
});
