import { expect, test } from "../fixtures/e2eTest";
import { expectAppHydrated } from "../helpers/appReadiness";
import { formatDateWithWeekday, getNextWeekDates } from "../helpers/date";
import { runWithE2ERuntimeSignalMonitoring } from "../helpers/runtimeSignals";
import { resetCurrentManagerScenarioData, seedManagerScenario } from "../helpers/scenarioSeeds";
import { AuthPage } from "../pages/AuthPage";
import { ShiftExportPage } from "../pages/ShiftExportPage";
import { ShiftFormCells } from "../pages/ShiftFormCells";

type StaffOrderShiftSeed = { shopId: string; recruitmentId: string };

const TANAKA = "田中太郎";
const SATO = "佐藤花子";
const SUZUKI = "鈴木一郎";
// 3名の店舗で、2人目の佐藤の2日目にだけ勤務を入れる。出力の行と日付の列がずれると、○の位置が変わる。
const EXPECTED_SCHEDULE_ROWS = [
  { staffName: TANAKA, cells: ["-", "-", "-", "-", "-", "-", "-"] },
  { staffName: SATO, cells: ["-", "○", "-", "-", "-", "-", "-"] },
  { staffName: SUZUKI, cells: ["-", "-", "-", "-", "-", "-", "-"] },
];

// スタッフの勤務予定を扱うため、別タブを含めbrowser artifactへ保存しない。
test.use({ trace: "off", screenshot: "off", video: "off" });

test.describe("シフト表出力", { tag: ["@e2e-core", "@shift-export"] }, () => {
  test.describe("管理者のダウンロード", () => {
    test.afterEach(async () => {
      await resetCurrentManagerScenarioData();
    });

    test("[E2E-EXPORT-01] シフト表で入れた勤務が、別タブの出力でそのスタッフの行とその日付の列に出て、PDFとExcelとCSVをダウンロードできる", async ({
      page,
      baseURL,
    }, testInfo) => {
      // 初回認証済み画面、別タブ、reload、2形式の生成までを同じ契約で検証する。
      test.setTimeout(60_000);
      const dates = getNextWeekDates();
      const seed = seedManagerScenario<StaffOrderShiftSeed>("testing:seedStaffOrderShiftScenario", { dates });

      await test.step("管理者が、佐藤の2日目に未保存の勤務を追加する", async () => {
        await page.goto(`/shifts/${encodeURIComponent(seed.recruitmentId)}/board`, { waitUntil: "domcontentloaded" });
        await expectAppHydrated(page);
        await expect(page.getByRole("button", { name: "下書き保存", exact: true })).toBeEnabled();
        await new ShiftFormCells(page).assignDateOnlyWithPosition(
          SATO,
          formatDateWithWeekday(dates.dates[1]),
          "キッチン",
        );
      });

      await expect(page).toHaveURL(
        (url) => url.pathname === `/shifts/${seed.recruitmentId}/board` && Boolean(url.searchParams.get("org")),
      );
      const organizationId = new URL(page.url()).searchParams.get("org");
      if (!organizationId) throw new Error("Verified organization was not reflected in the board URL");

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
        attachmentName: "e2e-safe-browser-signals-shift-export",
        action: async () => {
          await exportPage.expectReady(organizationId, seed.recruitmentId);
          await exportPage.expectScheduleRows(EXPECTED_SCHEDULE_ROWS);
          await page.close();
          await test.step("PDFをダウンロードする", () => exportPage.download("pdf"));
          await test.step("出力ページを再読み込みしてExcelをダウンロードする", async () => {
            await exportTab.reload({ waitUntil: "domcontentloaded" });
            await exportPage.expectReady(organizationId, seed.recruitmentId);
            await exportPage.expectScheduleRows(EXPECTED_SCHEDULE_ROWS);
            await exportPage.download("xlsx");
          });
          await test.step("CSVを選んでCSVをダウンロードする", async () => {
            await exportPage.selectCsv();
            await exportPage.expectCsvRows([{ date: dates.dates[1], staffName: SATO }]);
            await exportPage.download("csv");
          });
        },
        cleanup: () => exportTab.close(),
      });
    });
  });

  test.describe("匿名の直URLアクセス", () => {
    test.use({ clerkTestingTokenEnabled: false, storageState: { cookies: [], origins: [] } });

    test("[E2E-EXPORT-02] 匿名で出力URLを開くと帳票を表示せずログインの戻り先へ保持する", async ({ page }) => {
      const protectedPath = "/shifts/recruitment-anonymous/export?org=organization-anonymous";

      await page.goto(protectedPath, { waitUntil: "domcontentloaded" });
      await expectAppHydrated(page);

      const authPage = new AuthPage(page);
      await authPage.expectCurrentAuthPath("/login", protectedPath);
      await authPage.expectLoginVisible();
      await new ShiftExportPage(page).expectHidden();
    });
  });
});
