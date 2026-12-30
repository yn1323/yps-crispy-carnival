import type { TestConvex } from "convex-test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { seedStaff } from "../_test/scenarioBuilders";
import { seedOrganizationMembership, seedShop, seedUser } from "../_test/seed";
import { modules, schema } from "../_test/setup.test-helper";
import { SHIFT_ASSIGNMENT_LIMIT } from "../constants";

async function setupConfirmedShiftView(t: TestConvex<typeof schema>, accessKind: "submit" | "view" = "view") {
  return await t.run(async (ctx) => {
    const shopId = await seedShop(ctx, "確定シフト閲覧店舗");
    const staffId = await seedStaff(ctx, {
      shopId,
      name: "閲覧スタッフ",
      email: "viewer@example.com",
    });
    const excludedStaffId = await seedStaff(ctx, {
      shopId,
      name: "対象外スタッフ",
      email: "excluded@example.com",
      excludedFromShift: true,
    });
    const positionId = await ctx.db.insert("positions", {
      shopId,
      name: "ホール",
      color: "#3b82f6",
      sortOrder: 0,
      isDefault: true,
      isDeleted: false,
    });
    const recruitmentId = await ctx.db.insert("recruitments", {
      shopId,
      periodStart: "2026-07-20",
      periodEnd: "2026-07-26",
      deadline: "2026-07-17",
      shopClosedDates: ["2026-07-23"],
      status: "confirmed",
      confirmedAt: Date.now(),
      isDeleted: false,
      submissionPattern: { kind: "time", startTime: "10:00", endTime: "21:30" },
    });
    await ctx.db.insert("shiftAssignments", {
      recruitmentId,
      staffId,
      date: "2026-07-20",
      startTime: "11:00",
      endTime: "13:00",
      positionId,
    });
    await ctx.db.insert("shiftAssignments", {
      recruitmentId,
      staffId,
      date: "2026-07-20",
      startTime: "13:00",
      endTime: "19:00",
      positionId,
    });
    const sessionToken = "confirmed-shift-view-session";
    await ctx.db.insert("sessions", {
      sessionToken,
      staffId,
      shopId,
      recruitmentId,
      accessKind,
      expiresAt: Date.now() + 14 * 24 * 60 * 60 * 1000,
    });
    return { shopId, staffId, excludedStaffId, positionId, recruitmentId, sessionToken };
  });
}

describe("shiftView/queries", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-13T00:00:00.000Z"));
  });
  afterEach(() => vi.useRealTimers());

  describe("getShiftViewData", () => {
    it("確定済み募集の閲覧DTOを返し、empty option付きセルのpresenceも保持する", async () => {
      const t = convexTest(schema, modules);
      const ids = await setupConfirmedShiftView(t);

      const result = await t.query(api.shiftView.queries.getShiftViewData, {
        sessionToken: ids.sessionToken,
        accessKind: "view",
        recruitmentId: ids.recruitmentId,
      });

      expect(result).toEqual({
        shopName: "確定シフト閲覧店舗",
        periodLabel: "7/20(月)〜7/26(日)",
        periodStart: "2026-07-20",
        periodEnd: "2026-07-26",
        staffs: [{ _id: ids.staffId, name: "閲覧スタッフ" }],
        shiftStaffSortMode: "workTime",
        positions: [{ _id: ids.positionId, name: "ホール", color: "#3b82f6", isDefault: true }],
        assignments: [
          {
            staffId: ids.staffId,
            date: "2026-07-20",
            startTime: "11:00",
            endTime: "19:00",
            positionId: ids.positionId,
          },
        ],
        showsShiftDetails: false,
        shopClosedDates: ["2026-07-23"],
        submissionPattern: { kind: "time", startTime: "10:00", endTime: "21:30" },
        timeRange: {
          start: 10,
          end: 22,
          unit: 30,
          editableStartMinutes: 600,
          editableEndMinutes: 1290,
        },
      });
      expect(result?.staffs.map((staff) => staff._id)).not.toContain(ids.excludedStaffId);

      await t.run(async (ctx) => {
        const firstAssignment = await ctx.db
          .query("shiftAssignments")
          .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", ids.recruitmentId))
          .filter((q) => q.eq(q.field("startTime"), "11:00"))
          .unique();
        if (!firstAssignment) throw new Error("empty option fixture assignment was not found");
        await ctx.db.patch(firstAssignment._id, { optionId: "" });
      });
      await expect(
        t.query(api.shiftView.queries.getShiftViewData, {
          sessionToken: ids.sessionToken,
          accessKind: "view",
          recruitmentId: ids.recruitmentId,
        }),
      ).resolves.toMatchObject({
        assignments: [
          {
            staffId: ids.staffId,
            startTime: "11:00",
            endTime: "13:00",
            optionId: "",
          },
          {
            staffId: ids.staffId,
            startTime: "13:00",
            endTime: "19:00",
          },
        ],
      });
    });

    it("スタッフは登録順で返し、スタッフのページで並び順を決めた店舗ではその順で返す。店舗が選んだ並び替えも返す", async () => {
      const t = convexTest(schema, modules);
      const ids = await setupConfirmedShiftView(t);
      const laterStaffId = await t.run(async (ctx) =>
        seedStaff(ctx, { shopId: ids.shopId, name: "あとから登録したスタッフ", email: "later@example.com" }),
      );
      const getData = () =>
        t.query(api.shiftView.queries.getShiftViewData, {
          sessionToken: ids.sessionToken,
          accessKind: "view",
          recruitmentId: ids.recruitmentId,
        });

      const before = await getData();
      expect(before?.staffs.map((staff) => staff._id)).toEqual([ids.staffId, laterStaffId]);
      expect(before?.shiftStaffSortMode).toBe("workTime");

      await t.run(async (ctx) => {
        const shop = await ctx.db.get(ids.shopId);
        if (!shop) throw new Error("shop fixture was not found");
        await ctx.db.patch(ids.shopId, { shiftStaffSortMode: "fixed" });
        await ctx.db.insert("organizationStaffOrderStates", {
          organizationId: shop.organizationId,
          revision: 1,
          activatedAt: 1,
          updatedAt: 1,
        });
        const people = await ctx.db
          .query("organizationPeople")
          .withIndex("by_organizationId_and_status", (q) =>
            q.eq("organizationId", shop.organizationId).eq("status", "active"),
          )
          .collect();
        const staffs = await ctx.db
          .query("staffs")
          .withIndex("by_shopId_isDeleted", (q) => q.eq("shopId", ids.shopId).eq("isDeleted", false))
          .collect();
        // あとから登録した人を先頭にする。残りは登録順のまま続ける。
        const orderedStaffs = [
          ...staffs.filter((staff) => staff._id === laterStaffId),
          ...staffs.filter((staff) => staff._id !== laterStaffId),
        ];
        const orderedPersonIds = [
          ...orderedStaffs.map((staff) => staff.organizationPersonId),
          ...people
            .map((person) => person._id)
            .filter((personId) => !orderedStaffs.some((staff) => staff.organizationPersonId === personId)),
        ];
        for (const [displayOrder, organizationPersonId] of orderedPersonIds.entries()) {
          await ctx.db.insert("organizationStaffOrderEntries", {
            organizationId: shop.organizationId,
            organizationPersonId,
            displayOrder,
          });
        }
        for (const staff of orderedStaffs) {
          await ctx.db.insert("shopStaffOrderEntries", {
            organizationId: shop.organizationId,
            organizationPersonId: staff.organizationPersonId,
            shopId: ids.shopId,
            staffId: staff._id,
            displayOrder: orderedPersonIds.indexOf(staff.organizationPersonId),
          });
        }
      });

      const after = await getData();
      expect(after?.staffs.map((staff) => staff._id)).toEqual([laterStaffId, ids.staffId]);
      expect(after?.shiftStaffSortMode).toBe("fixed");
    });

    it("並び順を決めていない店舗では、あとから登録した管理者のスタッフも登録順のまま返し、管理者を先にしない", async () => {
      const t = convexTest(schema, modules);
      const ids = await setupConfirmedShiftView(t);
      const managerStaffId = await t.run(async (ctx) => {
        const userId = await seedUser(ctx, "shift_view_manager_staff");
        await seedOrganizationMembership(ctx, { userId, shopId: ids.shopId });
        return await seedStaff(ctx, {
          shopId: ids.shopId,
          name: "管理者のスタッフ",
          email: "manager-staff@example.com",
          userId,
        });
      });

      const result = await t.query(api.shiftView.queries.getShiftViewData, {
        sessionToken: ids.sessionToken,
        accessKind: "view",
        recruitmentId: ids.recruitmentId,
      });

      expect(result).not.toBeNull();
      expect(result?.staffs).toEqual([
        { _id: ids.staffId, name: "閲覧スタッフ" },
        { _id: managerStaffId, name: "管理者のスタッフ" },
      ]);
    });

    it("確定した勤務の休憩を返す", async () => {
      const t = convexTest(schema, modules);
      const ids = await setupConfirmedShiftView(t);
      await t.run(async (ctx) => {
        await ctx.db.insert("shiftAssignments", {
          recruitmentId: ids.recruitmentId,
          staffId: ids.staffId,
          date: "2026-07-21",
          startTime: "12:00",
          endTime: "18:00",
          positionId: ids.positionId,
          breaks: [{ startTime: "14:00", endTime: "14:30" }],
        });
      });

      const result = await t.query(api.shiftView.queries.getShiftViewData, {
        sessionToken: ids.sessionToken,
        accessKind: "view",
        recruitmentId: ids.recruitmentId,
      });

      expect(result).not.toBeNull();
      expect((result?.assignments ?? []).slice().sort((a, b) => a.date.localeCompare(b.date))).toStrictEqual([
        { staffId: ids.staffId, date: "2026-07-20", startTime: "11:00", endTime: "19:00", positionId: ids.positionId },
        {
          staffId: ids.staffId,
          date: "2026-07-21",
          startTime: "12:00",
          endTime: "18:00",
          positionId: ids.positionId,
          breaks: [{ startTime: "14:00", endTime: "14:30" }],
        },
      ]);
    });

    it("確定のあとでポジションの名前を変えて削除しても、確定した時点のポジションを返す", async () => {
      const t = convexTest(schema, modules);
      const ids = await setupConfirmedShiftView(t);
      const kitchenPositionId = await t.run(async (ctx) => {
        const kitchenPositionId = await ctx.db.insert("positions", {
          shopId: ids.shopId,
          name: "キッチン",
          color: "#c2410c",
          sortOrder: 1,
          isDefault: false,
          isDeleted: false,
        });
        await ctx.db.patch(ids.recruitmentId, {
          confirmedPositions: [
            { positionId: ids.positionId, name: "ホール", color: "#3b82f6", isDefault: true },
            { positionId: kitchenPositionId, name: "キッチン", color: "#c2410c", isDefault: false },
          ],
        });
        // 確定のあとで、ホールの名前と色を変え、キッチンを削除する。
        await ctx.db.patch(ids.positionId, { name: "フロア", color: "#7c3aed" });
        await ctx.db.patch(kitchenPositionId, { isDeleted: true });
        return kitchenPositionId;
      });

      const result = await t.query(api.shiftView.queries.getShiftViewData, {
        sessionToken: ids.sessionToken,
        accessKind: "view",
        recruitmentId: ids.recruitmentId,
      });

      expect(result).not.toBeNull();
      expect(result?.positions).toEqual([
        { _id: ids.positionId, name: "ホール", color: "#3b82f6", isDefault: true },
        { _id: kitchenPositionId, name: "キッチン", color: "#c2410c", isDefault: false },
      ]);
    });

    it("確定した時点で削除していたポジションも元の名前で返し、削除済みの印は返さない", async () => {
      const t = convexTest(schema, modules);
      const ids = await setupConfirmedShiftView(t);
      const kitchenPositionId = await t.run(async (ctx) => {
        const kitchenPositionId = await ctx.db.insert("positions", {
          shopId: ids.shopId,
          name: "キッチン",
          color: "#c2410c",
          sortOrder: 1,
          isDefault: false,
          isDeleted: true,
        });
        await ctx.db.patch(ids.recruitmentId, {
          confirmedPositions: [
            { positionId: ids.positionId, name: "ホール", color: "#3b82f6", isDefault: true },
            { positionId: kitchenPositionId, name: "キッチン", color: "#c2410c", isDefault: false, isDeleted: true },
          ],
        });
        return kitchenPositionId;
      });

      const result = await t.query(api.shiftView.queries.getShiftViewData, {
        sessionToken: ids.sessionToken,
        accessKind: "view",
        recruitmentId: ids.recruitmentId,
      });

      expect(result?.positions).toStrictEqual([
        { _id: ids.positionId, name: "ホール", color: "#3b82f6", isDefault: true },
        { _id: kitchenPositionId, name: "キッチン", color: "#c2410c", isDefault: false },
      ]);
    });

    describe("「シンプル」表示だけが使う「シフト」", () => {
      /** 確定シフトの店舗のポジションを、「シフト」（既定）と、名前を付けたポジションへ置き換える。 */
      async function replaceWithSimpleOnlyPosition(
        t: TestConvex<typeof schema>,
        ids: Awaited<ReturnType<typeof setupConfirmedShiftView>>,
        detailNames: string[],
      ) {
        return await t.run(async (ctx) => {
          await ctx.db.patch(ids.positionId, { name: "シフト", isDefault: true });
          const detailIds = [];
          for (const [index, name] of detailNames.entries()) {
            detailIds.push(
              await ctx.db.insert("positions", {
                shopId: ids.shopId,
                name,
                color: "#c2410c",
                sortOrder: index + 1,
                isDefault: false,
                isDeleted: false,
              }),
            );
          }
          await ctx.db.patch(ids.recruitmentId, { shiftDetailMode: true });
          return detailIds;
        });
      }

      it("「シフト」と「勤務」の店舗では、「シフト」を返さず、「シフト」の勤務を「勤務」の勤務として、続いた勤務を1つの時間にまとめて返す", async () => {
        const t = convexTest(schema, modules);
        const ids = await setupConfirmedShiftView(t);
        const [workPositionId] = await replaceWithSimpleOnlyPosition(t, ids, ["勤務"]);
        // 11:00-13:00と13:00-19:00の「シフト」の勤務のうち、後ろを「勤務」の勤務にする。
        await t.run(async (ctx) => {
          const assignments = await ctx.db
            .query("shiftAssignments")
            .withIndex("by_recruitmentId", (q) => q.eq("recruitmentId", ids.recruitmentId))
            .take(10);
          const later = assignments.find((assignment) => assignment.startTime === "13:00");
          if (!later) throw new Error("assignment fixture is missing");
          await ctx.db.patch(later._id, { positionId: workPositionId });
        });

        const result = await t.query(api.shiftView.queries.getShiftViewData, {
          sessionToken: ids.sessionToken,
          accessKind: "view",
          recruitmentId: ids.recruitmentId,
        });

        expect(result?.positions).toStrictEqual([
          { _id: workPositionId, name: "勤務", color: "#c2410c", isDefault: false },
        ]);
        expect(result?.assignments).toStrictEqual([
          {
            staffId: ids.staffId,
            date: "2026-07-20",
            startTime: "11:00",
            endTime: "19:00",
            positionId: workPositionId,
          },
        ]);
        // ポジションが1つで休憩もないので、ポジションを見せない。
        expect(result?.showsShiftDetails).toBe(false);
      });

      it("「くわしく」で使うポジションが2つ以上の店舗では、「シフト」を返さず、「シフト」の勤務は保存してあるポジションのまま返す", async () => {
        const t = convexTest(schema, modules);
        const ids = await setupConfirmedShiftView(t);
        const [hallPositionId, kitchenPositionId] = await replaceWithSimpleOnlyPosition(t, ids, ["ホール", "キッチン"]);

        const result = await t.query(api.shiftView.queries.getShiftViewData, {
          sessionToken: ids.sessionToken,
          accessKind: "view",
          recruitmentId: ids.recruitmentId,
        });

        expect(result?.positions).toStrictEqual([
          { _id: hallPositionId, name: "ホール", color: "#c2410c", isDefault: false },
          { _id: kitchenPositionId, name: "キッチン", color: "#c2410c", isDefault: false },
        ]);
        expect(result?.assignments).toStrictEqual([
          {
            staffId: ids.staffId,
            date: "2026-07-20",
            startTime: "11:00",
            endTime: "19:00",
            positionId: ids.positionId,
          },
        ]);
        expect(result?.showsShiftDetails).toBe(true);
      });
    });

    describe("ポジションと休憩を見せるか（showsShiftDetails）", () => {
      type ViewCase = {
        name: string;
        shiftDetailMode?: boolean;
        withSecondPosition: boolean;
        withBreak: boolean;
        expected: boolean;
      };
      const cases: ViewCase[] = [
        {
          name: "「くわしく」で作り、ポジションが2つ以上",
          shiftDetailMode: true,
          withSecondPosition: true,
          withBreak: false,
          expected: true,
        },
        {
          name: "「くわしく」で作り、ポジションは1つで休憩がある",
          shiftDetailMode: true,
          withSecondPosition: false,
          withBreak: true,
          expected: true,
        },
        {
          name: "「くわしく」で作り、ポジションは1つで休憩もない",
          shiftDetailMode: true,
          withSecondPosition: false,
          withBreak: false,
          expected: false,
        },
        {
          name: "「シンプル」で作った",
          shiftDetailMode: false,
          withSecondPosition: true,
          withBreak: true,
          expected: false,
        },
        {
          name: "表示の記録がない",
          shiftDetailMode: undefined,
          withSecondPosition: true,
          withBreak: true,
          expected: false,
        },
      ];

      it.each(cases)(
        "$name シフトでは、$expected を返す",
        async ({ shiftDetailMode, withSecondPosition, withBreak, expected }) => {
          const t = convexTest(schema, modules);
          const ids = await setupConfirmedShiftView(t);
          await t.run(async (ctx) => {
            if (shiftDetailMode !== undefined) await ctx.db.patch(ids.recruitmentId, { shiftDetailMode });
            if (withSecondPosition) {
              await ctx.db.insert("positions", {
                shopId: ids.shopId,
                name: "キッチン",
                color: "#c2410c",
                sortOrder: 1,
                isDefault: false,
                isDeleted: false,
              });
            }
            if (withBreak) {
              await ctx.db.insert("shiftAssignments", {
                recruitmentId: ids.recruitmentId,
                staffId: ids.staffId,
                date: "2026-07-21",
                startTime: "12:00",
                endTime: "18:00",
                positionId: ids.positionId,
                breaks: [{ startTime: "14:00", endTime: "14:30" }],
              });
            }
          });

          const result = await t.query(api.shiftView.queries.getShiftViewData, {
            sessionToken: ids.sessionToken,
            accessKind: "view",
            recruitmentId: ids.recruitmentId,
          });

          expect(result).not.toBeNull();
          expect(result?.showsShiftDetails).toBe(expected);
        },
      );
    });

    it("割当が上限を超える場合は部分的な確定シフトを返さない", async () => {
      const t = convexTest(schema, modules);
      const ids = await setupConfirmedShiftView(t);
      await t.run(async (ctx) => {
        for (let index = 2; index <= SHIFT_ASSIGNMENT_LIMIT; index += 1) {
          await ctx.db.insert("shiftAssignments", {
            recruitmentId: ids.recruitmentId,
            staffId: ids.staffId,
            date: "2026-07-20",
            startTime: "11:00",
            endTime: "13:00",
            positionId: ids.positionId,
          });
        }
      });

      await expect(
        t.query(api.shiftView.queries.getShiftViewData, {
          sessionToken: ids.sessionToken,
          accessKind: "view",
          recruitmentId: ids.recruitmentId,
        }),
      ).rejects.toThrow("Shift assignment scope exceeds the supported limit");
    });

    it("スタッフ所属店舗と異なる店舗を指すsessionは無効として扱う", async () => {
      const t = convexTest(schema, modules);
      const ids = await setupConfirmedShiftView(t);
      await t.run(async (ctx) => {
        const otherShopId = await seedShop(ctx, "別店舗");
        const session = await ctx.db
          .query("sessions")
          .withIndex("by_sessionToken", (q) => q.eq("sessionToken", ids.sessionToken))
          .first();
        if (!session) throw new Error("テスト用sessionが見つかりません");
        await ctx.db.patch(session._id, { shopId: otherShopId });
      });

      await expect(
        t.query(api.shiftView.queries.getShiftViewData, {
          sessionToken: ids.sessionToken,
          accessKind: "view",
          recruitmentId: ids.recruitmentId,
        }),
      ).resolves.toBeNull();
    });

    it("実体もcaller引数もsubmitのsessionでは確定シフトを閲覧できない", async () => {
      const t = convexTest(schema, modules);
      const ids = await setupConfirmedShiftView(t, "submit");

      await expect(
        t.query(api.shiftView.queries.getShiftViewData, {
          sessionToken: ids.sessionToken,
          accessKind: "submit",
          recruitmentId: ids.recruitmentId,
        }),
      ).resolves.toBeNull();
    });

    it("実体がsubmitのsessionは、callerがviewを指定しても確定シフトを閲覧できない", async () => {
      const t = convexTest(schema, modules);
      const ids = await setupConfirmedShiftView(t, "submit");

      await expect(
        t.query(api.shiftView.queries.getShiftViewData, {
          sessionToken: ids.sessionToken,
          accessKind: "view",
          recruitmentId: ids.recruitmentId,
        }),
      ).resolves.toBeNull();
    });

    it("別の募集、別店舗のスタッフ、削除済みのスタッフ、期限切れ、削除済みの募集のsessionでは、確定シフトを返さない", async () => {
      const t = convexTest(schema, modules);
      const ids = await setupConfirmedShiftView(t);
      const deletedRecruitmentId = await t.run(async (ctx) => {
        const confirmedRecruitment = {
          shopId: ids.shopId,
          deadline: "2026-07-24",
          shopClosedDates: [],
          status: "confirmed" as const,
          confirmedAt: Date.now(),
          submissionPattern: { kind: "time" as const, startTime: "10:00", endTime: "21:30" },
        };
        const otherRecruitmentId = await ctx.db.insert("recruitments", {
          ...confirmedRecruitment,
          periodStart: "2026-07-27",
          periodEnd: "2026-08-02",
          isDeleted: false,
        });
        const deletedId = await ctx.db.insert("recruitments", {
          ...confirmedRecruitment,
          periodStart: "2026-08-03",
          periodEnd: "2026-08-09",
          isDeleted: true,
        });
        const otherShopId = await seedShop(ctx, "別店舗");
        const otherShopStaffId = await seedStaff(ctx, {
          shopId: otherShopId,
          name: "別店舗のスタッフ",
          email: "other-shop-viewer@example.com",
        });
        const deletedStaffId = await seedStaff(ctx, {
          shopId: ids.shopId,
          name: "削除済みのスタッフ",
          email: "deleted-viewer@example.com",
          isDeleted: true,
        });
        const validExpiresAt = Date.now() + 14 * 24 * 60 * 60 * 1000;
        const sessions = [
          { sessionToken: "other-recruitment-session", staffId: ids.staffId, recruitmentId: otherRecruitmentId },
          { sessionToken: "other-shop-staff-session", staffId: otherShopStaffId, shopId: otherShopId },
          { sessionToken: "deleted-staff-session", staffId: deletedStaffId },
          { sessionToken: "expired-session", staffId: ids.staffId, expiresAt: Date.now() - 1 },
          { sessionToken: "deleted-recruitment-session", staffId: ids.staffId, recruitmentId: deletedId },
        ];
        for (const session of sessions) {
          await ctx.db.insert("sessions", {
            shopId: ids.shopId,
            recruitmentId: ids.recruitmentId,
            accessKind: "view",
            expiresAt: validExpiresAt,
            ...session,
          });
        }
        return deletedId;
      });
      const view = (sessionToken: string, recruitmentId = ids.recruitmentId) =>
        t.query(api.shiftView.queries.getShiftViewData, { sessionToken, accessKind: "view", recruitmentId });

      // 本人の有効なsessionでは返ることを先に確かめ、下の拒否が前提の不備によるものでないことを示す。
      await expect(view(ids.sessionToken)).resolves.not.toBeNull();
      await expect(view("other-recruitment-session")).resolves.toBeNull();
      await expect(view("other-shop-staff-session")).resolves.toBeNull();
      await expect(view("deleted-staff-session")).resolves.toBeNull();
      await expect(view("expired-session")).resolves.toBeNull();
      await expect(view("deleted-recruitment-session", deletedRecruitmentId)).resolves.toBeNull();
    });

    it("有効なsessionでも、スタッフと人物のuserが一致しなければ確定シフトを返さず、session、予約、通知を増やさない", async () => {
      const t = convexTest(schema, modules);
      const ids = await setupConfirmedShiftView(t);
      await t.run(async (ctx) => {
        const staff = await ctx.db.get(ids.staffId);
        if (!staff?.organizationPersonId) throw new Error("staff canonical person was not found");
        const [staffUserId, personUserId] = await Promise.all([
          seedUser(ctx, "view_mismatched_staff_user"),
          seedUser(ctx, "view_mismatched_person_user"),
        ]);
        await ctx.db.patch(staff._id, { userId: staffUserId });
        await ctx.db.patch(staff.organizationPersonId, { userId: personUserId, updatedAt: Date.now() });
      });
      const snapshot = async () =>
        await t.run(async (ctx) => ({
          sessionIds: (await ctx.db.query("sessions").collect()).map(({ _id }) => _id),
          scheduledIds: (await ctx.db.system.query("_scheduled_functions").collect()).map(({ _id }) => _id),
          outboxIds: (await ctx.db.query("notificationOutbox").collect()).map(({ _id }) => _id),
        }));
      const before = await snapshot();

      await expect(
        t.query(api.shiftView.queries.getShiftViewData, {
          sessionToken: ids.sessionToken,
          accessKind: "view",
          recruitmentId: ids.recruitmentId,
        }),
      ).resolves.toBeNull();

      await expect(snapshot()).resolves.toEqual(before);
    });

    it("未確定の募集はview用sessionでも返さない", async () => {
      const t = convexTest(schema, modules);
      const ids = await setupConfirmedShiftView(t);
      await t.run(async (ctx) => await ctx.db.patch(ids.recruitmentId, { status: "open", confirmedAt: undefined }));

      await expect(
        t.query(api.shiftView.queries.getShiftViewData, {
          sessionToken: ids.sessionToken,
          accessKind: "view",
          recruitmentId: ids.recruitmentId,
        }),
      ).resolves.toBeNull();
    });
  });
});
