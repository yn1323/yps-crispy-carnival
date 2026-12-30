import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { generateDateRange } from "../_lib/dateFormat";
import type { ShiftSubmissionPattern } from "../_lib/submissionPattern";
import {
  DEFAULT_POSITION_NAME,
  POSITION_ACTIVE_LIMIT,
  RECRUITMENT_PERIOD_DAYS_MAX,
  SHIFT_DAY_TEMPLATE_LIMIT,
} from "../constants";
import { listNationalHolidayDates } from "../nationalHoliday/service";
import { filterDetailPositions, isPositionsUnsplit } from "../position/service";
import {
  buildEmptyDayRequirements,
  type DayRequirements,
  type DayStaffingSource,
  filterDayRequirementsByPositions,
  projectDayRequirementsForPattern,
  resolveDayStaffing,
} from "./dayTemplates";

type DbCtx = Pick<QueryCtx | MutationCtx, "db">;

/** 店舗の有効なポジションを、設定した並び順で返す。 */
export async function listActivePositions(ctx: DbCtx, shopId: Id<"shops">): Promise<Doc<"positions">[]> {
  // 既存データの読み取り窓（50件）に合わせて読み、並び順はsortOrderと作成順で安定させる。
  const positions = await ctx.db
    .query("positions")
    .withIndex("by_shopId_isDeleted", (q) => q.eq("shopId", shopId).eq("isDeleted", false))
    .take(50);
  return positions.sort((left, right) => left.sortOrder - right.sortOrder || left._creationTime - right._creationTime);
}

/**
 * 店舗の「くわしく」表示で使うポジションを、設定した並び順で返す。
 * 有効なポジションから、「シンプル」表示だけが使う「シフト」を除いたもの。設定ページ、必要人数、スキル、自動作成はこの一覧だけを扱う。
 */
export async function listDetailPositions(ctx: DbCtx, shopId: Id<"shops">): Promise<Doc<"positions">[]> {
  return filterDetailPositions(await listActivePositions(ctx, shopId));
}

/** 「くわしく」表示で使うポジションのID。受け取ったポジションが、必要人数とスキルに使えるものかを確かめるために使う。 */
export async function listDetailPositionIds(ctx: DbCtx, shopId: Id<"shops">): Promise<Set<Id<"positions">>> {
  const positions = await listDetailPositions(ctx, shopId);
  return new Set(positions.map((position) => position._id));
}

/**
 * 募集のシフトを表示・検証するときに使うポジション。
 * isDeletedは、削除したあとも勤務が使っているポジションにだけtrueで付ける。新しい勤務の選択肢と必要人数には使わない。
 */
export type RecruitmentPosition = {
  _id: Id<"positions">;
  name: string;
  color: string;
  isDefault: boolean;
  isDeleted?: boolean;
};

/** 設定のポジションから、画面へ返す項目だけを取り出す。 */
export function toPositionDto(position: Doc<"positions">): RecruitmentPosition {
  return { _id: position._id, name: position.name, color: position.color, isDefault: position.isDefault };
}

/** 確定済みの募集が持つ、確定した時点のポジション。未確定の募集と、確定時の一覧を持たない募集はnullを返す。 */
function getConfirmedPositions(recruitment: Pick<Doc<"recruitments">, "status" | "confirmedPositions">) {
  const confirmed = recruitment.status === "confirmed" ? recruitment.confirmedPositions : undefined;
  return confirmed && confirmed.length > 0 ? confirmed : null;
}

/**
 * 勤務が使っている、同じ店舗の削除済みのポジションを、並び順（sortOrderと作成順）で返す。削除済みの印を付ける。
 * 名前が仮の名前のままのものは返さない。その勤務はポジションを持たない勤務として、既定のポジションで表示する。
 * 有効なポジションを分けていない店舗では、仮の名前を画面や通知に出さないため、1つも返さない。
 * 読み取りは、勤務が指しているIDのうち、有効なポジションでないものの数だけのgetに収める。
 */
export async function listDeletedPositionsInUse(
  ctx: DbCtx,
  args: {
    shopId: Id<"shops">;
    activePositions: ReadonlyArray<{ _id: Id<"positions">; name: string; isDefault: boolean }>;
    positionIds: Iterable<Id<"positions">>;
  },
): Promise<RecruitmentPosition[]> {
  if (isPositionsUnsplit(args.activePositions)) return [];
  const activeIds = new Set(args.activePositions.map((position) => position._id));
  const candidateIds = [...new Set(args.positionIds)].filter((positionId) => !activeIds.has(positionId));
  const candidates = await Promise.all(candidateIds.map((positionId) => ctx.db.get(positionId)));
  return candidates
    .filter(
      (position): position is Doc<"positions"> =>
        position !== null &&
        position.shopId === args.shopId &&
        position.isDeleted &&
        position.name !== DEFAULT_POSITION_NAME,
    )
    .sort((left, right) => left.sortOrder - right.sortOrder || left._creationTime - right._creationTime)
    .map((position) => ({
      _id: position._id,
      name: position.name,
      color: position.color,
      isDefault: false,
      isDeleted: true,
    }));
}

/** 確定した時点のポジションを使う募集かを返す。listRecruitmentPositionsが確定時の一覧を返す条件と同じである。 */
export function usesConfirmedPositions(
  recruitment: Pick<Doc<"recruitments">, "status" | "confirmedPositions">,
): boolean {
  return getConfirmedPositions(recruitment) !== null;
}

/**
 * 募集で使うポジションを、並び順で返す。
 * 確定済みの募集は確定した時点の一覧を返し、あとから設定の名前を変えても削除しても変わらない。
 * 確定した時点ですでに削除していて、勤務だけが使っていたポジションも、削除済みの印付きで含む。
 * 未確定の募集と、確定時の一覧を持たない募集は、いまの設定（有効なポジション）を返す。
 */
export async function listRecruitmentPositions(
  ctx: DbCtx,
  recruitment: Pick<Doc<"recruitments">, "shopId" | "status" | "confirmedPositions">,
): Promise<RecruitmentPosition[]> {
  const confirmed = getConfirmedPositions(recruitment);
  if (confirmed) {
    return confirmed.map((position) => ({
      _id: position.positionId,
      name: position.name,
      color: position.color,
      isDefault: position.isDefault,
      ...(position.isDeleted ? { isDeleted: true } : {}),
    }));
  }
  const positions = await listActivePositions(ctx, recruitment.shopId);
  return positions.map(toPositionDto);
}

/**
 * 募集の「くわしく」表示で使うポジションを、並び順で返す。
 * listRecruitmentPositionsから、「シンプル」表示だけが使う「シフト」を除いたもの。確定した時点の一覧にも同じ判定を使う。
 * 画面、スタッフ向けの確定シフト、通知、自動作成へ渡す一覧は、こちらを使う。
 */
export async function listRecruitmentDetailPositions(
  ctx: DbCtx,
  recruitment: Pick<Doc<"recruitments">, "shopId" | "status" | "confirmedPositions">,
): Promise<RecruitmentPosition[]> {
  return filterDetailPositions(await listRecruitmentPositions(ctx, recruitment));
}

/**
 * 「くわしく」表示で使う有効なポジションがちょうど1件のとき、そのIDを返す。それ以外はnullを返す。
 * この間は、「シフト」に入っている勤務を、その1件のポジションの勤務と同じに扱う。
 */
export function findSoleDetailPositionId(
  detailPositions: ReadonlyArray<Pick<RecruitmentPosition, "_id" | "isDeleted">>,
): Id<"positions"> | null {
  const active = detailPositions.filter((position) => !position.isDeleted);
  return active.length === 1 ? active[0]._id : null;
}

/**
 * 勤務を、読む側へ渡す形へ直す。保存してある勤務は変えない。
 * 「くわしく」表示で使う有効なポジションが1件の間は、一覧にないポジションの勤務（「シフト」の勤務）を、その1件の勤務にする。
 * 続いた勤務を1つの時間にまとめ、人数にも同じポジションとして数えられるようにするためである。
 * 2件以上、または0件のときは、そのまま返す。
 */
export function projectAssignmentsOntoSoleDetailPosition<Assignment extends { positionId: Id<"positions"> }>(
  assignments: readonly Assignment[],
  detailPositions: ReadonlyArray<Pick<RecruitmentPosition, "_id" | "isDeleted">>,
): Assignment[] {
  const solePositionId = findSoleDetailPositionId(detailPositions);
  if (solePositionId === null) return [...assignments];
  const knownIds = new Set(detailPositions.map((position) => position._id));
  return assignments.map((assignment) =>
    knownIds.has(assignment.positionId) ? assignment : { ...assignment, positionId: solePositionId },
  );
}

export async function listDayTemplates(ctx: DbCtx, shopId: Id<"shops">): Promise<Doc<"shiftDayTemplates">[]> {
  const templates = await ctx.db
    .query("shiftDayTemplates")
    .withIndex("by_shopId", (q) => q.eq("shopId", shopId))
    .take(SHIFT_DAY_TEMPLATE_LIMIT + 1);
  return templates
    .slice(0, SHIFT_DAY_TEMPLATE_LIMIT)
    .sort((left, right) => left.sortOrder - right.sortOrder || left._creationTime - right._creationTime);
}

/**
 * 設定ページへ返すテンプレートを作る。
 * 保存済みの必要人数の種類が店舗のいまの集め方と違うテンプレートは、いまの種類の空の必要人数にして、入れ直しが要ることを伝える。
 * 時間指定で受付時間の外に出たバーは、消さずにそのまま返す。
 * 削除済みのポジションを指すバーと人数、店舗の勤務パターンにないものは返さない。
 */
export function toDayTemplateDto(
  template: Doc<"shiftDayTemplates">,
  pattern: ShiftSubmissionPattern,
  activePositionIds: ReadonlySet<Id<"positions">>,
) {
  const requiresReentry = template.requirements.kind !== pattern.kind;
  const requirements: DayRequirements<Id<"positions">> = requiresReentry
    ? buildEmptyDayRequirements(pattern.kind)
    : template.requirements.kind === "time"
      ? template.requirements
      : (projectDayRequirementsForPattern(template.requirements, pattern) ?? buildEmptyDayRequirements(pattern.kind));
  return {
    _id: template._id,
    name: template.name,
    weekdays: template.weekdays,
    appliesToHolidays: template.appliesToHolidays,
    requirements: filterDayRequirementsByPositions(requirements, activePositionIds),
    requiresReentry,
  };
}

export type RecruitmentStaffingDay = {
  date: string;
  source: DayStaffingSource;
  templateId: Id<"shiftDayTemplates"> | null;
  templateName: string | null;
  requirements: DayRequirements<Id<"positions">> | null;
};

/**
 * 募集期間の各日に当たる必要人数を、いまのテンプレート、その日だけの指定、祝日の表から決める。
 * 必要人数は募集の集め方へ写し、削除済みのポジションを除く。
 * 未確定の募集のシフト表と、確定時の保存の両方が同じ結果を使う。
 */
export async function resolveRecruitmentStaffingDays(
  ctx: DbCtx,
  args: {
    shopId: Id<"shops">;
    recruitment: Pick<Doc<"recruitments">, "periodStart" | "periodEnd" | "submissionPattern">;
    templates: ReadonlyArray<Doc<"shiftDayTemplates">>;
    activePositionIds: ReadonlySet<Id<"positions">>;
  },
): Promise<RecruitmentStaffingDay[]> {
  const { recruitment } = args;
  const [overrides, holidayDates] = await Promise.all([
    // その日だけの指定は1日1件で、募集期間は最大31日である。
    ctx.db
      .query("shiftDayTemplateOverrides")
      .withIndex("by_shopId_and_date", (q) =>
        q.eq("shopId", args.shopId).gte("date", recruitment.periodStart).lte("date", recruitment.periodEnd),
      )
      .take(RECRUITMENT_PERIOD_DAYS_MAX),
    listNationalHolidayDates(ctx, recruitment.periodStart, recruitment.periodEnd),
  ]);
  const templates = args.templates.map((template) => ({
    id: template._id,
    name: template.name,
    weekdays: template.weekdays,
    appliesToHolidays: template.appliesToHolidays,
    requirements: template.requirements,
  }));

  return generateDateRange(recruitment.periodStart, recruitment.periodEnd).map((date) => {
    const resolved = resolveDayStaffing({ date, templates, overrides, holidayDates });
    const projected = projectDayRequirementsForPattern(resolved.requirements, recruitment.submissionPattern);
    return {
      date,
      source: resolved.source,
      templateId: resolved.templateId,
      templateName: resolved.templateName,
      requirements: projected ? filterDayRequirementsByPositions(projected, args.activePositionIds) : null,
    };
  });
}

/**
 * スタッフのポジションごとの扱いのうち、いまも有効なポジションの項目だけを、ポジションの並び順で返す。
 */
export function toPositionSkillsDto(
  staff: Pick<Doc<"staffs">, "positionSkills">,
  activePositions: ReadonlyArray<Pick<Doc<"positions">, "_id">>,
) {
  const levelByPositionId = new Map((staff.positionSkills ?? []).map((skill) => [skill.positionId, skill.level]));
  return activePositions.flatMap((position) => {
    const level = levelByPositionId.get(position._id);
    return level ? [{ positionId: position._id, level }] : [];
  });
}

export const ACTIVE_POSITION_LIMIT_MESSAGE = `ポジションは${POSITION_ACTIVE_LIMIT}件まで登録できます`;
