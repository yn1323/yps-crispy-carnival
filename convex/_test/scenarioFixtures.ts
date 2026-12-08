import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { todayJST } from "../_lib/dateFormat";
import { generateUUID } from "../_lib/uuid";
import type { ScenarioTest } from "./scenarioBuilders";

type ManagerIdentity =
  | string
  | {
      subject: string;
      name?: string;
      email?: string;
      emailVerified?: boolean;
    };

type RecruitmentInput = {
  periodStart: string;
  periodEnd: string;
  deadline: string;
  shopClosedDates?: string[];
};

type StaffEntry = {
  name: string;
  email: string;
};

type ShiftRequest = {
  date: string;
  startTime: string;
  endTime: string;
};

type SubmitShiftSelectionInput =
  | { kind: "time"; requests: ShiftRequest[] }
  | { kind: "dateOnly"; workingDates: string[] }
  | { kind: "shiftType"; selections: Array<{ date: string; optionId: string }> };

type ShiftAssignment = ShiftRequest & {
  staffId: Id<"staffs">;
  positionId?: Id<"positions">;
  optionId?: string;
  breaks?: Array<{ startTime: string; endTime: string }>;
};

type ShiftSubmissionPattern =
  | { kind: "time"; startTime: string; endTime: string }
  | { kind: "dateOnly" }
  | { kind: "shiftType"; options: ShiftTypeOption[] };

type DayRequirementsInput =
  | { kind: "time"; bars: Array<{ positionId: Id<"positions">; startTime: string; endTime: string }> }
  | {
      kind: "shiftType";
      options: Array<{ optionId: string; counts: Array<{ positionId: Id<"positions">; count: number }> }>;
    }
  | { kind: "dateOnly"; counts: Array<{ positionId: Id<"positions">; count: number }> };

type DayTemplateInput = {
  id?: Id<"shiftDayTemplates">;
  name: string;
  weekdays: Array<"sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat">;
  appliesToHolidays: boolean;
  requirements: DayRequirementsInput;
};

type ShopSettingsInput = {
  shopName: string;
  submissionPattern?: ShiftSubmissionPattern;
};

type UpdateShopSettingsInput = ShopSettingsInput & {
  regularClosedDays: Array<"sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat">;
};

type ShiftTypeOption = {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  sortOrder: number;
};

const resolveSubmissionPattern = (args: ShopSettingsInput): ShiftSubmissionPattern =>
  args.submissionPattern ?? { kind: "time", startTime: "09:00", endTime: "22:00" };

export function createScenario(t: ScenarioTest) {
  return {
    manager(identity: ManagerIdentity) {
      const asManager = t.withIdentity(typeof identity === "string" ? { subject: identity } : identity);
      let selectedShopId: Id<"shops"> | null = null;

      // Scenario fixture では単一店舗を選択中店舗として解決し、public API には必ず shopId を明示する。
      const getSelectedShopId = async () => {
        if (selectedShopId) return selectedShopId;
        const [selectedShop] = await asManager.query(api.dashboard.queries.getMyShops, {});
        const shopId = selectedShop?.shopId ?? null;
        if (!shopId) throw new Error("Scenario manager shop is not selected");
        selectedShopId = shopId;
        return shopId;
      };
      const getSelectedOrganizationId = async () => {
        const shopId = await getSelectedShopId();
        return await t.run(async (ctx) => {
          const shop = await ctx.db.get(shopId);
          if (!shop?.organizationId) throw new Error("Scenario organization is not canonical");
          return shop.organizationId;
        });
      };
      const getSelectedManagerScope = async () => ({
        shopId: await getSelectedShopId(),
        expectedOrganizationId: await getSelectedOrganizationId(),
      });

      return {
        async setupShopAndManager(
          args: ShopSettingsInput & { managerName: string; managerEmail: string; acceptedLegal: true },
        ) {
          const shopId = await asManager.mutation(api.setup.mutations.setupShopAndManager, {
            shopName: args.shopName,
            submissionPattern: resolveSubmissionPattern(args),
            managerName: args.managerName,
            managerEmail: args.managerEmail,
            acceptedLegal: args.acceptedLegal,
          });
          selectedShopId = shopId;
          return shopId;
        },
        async createOrganization(args: ShopSettingsInput) {
          return asManager.mutation(api.setup.mutations.createOrganizationForApp, {
            organizationId: await getSelectedOrganizationId(),
            shopName: args.shopName,
            submissionPattern: resolveSubmissionPattern(args),
            regularClosedDays: [],
            requestId: generateUUID(),
          });
        },
        // 複数組織のシナリオでは、操作対象の店舗を明示して選択中店舗の暗黙解決に依存しない。
        selectShop(shopId: Id<"shops">) {
          selectedShopId = shopId;
        },
        getMyShops() {
          return asManager.query(api.dashboard.queries.getMyShops, {});
        },
        async getOrganizationSettings() {
          return asManager.query(api.organization.queries.getSettings, await getSelectedManagerScope());
        },
        async addShop(args: ShopSettingsInput) {
          const { expectedOrganizationId } = await getSelectedManagerScope();
          return asManager.mutation(api.organization.mutations.addShopForOrganization, {
            organizationId: expectedOrganizationId,
            shopName: args.shopName,
            submissionPattern: resolveSubmissionPattern(args),
            regularClosedDays: [],
            requestId: generateUUID(),
          });
        },
        // 店舗設定の「店舗を削除」。
        async deleteShop(shopId: Id<"shops">) {
          return asManager.mutation(api.organization.mutations.deleteShop, {
            shopId,
            confirmShopId: shopId,
            expectedOrganizationId: await getSelectedOrganizationId(),
            requestId: generateUUID(),
          });
        },
        // 「プランと支払い」の「支払いのお知らせ先」の変更。
        async updateBillingEmail(email: string) {
          return asManager.mutation(api.organizationBilling.mutations.updateBillingEmailForOrganization, {
            organizationId: await getSelectedOrganizationId(),
            email,
            requestId: generateUUID(),
          });
        },
        async deleteOrganization() {
          const shopId = await getSelectedShopId();
          const organization = await t.run(async (ctx) => {
            const shop = await ctx.db.get(shopId);
            if (!shop?.organizationId) throw new Error("Scenario organization is not canonical");
            const current = await ctx.db.get(shop.organizationId);
            if (!current) throw new Error("Scenario organization is not found");
            return current;
          });
          return asManager.mutation(api.organization.mutations.deleteOrganizationForOrganization, {
            organizationId: organization._id,
            confirmOrganizationId: organization._id,
            expectedOrganizationUpdatedAt: organization.updatedAt,
            requestId: generateUUID(),
          });
        },
        async createRecruitment(args: RecruitmentInput) {
          return asManager.mutation(api.recruitment.mutations.createRecruitment, {
            ...args,
            shopClosedDates: args.shopClosedDates ?? [],
            ...(await getSelectedManagerScope()),
          });
        },
        // シフト募集の編集（期間、提出期限、休業日）。
        async updateRecruitment(
          args: RecruitmentInput & { recruitmentId: Id<"recruitments">; expectedEditVersion: number },
        ) {
          return asManager.mutation(api.recruitment.mutations.updateRecruitment, {
            ...args,
            shopClosedDates: args.shopClosedDates ?? [],
            ...(await getSelectedManagerScope()),
          });
        },
        async deleteRecruitment(recruitmentId: Id<"recruitments">) {
          return asManager.mutation(api.recruitment.mutations.deleteRecruitment, {
            recruitmentId,
            ...(await getSelectedManagerScope()),
          });
        },
        async updateShopSettings(args: UpdateShopSettingsInput) {
          return asManager.mutation(api.shop.mutations.updateShopSettings, {
            shopName: args.shopName,
            regularClosedDays: args.regularClosedDays,
            submissionPattern: resolveSubmissionPattern(args),
            ...(await getSelectedManagerScope()),
          });
        },
        async addStaffs(entries: StaffEntry[]) {
          const result = await asManager.mutation(api.staff.mutations.addStaffs, {
            entries,
            requestId: generateUUID(),
            ...(await getSelectedManagerScope()),
          });
          return result.staffIds;
        },
        // スタッフのページで、行をドラッグして並べ替える前に読む、いまの並び順。
        async getStaffOrderEditor() {
          return asManager.query(api.appOrganization.staffOrderQueries.getOrganizationStaffOrderEditor, {
            organizationId: await getSelectedOrganizationId(),
          });
        },
        // スタッフのページで、行をドラッグして並べ替えたときの保存。
        async saveStaffOrder(args: { orderedPersonIds: Id<"organizationPeople">[]; expectedOrderFingerprint: string }) {
          return asManager.mutation(api.appOrganization.staffOrderMutations.saveOrganizationStaffOrder, {
            organizationId: await getSelectedOrganizationId(),
            ...args,
          });
        },
        // スタッフ詳細の「組織から削除」。確認に出した勤務の件数と一緒に送る。
        async removePersonFromOrganization(personId: Id<"organizationPeople">) {
          const scope = await getSelectedManagerScope();
          const detail = await asManager.query(api.organization.userDetailQueries.getUserDetail, {
            ...scope,
            personId,
            now: Date.now(),
          });
          return asManager.mutation(api.organization.mutations.removePersonFromOrganization, {
            ...scope,
            personId,
            requestId: generateUUID(),
            ...(detail?.removalPreview.kind === "ready"
              ? {
                  removalPreview: {
                    assignmentCount: detail.removalPreview.assignmentCount,
                    fingerprint: detail.removalPreview.fingerprint,
                  },
                }
              : {}),
          });
        },
        // スタッフ追加の「組織から探して追加する」。
        async addOrganizationPeopleToShop(personIds: Id<"organizationPeople">[]) {
          return asManager.mutation(api.staff.mutations.addOrganizationPeopleToShop, {
            personIds,
            requestId: generateUUID(),
            ...(await getSelectedManagerScope()),
          });
        },
        async inviteStaffAsManager(staffId: Id<"staffs">) {
          const staff = await t.run((ctx) => ctx.db.get(staffId));
          if (
            !staff?.organizationId ||
            !staff.organizationPersonId ||
            staff.shopId !== (await getSelectedShopId()) ||
            staff.organizationId !== (await getSelectedOrganizationId())
          ) {
            throw new Error("Scenario manager invitation target is not canonical");
          }
          return asManager.mutation(api.organizationInvitation.mutations.issueForOrganization, {
            organizationId: await getSelectedOrganizationId(),
            recipient: { kind: "existingStaff", personId: staff.organizationPersonId },
            requestId: generateUUID(),
          });
        },
        async issueExternalManagerInvitation(args: { invitedName: string; email: string }) {
          return asManager.mutation(api.organizationInvitation.mutations.issueForOrganization, {
            organizationId: await getSelectedOrganizationId(),
            recipient: { kind: "external", invitedName: args.invitedName, email: args.email },
            requestId: generateUUID(),
          });
        },
        acceptManagerInvitation(token: string) {
          return asManager.action(api.organizationInvitation.acceptanceActions.accept, { token });
        },
        async removeManagerRole(personId: Id<"organizationPeople">) {
          return asManager.mutation(api.organization.mutations.removeManagerRoleForOrganization, {
            organizationId: await getSelectedOrganizationId(),
            personId,
            requestId: generateUUID(),
          });
        },
        async editStaff(args: { staffId: Id<"staffs">; name: string; email: string }) {
          const shopId = await getSelectedShopId();
          const expectedOrganizationId = await getSelectedOrganizationId();
          const personId = await t.run(async (ctx) => {
            const staff = await ctx.db.get(args.staffId);
            if (
              !staff ||
              staff.isDeleted ||
              !staff.organizationPersonId ||
              staff.shopId !== shopId ||
              staff.organizationId !== expectedOrganizationId
            ) {
              throw new Error("Scenario staff profile target is not canonical");
            }
            const person = await ctx.db.get(staff.organizationPersonId);
            if (!person || person.organizationId !== expectedOrganizationId || person.status !== "active") {
              throw new Error("Scenario staff profile target is not canonical");
            }
            return person._id;
          });
          return asManager.mutation(api.organization.mutations.updatePersonProfile, {
            shopId,
            expectedOrganizationId,
            personId,
            name: args.name,
            email: args.email,
            requestId: generateUUID(),
          });
        },
        async sendOpenRecruitmentNotifications(staffId: Id<"staffs">) {
          return asManager.mutation(api.staff.mutations.sendOpenRecruitmentNotifications, {
            staffId,
            ...(await getSelectedManagerScope()),
          });
        },
        async sendCurrentShiftNotification(staffId: Id<"staffs">) {
          return asManager.mutation(api.staff.mutations.sendCurrentShiftNotification, {
            staffId,
            ...(await getSelectedManagerScope()),
          });
        },
        // 要対応の「送れなかった通知」の一覧。
        async listOpenNotificationFailures(paginationOpts = { numItems: 20, cursor: null as string | null }) {
          return asManager.query(api.notificationOutbox.queries.listOpenFailures, {
            paginationOpts,
            ...(await getSelectedManagerScope()),
          });
        },
        // 「送れなかった通知」の「再送する」。
        async resendNotificationFailure(failureId: Id<"notificationFailureInbox">) {
          return asManager.mutation(api.notificationOutbox.mutations.resendFailure, {
            failureId,
            ...(await getSelectedManagerScope()),
          });
        },
        // 「送れなかった通知」の「破棄」。
        async dismissNotificationFailure(failureId: Id<"notificationFailureInbox">) {
          return asManager.mutation(api.notificationOutbox.mutations.resolveFailure, {
            failureId,
            ...(await getSelectedManagerScope()),
          });
        },
        async removePersonFromShop(staffId: Id<"staffs">) {
          return asManager.mutation(api.organization.mutations.removePersonFromShop, {
            staffId,
            shopId: await getSelectedShopId(),
            requestId: generateUUID(),
          });
        },
        async setShiftExclusion(staffId: Id<"staffs">, excluded: boolean) {
          return asManager.mutation(api.staff.mutations.setShiftExclusion, {
            staffId,
            excluded,
            ...(await getSelectedManagerScope()),
          });
        },
        async saveShiftAssignments(args: {
          recruitmentId: Id<"recruitments">;
          assignments: ShiftAssignment[];
          isDetailMode?: boolean;
        }) {
          return asManager.mutation(api.shiftBoard.mutations.saveShiftAssignments, {
            ...args,
            ...(await getSelectedManagerScope()),
          });
        },
        async confirmRecruitment(recruitmentId: Id<"recruitments">) {
          return asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
            recruitmentId,
            ...(await getSelectedManagerScope()),
          });
        },
        // シフト表の「表示設定」の「シンプル / くわしく」の切り替え。
        async switchShiftDetailMode(args: { recruitmentId: Id<"recruitments">; isDetailMode: boolean }) {
          return asManager.mutation(api.shiftBoard.mutations.switchShiftDetailMode, {
            ...args,
            ...(await getSelectedManagerScope()),
          });
        },
        // シフト表が、まだ通知していない変更を示すために読む、前回通知した勤務。
        async getShiftConfirmationBaseline(recruitmentId: Id<"recruitments">) {
          return asManager.query(api.shiftBoard.queries.getShiftConfirmationBaseline, {
            recruitmentId,
            ...(await getSelectedManagerScope()),
          });
        },
        // 確定済みのシフト表の「変更を通知」に当たる。
        async notifyShiftChanges(recruitmentId: Id<"recruitments">) {
          return asManager.mutation(api.shiftBoard.mutations.confirmRecruitment, {
            recruitmentId,
            intent: "resend",
            ...(await getSelectedManagerScope()),
          });
        },
        async generateLineLinkToken(staffId: Id<"staffs">) {
          return asManager.mutation(api.line.mutations.generateLinkToken, {
            staffId,
            ...(await getSelectedManagerScope()),
          });
        },
        getCurrentUser() {
          return asManager.query(api.dashboard.queries.getCurrentUser, {});
        },
        async getDashboardShop() {
          return asManager.query(api.dashboard.queries.getDashboardShop, await getSelectedManagerScope());
        },
        async getDashboardStaffs(paginationOpts = { numItems: 20, cursor: null as string | null }) {
          return asManager.query(api.dashboard.queries.getDashboardStaffs, {
            paginationOpts,
            ...(await getSelectedManagerScope()),
          });
        },
        // ダッシュボードの画面と同じく、並び順の状態を読んでからスタッフ一覧を読む。
        async getDashboardStaffsInSavedOrder(paginationOpts = { numItems: 20, cursor: null as string | null }) {
          const scope = await getSelectedManagerScope();
          const orderScope = await asManager.query(api.dashboard.queries.getDashboardStaffOrderScope, scope);
          return asManager.query(api.dashboard.queries.getDashboardStaffs, {
            paginationOpts,
            ...(orderScope.mode === "ordered" ? { orderRevision: orderScope.revision } : {}),
            ...scope,
          });
        },
        async getDashboardRecruitments(paginationOpts = { numItems: 20, cursor: null as string | null }) {
          return asManager.query(api.dashboard.queries.getDashboardRecruitments, {
            paginationOpts,
            ...(await getSelectedManagerScope()),
          });
        },
        getManagerConsentStatus() {
          return asManager.query(api.legal.queries.getManagerConsentStatus, {});
        },
        async getShiftBoardData(recruitmentId: Id<"recruitments">, refreshDayKey: string = todayJST()) {
          return asManager.query(api.shiftBoard.queries.getShiftBoardData, {
            recruitmentId,
            ...(await getSelectedManagerScope()),
            refreshDayKey,
          });
        },
        async getShiftBoardDateNotes(recruitmentId: Id<"recruitments">) {
          return asManager.query(api.shiftBoard.queries.getShiftBoardDateNotes, {
            recruitmentId,
            ...(await getSelectedManagerScope()),
          });
        },
        async getShiftBoardStaffing(recruitmentId: Id<"recruitments">) {
          return asManager.query(api.shiftBoard.queries.getShiftBoardStaffing, {
            recruitmentId,
            ...(await getSelectedManagerScope()),
          });
        },
        async getShiftSetup() {
          return asManager.query(api.shiftSetup.queries.getShiftSetup, await getSelectedManagerScope());
        },
        async savePositions(positions: Array<{ id?: Id<"positions">; name: string; color: string }>) {
          return asManager.mutation(api.shiftSetup.mutations.savePositions, {
            positions,
            ...(await getSelectedManagerScope()),
          });
        },
        // 必要人数設定の「3. スタッフのスキル」の「保存する」。
        async saveStaffShiftProfiles(
          profiles: Array<{
            staffId: Id<"staffs">;
            positionSkills: Array<{ positionId: Id<"positions">; level: "unavailable" | "newcomer" | "lead" }>;
          }>,
        ) {
          return asManager.mutation(api.shiftSetup.mutations.saveStaffShiftProfiles, {
            profiles,
            ...(await getSelectedManagerScope()),
          });
        },
        async saveDayTemplates(templates: DayTemplateInput[]) {
          return asManager.mutation(api.shiftSetup.mutations.saveDayTemplates, {
            templates,
            ...(await getSelectedManagerScope()),
          });
        },
        async applyDayTemplateToDates(args: {
          recruitmentId: Id<"recruitments">;
          dates: string[];
          templateId: Id<"shiftDayTemplates"> | null;
        }) {
          return asManager.mutation(api.shiftSetup.mutations.applyDayTemplateToDates, {
            ...args,
            ...(await getSelectedManagerScope()),
          });
        },
        async saveDayCustomRequirements(args: {
          recruitmentId: Id<"recruitments">;
          date: string;
          requirements: DayRequirementsInput;
        }) {
          return asManager.mutation(api.shiftSetup.mutations.saveDayCustomRequirements, {
            ...args,
            ...(await getSelectedManagerScope()),
          });
        },
      };
    },
    staff() {
      return {
        verifyMagicLink(token: string, accessKind: "submit" | "view" = "submit") {
          return t.mutation(api.staffAuth.mutations.verifyToken, { token, accessKind });
        },
        getSubmissionPageData(args: { sessionToken: string; recruitmentId: Id<"recruitments"> }) {
          return t.query(api.shiftSubmission.queries.getSubmissionPageData, { ...args, accessKind: "submit" });
        },
        getRecruitmentInfo(recruitmentId: Id<"recruitments">) {
          return t.query(api.staffAuth.queries.getRecruitmentInfo, { recruitmentId });
        },
        submitShiftRequests(args: {
          sessionToken: string;
          recruitmentId: Id<"recruitments">;
          acceptedLegal?: boolean;
          submission: SubmitShiftSelectionInput;
          dateNotes?: Array<{ date: string; note: string }>;
        }) {
          return t.mutation(api.shiftSubmission.mutations.submitShiftRequests, {
            ...args,
            accessKind: "submit",
          });
        },
        getShiftViewData(args: { sessionToken: string; recruitmentId: Id<"recruitments"> }) {
          return t.query(api.shiftView.queries.getShiftViewData, { ...args, accessKind: "view" });
        },
        requestReissue(args: { email: string; recruitmentId: Id<"recruitments"> }) {
          return t.mutation(api.staffAuth.mutations.requestReissue, args);
        },
        getStaffConsentPageData(token: string) {
          return t.query(api.legal.queries.getStaffConsentPageData, { token });
        },
        acceptStaffLegalConsent(args: { token: string; acceptedLegal: true }) {
          return t.mutation(api.legal.mutations.acceptStaffLegalConsent, args);
        },
      };
    },
    line() {
      return {
        validateLinkToken(state: string) {
          return t.mutation(internal.line.mutations.validateLinkToken, { state });
        },
        finalizeLinking(args: {
          staffId: Id<"staffs">;
          tokenDocId: Id<"lineLinkTokens">;
          lineUserId: string;
          lineFollowing: boolean;
        }) {
          return t.mutation(internal.line.mutations.finalizeLinking, args);
        },
        dispatchWebhookEvents(
          events: Array<{
            type: "follow" | "unfollow";
            userId: string;
            webhookEventId: string;
            timestamp: number;
          }>,
        ) {
          return t.mutation(internal.line.mutations.dispatchWebhookEvents, { events });
        },
      };
    },
  };
}
