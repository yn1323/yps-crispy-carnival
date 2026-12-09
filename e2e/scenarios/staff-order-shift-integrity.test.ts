import { test } from "../fixtures/e2eTest";
import { withAnonymousStaffPage } from "../helpers/anonymousStaffPage";
import { formatDateWithWeekday, getNextWeekDates } from "../helpers/date";
import { assertNotificationDeliverySuppressed } from "../helpers/notificationProbe";
import { waitForMagicLinkToken } from "../helpers/notificationTokens";
import { runWithE2ERuntimeSignalMonitoring } from "../helpers/runtimeSignals";
import { seedManagerScenario } from "../helpers/scenarioSeeds";
import { AppShiftsPage } from "../pages/AppShiftsPage";
import { AppStaffPage } from "../pages/AppStaffPage";
import { ShiftBoardPage } from "../pages/ShiftBoardPage";
import { ShiftExportPage } from "../pages/ShiftExportPage";
import { ShiftFormCells } from "../pages/ShiftFormCells";
import { StaffViewPage } from "../pages/StaffViewPage";

type StaffOrderShiftSeed = {
  organizationId: string;
  recruitmentId: string;
  shopId: string;
  shopName: string;
};

const TANAKA = "田中太郎";
const SATO = "佐藤花子";
const SUZUKI = "鈴木一郎";
const HALL = "ホール";
const KITCHEN = "キッチン";

// bearer capabilityを開き、スタッフの勤務予定を別タブで扱うため、URLと勤務を保持し得るartifactを作らない。
test.use({ trace: "off", screenshot: "off", video: "off" });

test.describe("スタッフの並べ替えとシフト表", { tag: ["@e2e-core", "@capability", "@shift-export"] }, () => {
  // スタッフのページの並べ替え2回、シフト表の割当と確定、匿名閲覧、出力の別タブを含む。近い契約の実測へcleanup余裕を加えた失敗上限。
  test.setTimeout(120_000);

  test("[E2E-ORDER-01] スタッフを並べ替えて勤務を入れ、もう一度並べ替えて確定すると、確定シフトと出力に新しい順で本人の勤務が出る", async ({
    baseURL,
    browser,
    e2eClerkUser,
    page,
  }, testInfo) => {
    const dates = getNextWeekDates();
    const [firstDate, secondDate, thirdDate] = dates.dates.map(formatDateWithWeekday);
    const seed = seedManagerScenario<StaffOrderShiftSeed>("testing:seedStaffOrderShiftScenario", { dates });
    assertNotificationDeliverySuppressed(seed.shopId);

    const staffPage = new AppStaffPage(page);
    const appShifts = new AppShiftsPage(page);
    const shiftBoard = new ShiftBoardPage(page);
    const cells = new ShiftFormCells(page);

    await test.step("スタッフのページで鈴木、田中、佐藤の順に並べ替え、再読込しても順が残る", async () => {
      await staffPage.goto(seed.organizationId);
      await staffPage.expectStaffOrder([TANAKA, SATO, SUZUKI]);
      await staffPage.moveStaffUp(SUZUKI, 2, 1);
      await staffPage.expectStaffOrder([SUZUKI, TANAKA, SATO]);
      await page.reload();
      await staffPage.expectStaffOrder([SUZUKI, TANAKA, SATO]);
    });

    await test.step("シフト表が並べ替えた順で開き、3名に別々の日とポジションの勤務を入れて下書きを保存する", async () => {
      await appShifts.goto(seed.organizationId);
      await appShifts.openRecruitment({ ...dates, shopName: seed.shopName });
      await cells.expectDateOnlyStaffOrder([SUZUKI, TANAKA, SATO]);
      await cells.assignDateOnlyWithPosition(SUZUKI, firstDate, KITCHEN);
      await cells.assignDateOnlyWithPosition(TANAKA, secondDate, HALL);
      await cells.assignDateOnlyWithPosition(SATO, thirdDate, KITCHEN);
      await shiftBoard.saveDraft();
    });

    await test.step("スタッフのページで佐藤、鈴木、田中の順に並べ替え直す", async () => {
      await staffPage.goto(seed.organizationId);
      await staffPage.expectStaffOrder([SUZUKI, TANAKA, SATO]);
      await staffPage.moveStaffUp(SATO, 2, 1);
      await staffPage.expectStaffOrder([SATO, SUZUKI, TANAKA]);
    });

    await test.step("シフト表が新しい順で開き、勤務は入れた本人の行に残ったまま確定できる", async () => {
      await appShifts.goto(seed.organizationId);
      await appShifts.openRecruitment({ ...dates, shopName: seed.shopName });
      await cells.expectDateOnlyStaffOrder([SATO, SUZUKI, TANAKA]);
      await cells.expectDateOnlyPosition(SATO, thirdDate, KITCHEN);
      await cells.expectDateOnlyPosition(SUZUKI, firstDate, KITCHEN);
      await cells.expectDateOnlyPosition(TANAKA, secondDate, HALL);
      await shiftBoard.confirm();
      await shiftBoard.expectConfirmedStatus();
    });

    const viewCapability = await waitForMagicLinkToken({
      shopId: seed.shopId,
      staffEmail: e2eClerkUser,
      purpose: "view",
    });

    await test.step("別の匿名contextで開いた確定シフトも、新しい順で本人の勤務を出す", async () => {
      await withAnonymousStaffPage({
        browser,
        baseURL,
        testInfo,
        attachmentName: "e2e-safe-browser-signals-staff-order-view",
        action: async (anonymousPage) => {
          const viewPage = new StaffViewPage(anonymousPage);
          const viewCells = new ShiftFormCells(anonymousPage);
          await viewPage.goto(viewCapability.token);
          await viewPage.expectShiftViewVisible();
          await viewCells.expectDateOnlyStaffOrder([SATO, SUZUKI, TANAKA]);
          await viewCells.expectDateOnlyPosition(SATO, thirdDate, KITCHEN);
          await viewCells.expectDateOnlyPosition(SUZUKI, firstDate, KITCHEN);
          await viewCells.expectDateOnlyPosition(TANAKA, secondDate, HALL);
        },
      });
    });

    const [exportTab] = await test.step("出力専用ページを別タブで開く", () =>
      Promise.all([
        page.waitForEvent("popup"),
        page.getByRole("button", { name: "エクスポート（別タブで開きます）", exact: true }).click(),
      ]));
    const exportPage = new ShiftExportPage(exportTab);

    await runWithE2ERuntimeSignalMonitoring({
      page: exportTab,
      testInfo,
      baseURL,
      attachmentName: "e2e-safe-browser-signals-staff-order-export",
      action: async () => {
        await exportPage.expectReady(seed.organizationId, seed.recruitmentId);
        await test.step("出力のシフト表は、新しい順の行に本人のポジションを日付どおりに出す", async () => {
          await exportPage.selectPositions();
          await exportPage.expectScheduleRows([
            { staffName: SATO, cells: ["-", "-", KITCHEN, "-", "-", "-", "-"] },
            { staffName: SUZUKI, cells: [KITCHEN, "-", "-", "-", "-", "-", "-"] },
            { staffName: TANAKA, cells: ["-", HALL, "-", "-", "-", "-", "-"] },
          ]);
        });
        await test.step("CSVの中身は、日付ごとに本人の名前の行を出す", async () => {
          await exportPage.selectCsv();
          await exportPage.expectCsvRows([
            { date: dates.dates[0], staffName: SUZUKI },
            { date: dates.dates[1], staffName: TANAKA },
            { date: dates.dates[2], staffName: SATO },
          ]);
        });
      },
      cleanup: () => exportTab.close(),
    });
  });
});
