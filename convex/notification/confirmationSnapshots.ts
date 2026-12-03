import { type Infer, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { normalizeExactAdjacentTimeAssignments, sortShiftBreaks } from "../_lib/shiftAssignmentNormalization";
import { shiftConfirmationSnapshotAssignmentValidator } from "../_lib/shiftAssignmentValidators";

export const confirmationSnapshotAssignmentValidator = shiftConfirmationSnapshotAssignmentValidator;

export const confirmationSnapshotInputValidator = v.object({
  assignments: v.array(confirmationSnapshotAssignmentValidator),
  signature: v.string(),
});

export type ConfirmationSnapshotAssignment = Infer<typeof confirmationSnapshotAssignmentValidator>;

export type ConfirmationSnapshot = {
  staffId: Id<"staffs">;
  assignments: ConfirmationSnapshotAssignment[];
  signature: string;
};

export type ConfirmationSnapshotSourceAssignment = ConfirmationSnapshotAssignment & {
  staffId: Id<"staffs">;
};

export function normalizeConfirmationSnapshotAssignments(
  assignments: ConfirmationSnapshotAssignment[],
): ConfirmationSnapshotAssignment[] {
  return assignments
    .map((assignment) => ({
      date: assignment.date,
      startTime: assignment.startTime,
      endTime: assignment.endTime,
      positionId: assignment.positionId,
      ...(assignment.optionId ? { optionId: assignment.optionId } : {}),
      ...snapshotBreaksField(assignment),
    }))
    .sort((a, b) => {
      const aKey = [a.date, a.startTime, a.endTime, a.positionId, a.optionId ?? ""].join("|");
      const bKey = [b.date, b.startTime, b.endTime, b.positionId, b.optionId ?? ""].join("|");
      return aKey.localeCompare(bKey);
    });
}

// 休憩のない勤務にはfieldを出さない。休憩の導入前に保存したsnapshotのsignatureと同じ文字列を保つためである。
function snapshotBreaksField(assignment: ConfirmationSnapshotAssignment) {
  const breaks = sortShiftBreaks(assignment.breaks ?? []).map((item) => ({
    startTime: item.startTime,
    endTime: item.endTime,
  }));
  return breaks.length > 0 ? { breaks } : {};
}

export function buildConfirmationSnapshotSignature(assignments: ConfirmationSnapshotAssignment[]): string {
  return JSON.stringify(normalizeConfirmationSnapshotAssignments(assignments));
}

export function canonicalizeConfirmationSnapshotAssignments(
  assignments: ConfirmationSnapshotAssignment[],
): ConfirmationSnapshotAssignment[] {
  return normalizeExactAdjacentTimeAssignments(assignments)
    .map((assignment) => ({
      date: assignment.date,
      startTime: assignment.startTime,
      endTime: assignment.endTime,
      positionId: assignment.positionId,
      // signatureのrolling互換はbuild側で維持し、意味比較用のpresenceだけは失わない。
      ...(assignment.optionId !== undefined ? { optionId: assignment.optionId } : {}),
      ...snapshotBreaksField(assignment),
    }))
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.startTime.localeCompare(b.startTime) ||
        a.endTime.localeCompare(b.endTime) ||
        String(a.positionId).localeCompare(String(b.positionId)) ||
        Number(a.optionId !== undefined) - Number(b.optionId !== undefined) ||
        (a.optionId ?? "").localeCompare(b.optionId ?? "") ||
        JSON.stringify(a.breaks ?? []).localeCompare(JSON.stringify(b.breaks ?? [])),
    );
}

export function hasValidConfirmationSnapshotSignature(args: {
  assignments: ConfirmationSnapshotAssignment[];
  signature: string;
}): boolean {
  return args.signature === buildConfirmationSnapshotSignature(args.assignments);
}

// 休憩はスタッフへの通知に出さないため、休憩だけの違いは変更として扱わない。
function omitBreaks(assignments: ConfirmationSnapshotAssignment[]): ConfirmationSnapshotAssignment[] {
  return assignments.map(({ breaks: _breaks, ...assignment }) => assignment);
}

/** raw signatureが正しい保存済みsnapshotだけを、休憩を除いた勤務内容の意味で比較する。 */
export function confirmationSnapshotMatchesAssignments(
  snapshot: { assignments: ConfirmationSnapshotAssignment[]; signature: string },
  currentAssignments: ConfirmationSnapshotAssignment[],
  canonicalizeTime: boolean,
): boolean {
  if (!hasValidConfirmationSnapshotSignature(snapshot)) return false;
  const snapshotAssignments = canonicalizeTime
    ? canonicalizeConfirmationSnapshotAssignments(omitBreaks(snapshot.assignments))
    : normalizeConfirmationSnapshotAssignments(omitBreaks(snapshot.assignments));
  const normalizedCurrentAssignments = canonicalizeTime
    ? canonicalizeConfirmationSnapshotAssignments(omitBreaks(currentAssignments))
    : normalizeConfirmationSnapshotAssignments(omitBreaks(currentAssignments));
  return canonicalizeTime
    ? JSON.stringify(snapshotAssignments) === JSON.stringify(normalizedCurrentAssignments)
    : buildConfirmationSnapshotSignature(snapshotAssignments) ===
        buildConfirmationSnapshotSignature(normalizedCurrentAssignments);
}

export function buildConfirmationSnapshotsForStaffs(
  staffIds: Id<"staffs">[],
  assignments: ConfirmationSnapshotSourceAssignment[],
  canonicalizeTime: boolean,
): ConfirmationSnapshot[] {
  const assignmentsByStaffId = new Map<Id<"staffs">, ConfirmationSnapshotAssignment[]>();

  for (const assignment of assignments) {
    const staffAssignments = assignmentsByStaffId.get(assignment.staffId) ?? [];
    staffAssignments.push(assignment);
    assignmentsByStaffId.set(assignment.staffId, staffAssignments);
  }

  return staffIds.map((staffId) => {
    const staffAssignments = assignmentsByStaffId.get(staffId) ?? [];
    const normalizedAssignments = canonicalizeTime
      ? canonicalizeConfirmationSnapshotAssignments(staffAssignments)
      : normalizeConfirmationSnapshotAssignments(staffAssignments);
    return {
      staffId,
      assignments: normalizedAssignments,
      signature: buildConfirmationSnapshotSignature(normalizedAssignments),
    };
  });
}

export async function upsertConfirmationSnapshotRecord(
  ctx: MutationCtx,
  args: {
    recruitmentId: Id<"recruitments">;
    staffId: Id<"staffs">;
    assignments: ConfirmationSnapshotAssignment[];
    sentAt: number;
    canonicalizeTime: boolean;
  },
) {
  const now = Date.now();
  const assignments = args.canonicalizeTime
    ? canonicalizeConfirmationSnapshotAssignments(args.assignments)
    : normalizeConfirmationSnapshotAssignments(args.assignments);
  const signature = buildConfirmationSnapshotSignature(assignments);
  const existing = await ctx.db
    .query("shiftConfirmationSnapshots")
    .withIndex("by_recruitmentId_staffId", (q) => q.eq("recruitmentId", args.recruitmentId).eq("staffId", args.staffId))
    .first();
  if (existing) {
    await ctx.db.patch(existing._id, {
      signature,
      assignments,
      sentAt: args.sentAt,
      updatedAt: now,
    });
    return existing._id;
  }
  return await ctx.db.insert("shiftConfirmationSnapshots", {
    recruitmentId: args.recruitmentId,
    staffId: args.staffId,
    signature,
    assignments,
    sentAt: args.sentAt,
    updatedAt: now,
  });
}
