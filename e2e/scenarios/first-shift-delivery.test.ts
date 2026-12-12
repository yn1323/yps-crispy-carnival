import { test } from "../fixtures/e2eTest";
import { withAnonymousStaffPage } from "../helpers/anonymousStaffPage";
import { formatDateWithWeekday, getNextWeekDates } from "../helpers/date";
import { waitForMagicLinkToken } from "../helpers/notificationTokens";
import { seedManagerScenario } from "../helpers/scenarioSeeds";
import { AppShiftsPage } from "../pages/AppShiftsPage";
import { ShiftBoardPage } from "../pages/ShiftBoardPage";
import { ShiftFormCells } from "../pages/ShiftFormCells";
import { StaffSubmitPage } from "../pages/StaffSubmitPage";
import { StaffViewPage } from "../pages/StaffViewPage";

type ShiftScenarioSeed = {
  shopId: string;
  satoEmail: string;
};

// bearer capabilityを開くため、URLを保持し得るartifactを作らない。
test.use({ trace: "off", screenshot: "off", video: "off" });

test.describe("代表シフト導線", { tag: ["@e2e-core", "@capability"] }, () => {
  test.setTimeout(90_000);

  test("[E2E-SHIFT-01] 全店舗のシフト画面から募集し、2名が提出した希望のうち1名の勤務を調整して確定すると、スタッフが各自の勤務を確認できる", async ({
    baseURL,
    browser,
    e2eClerkUser,
    page,
  }, testInfo) => {
    const dates = getNextWeekDates();
    const monday = dates.periodStart;
    const mondayLabel = formatDateWithWeekday(monday);
    const recruitment = { ...dates, shopName: "通知募集テスト店舗" };
    const seed = seedManagerScenario<ShiftScenarioSeed>("testing:seedTimeShiftDeliveryScenario", {
      periodStart: monday,
    });
    const appShifts = new AppShiftsPage(page);
    const shiftBoard = new ShiftBoardPage(page);
    const cells = new ShiftFormCells(page);
    const anonymous = { browser, baseURL, testInfo };

    await test.step("管理者が全店舗のシフト画面から対象店舗を選んで募集を開始する", async () => {
      await appShifts.goto();
      await appShifts.expectDefaultAllFilter();
      await appShifts.createRecruitment(recruitment);
    });

    const first = await waitForMagicLinkToken({ shopId: seed.shopId, staffEmail: e2eClerkUser, purpose: "submit" });
    await test.step("1人目が月曜の希望を9時から15時で提出する", async () => {
      await withAnonymousStaffPage({
        ...anonymous,
        attachmentName: "e2e-safe-browser-signals-first-submit",
        action: async (staffPage) => {
          const submit = new StaffSubmitPage(staffPage);
          await submit.goto(first.token);
          await submit.expectFormVisible();
          await submit.toggleDay(mondayLabel);
          await submit.changeTime(monday, "22:00", "15:00");
          await submit.expectWorkingTime(monday, "09:00", "15:00");
          await submit.submit();
          await submit.expectCompletionVisible();
        },
      });
      await appShifts.expectSubmissionCount(recruitment, 1, 3);
    });

    const second = { shopId: seed.shopId, recruitmentId: first.recruitmentId, staffEmail: seed.satoEmail };
    await test.step("2人目が前週の月曜の希望を適用し、11時から17時へ変更して提出する", async () => {
      const link = await waitForMagicLinkToken({ ...second, purpose: "submit" });
      await withAnonymousStaffPage({
        ...anonymous,
        attachmentName: "e2e-safe-browser-signals-anonymous-submit",
        action: async (staffPage) => {
          const submit = new StaffSubmitPage(staffPage);
          await submit.goto(link.token);
          await submit.expectFormVisible();
          await submit.applyPreviousTimeShift();
          await submit.expectWorkingTime(monday, "10:00", "18:00");
          await submit.changeTime(monday, "10:00", "11:00");
          await submit.changeTime(monday, "18:00", "17:00");
          await submit.expectWorkingTime(monday, "11:00", "17:00");
          await submit.submit();
          await submit.expectCompletionVisible();
          await submit.expectCompletionPersistsAcrossReloadAndHistory();
        },
      });
      await appShifts.expectSubmissionCount(recruitment, 2, 3);
    });

    const restOfWeek = dates.dates.slice(1).map(() => "—");
    const tanaka = { name: "田中太郎", days: ["09:00–15:00", ...restOfWeek], total: "6h" };
    const suzuki = { name: "鈴木一郎", days: dates.dates.map(() => "—"), total: "—" };
    const adjusted = { name: "佐藤花子", days: ["12:00–17:00", ...restOfWeek], total: "5h" };

    await test.step("店舗名付きカードから開くと2名の希望が本人の行に入り、未提出の1名に勤務はない", async () => {
      await appShifts.openRecruitment(recruitment);
      await cells.expectTimeOverview(dates.dates, [
        tanaka,
        { name: "佐藤花子", days: ["11:00–17:00", ...restOfWeek], total: "6h" },
        { ...suzuki, unsubmitted: true },
      ]);
    });

    await test.step("管理者が2人目だけ開始を12時へ変更し、一覧で確認して確定する", async () => {
      await shiftBoard.changeWorkStart(adjusted.name, mondayLabel, "11:00〜17:00", "12:00");
      await cells.expectTimeOverview(dates.dates, [tanaka, adjusted, { ...suzuki, unsubmitted: true }]);
      await shiftBoard.confirm();
      await shiftBoard.expectConfirmedStatus();
    });

    await test.step("2人目の閲覧リンクで開くと、調整した勤務とほかの2名の勤務が確定どおりに表示される", async () => {
      const link = await waitForMagicLinkToken({ ...second, purpose: "view" });
      await withAnonymousStaffPage({
        ...anonymous,
        attachmentName: "e2e-safe-browser-signals-anonymous-view",
        action: async (staffPage) => {
          const view = new StaffViewPage(staffPage);
          await view.goto(link.token);
          await view.expectShiftViewVisible();
          await new ShiftFormCells(staffPage).expectTimeOverview(dates.dates, [tanaka, adjusted, suzuki]);
        },
      });
    });
  });
});
