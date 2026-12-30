import { test } from "../fixtures/e2eTest";
import { formatDateWithWeekday, getNextWeekDates } from "../helpers/date";
import { seedManagerScenario } from "../helpers/scenarioSeeds";
import { AppShiftsPage } from "../pages/AppShiftsPage";
import { ShiftBoardPage } from "../pages/ShiftBoardPage";
import { ShiftFormCells } from "../pages/ShiftFormCells";
import { ShiftSetupPage } from "../pages/ShiftSetupPage";

type AutoCreateSeed = {
  organizationId: string;
  shopId: string;
};

const HALL = "ホール";
const KITCHEN = "キッチン";

// 月〜水は、希望した2名の片方しか入れないポジションがある。候補の優先順位に左右されない。
const EXPECTED_SHIFTS = [
  { name: "田中太郎", days: [HALL, HALL, null, null, null, null, null] },
  { name: "佐藤花子", days: [KITCHEN, null, KITCHEN, null, null, null, null] },
  { name: "鈴木一郎", days: [null, KITCHEN, HALL, null, null, null, null] },
  { name: "高橋美咲", days: [null, null, null, null, null, null, null] },
];

// スタッフの氏名を表示するため、画面状態を保存し得るartifactを作らない。
test.use({ trace: "off", screenshot: "off", video: "off" });

test.describe("シフトの自動作成", { tag: ["@e2e-core"] }, () => {
  test.setTimeout(90_000);

  test("[E2E-AUTOCREATE-01] 希望とスキルに合う勤務を自動作成し、下書きの再読込後も同じ人が同じポジションに入り、シンプルへの切り替えで勤務が消える", async ({
    page,
  }) => {
    const dates = getNextWeekDates();
    const labels = dates.dates.map(formatDateWithWeekday);
    const seed = seedManagerScenario<AutoCreateSeed>("testing:seedAutoCreateScenario", { dates });
    const shiftBoard = new ShiftBoardPage(page);
    const cells = new ShiftFormCells(page);

    const expectEmptyWeek = async () => {
      for (const position of [HALL, KITCHEN]) {
        await shiftBoard.expectStaffingCountDays(position, "0/1", labels.length);
      }
    };

    const expectCreatedWeek = async () => {
      for (const position of [HALL, KITCHEN]) {
        await shiftBoard.expectStaffingCountDays(position, "1/1", 3);
        await shiftBoard.expectStaffingCountDays(position, "0/1", labels.length - 3);
      }
      for (const { name, days } of EXPECTED_SHIFTS) {
        for (const [index, label] of labels.entries()) {
          const position = days[index];
          if (position) await cells.expectDateOnlyPosition(name, label, position);
          else await cells.expectDateOnlyAssignment(name, label, false);
        }
      }
    };

    await test.step("ホールとキッチンに各1名を設定し、1人目はホール専任、2人目はキッチン専任にする", async () => {
      const setupPage = new ShiftSetupPage(page);
      await setupPage.goto(seed.organizationId, seed.shopId);
      await setupPage.addPositionDraft(KITCHEN, { renameInitialPosition: HALL });
      await setupPage.createFirstDateOnlyTemplate([
        { positionName: HALL, count: 1 },
        { positionName: KITCHEN, count: 1 },
      ]);
      await setupPage.markStaffPositionUnavailable("田中太郎", KITCHEN);
      await setupPage.markStaffPositionUnavailable("佐藤花子", HALL);
      await setupPage.save();
    });

    await test.step("自動作成前はどちらのポジションも全日空いている", async () => {
      const appShifts = new AppShiftsPage(page);
      const recruitment = { ...dates, shopName: "追加通知テスト店舗" };
      await appShifts.goto(seed.organizationId);
      await appShifts.expectSubmissionCount(recruitment, 3, 4);
      await appShifts.openRecruitment(recruitment);
      await expectEmptyWeek();
    });

    await test.step("月〜水の希望者に担当できる勤務が入り、希望のない日と未提出者は空いたまま保存できる", async () => {
      await shiftBoard.autoCreateFromRequests();
      await expectCreatedWeek();
      await shiftBoard.saveDraft();
    });

    await test.step("再読込しても日付、担当者、ポジションと人数が一致する", async () => {
      await page.reload();
      await expectCreatedWeek();
    });

    await test.step("シンプルへ切り替えて下書きを消すと、くわしくへ戻して再読込しても勤務は戻らない", async () => {
      await shiftBoard.switchToSimpleModeDiscardingDrafts();
      // シンプルは希望から勤務の候補を作って見せるため、くわしくへ戻して確かめる。
      await shiftBoard.switchToDetailMode();
      await expectEmptyWeek();
      await page.reload();
      await expectEmptyWeek();
    });
  });
});
