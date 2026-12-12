import { expect, type Page } from "@playwright/test";
import { formatDateWithWeekday } from "../helpers/date";

const SHIFT_FORM_DATA_TIMEOUT = 20_000;

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 管理者のシフト表と、スタッフの確定シフト閲覧が共有するShiftFormのセル操作。 */
export class ShiftFormCells {
  constructor(private page: Page) {}

  /** 同じ週の見出しと各人の行を照合し、別の日の勤務や余分な勤務も検知する。 */
  async expectTimeOverview(
    dates: string[],
    rows: Array<{ name: string; unsubmitted?: boolean; days: string[]; total: string }>,
  ) {
    await this.page.getByRole("tab", { name: "一覧", exact: true }).click();
    const table = this.page.getByRole("table").filter({
      has: this.page.getByRole("columnheader", { name: "スタッフ", exact: true }),
    });
    const headers = dates.map((date) => formatDateWithWeekday(date).replace(/[()]/g, ""));
    await expect(table.getByRole("columnheader")).toHaveText(["スタッフ", ...headers, "計"]);
    await expect(table.getByRole("row")).toHaveCount(rows.length + 1);
    for (const { name, unsubmitted, days, total } of rows) {
      const row = table.getByRole("row").filter({ has: this.page.getByText(name, { exact: true }) });
      await expect(row.getByRole("cell")).toHaveText([unsubmitted ? `${name}未提出` : name, ...days, total]);
    }
  }

  async expectDateOnlyAssignment(staffName: string, dateLabel: string, assigned: boolean) {
    await expect(this.dateOnlyCell(staffName, dateLabel, assigned)).toBeVisible({
      timeout: SHIFT_FORM_DATA_TIMEOUT,
    });
  }

  async expectDateOnlyStaffAbsent(staffName: string, dateLabel: string) {
    // 希望のない人は、たたんだまとまりの中にいてDOMにない。開いてから、どこにもいないことを確かめる。
    const foldedGroup = this.page.getByRole("button", { name: /^(希望なし|この日の希望がない人) \d+人/ });
    if ((await foldedGroup.count()) > 0) {
      await foldedGroup.click();
      await expect(foldedGroup).toHaveAttribute("aria-expanded", "true");
    }
    await expect(this.dateOnlyCell(staffName, dateLabel, true)).toHaveCount(0);
    await expect(this.dateOnlyCell(staffName, dateLabel, false)).toHaveCount(0);
  }

  async toggleDateOnlyAssignment(staffName: string, dateLabel: string, currentlyAssigned: boolean) {
    await this.dateOnlyCell(staffName, dateLabel, currentlyAssigned).click();
    await this.expectDateOnlyAssignment(staffName, dateLabel, !currentlyAssigned);
  }

  /**
   * 日付選択の週表で、勤務のない日へ勤務を入れ、開いたメニューでポジションを選ぶ。
   * 空きのセルを押すと、最後に選んだポジション（選んでいなければ先頭のポジション）で入る。
   */
  async assignDateOnlyWithPosition(staffName: string, dateLabel: string, positionName: string) {
    await this.dateOnlyCell(staffName, dateLabel, false).click();
    const assigned = this.page.getByRole("button", {
      name: new RegExp(`^${staffName} ${escapeRegExp(dateLabel)} 勤務あり`),
    });
    await expect(assigned).toBeVisible({ timeout: SHIFT_FORM_DATA_TIMEOUT });
    await assigned.click();
    await this.page.getByRole("menuitemradio", { name: positionName }).click();
    await this.expectDateOnlyPosition(staffName, dateLabel, positionName);
  }

  async expectDateOnlyPosition(staffName: string, dateLabel: string, positionName: string) {
    await expect(
      this.page.getByRole("button", { name: `${staffName} ${dateLabel} 勤務あり、${positionName}`, exact: true }),
    ).toBeVisible({ timeout: SHIFT_FORM_DATA_TIMEOUT });
  }

  /** ポジションを添えた勤務のセルが、確認事項の理由（「担当外のポジション」など）を読み上げに持つことを確認する。 */
  async expectDateOnlyPositionNotice(staffName: string, dateLabel: string, positionName: string, notice: string) {
    await expect(
      this.page.getByRole("button", { name: `${staffName} ${dateLabel} 勤務あり、${positionName}`, exact: true }),
    ).toHaveAccessibleDescription(new RegExp(escapeRegExp(notice)), { timeout: SHIFT_FORM_DATA_TIMEOUT });
  }

  /** 日付選択の週表で、スタッフの行が上から`staffNames`の順に並ぶことを確認する。 */
  async expectDateOnlyStaffOrder(staffNames: string[]) {
    const staffRows = this.page
      .getByRole("row")
      .filter({ hasText: new RegExp(staffNames.map(escapeRegExp).join("|")) });
    await expect(staffRows).toHaveText(
      staffNames.map((name) => new RegExp(escapeRegExp(name))),
      { timeout: SHIFT_FORM_DATA_TIMEOUT },
    );
  }

  async selectDailyDate(isoDate: string) {
    const chip = this.page.getByRole("tablist", { name: "日付選択" }).locator(`[data-date-chip="${isoDate}"]`);
    await expect(chip).toBeVisible({ timeout: SHIFT_FORM_DATA_TIMEOUT });
    await chip.click();
    await expect(chip).toHaveAttribute("aria-selected", "true");
  }

  async expectShiftTypeAssignment(staffName: string, optionName: string, assigned: boolean) {
    await expect(this.shiftTypeCell(staffName, optionName, assigned)).toBeVisible({
      timeout: SHIFT_FORM_DATA_TIMEOUT,
    });
  }

  async toggleShiftTypeAssignment(staffName: string, optionName: string, currentlyAssigned: boolean) {
    await this.shiftTypeCell(staffName, optionName, currentlyAssigned).click();
    await this.expectShiftTypeAssignment(staffName, optionName, !currentlyAssigned);
  }

  private dateOnlyCell(staffName: string, dateLabel: string, assigned: boolean) {
    return this.page.getByRole("button", {
      name: `${staffName} ${dateLabel} ${assigned ? "勤務あり" : "勤務なし"}`,
      exact: true,
    });
  }

  private shiftTypeCell(staffName: string, optionName: string, assigned: boolean) {
    return this.page.getByRole("button", {
      name: `${staffName} ${optionName} ${assigned ? "勤務あり" : "勤務なし"}`,
      exact: true,
    });
  }
}
