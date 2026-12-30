import { expect, type Page } from "@playwright/test";
import { expectAppHydrated } from "../helpers/appReadiness";

const APP_STAFF_DATA_TIMEOUT = 20_000;

export class AppStaffPage {
  constructor(private page: Page) {}

  async goto(organizationId: string, shopFilter?: string) {
    const search = new URLSearchParams({ org: organizationId });
    if (shopFilter) search.set("shopFilter", shopFilter);
    await this.page.goto(`/staff?${search.toString()}`, { waitUntil: "domcontentloaded" });
    await expectAppHydrated(this.page);
    await expect(this.page).toHaveURL(
      (url) =>
        url.pathname === "/staff" &&
        url.searchParams.get("org") === organizationId &&
        (shopFilter ? url.searchParams.get("shopFilter") === shopFilter : !url.searchParams.has("shopFilter")),
      { timeout: APP_STAFF_DATA_TIMEOUT },
    );
    await expect(this.page.getByRole("heading", { name: "スタッフ", exact: true })).toBeVisible({
      timeout: APP_STAFF_DATA_TIMEOUT,
    });
  }

  async expectReady({
    organizationId,
    personName,
    shopName,
  }: {
    organizationId: string;
    personName: string;
    shopName: string;
  }) {
    await expect(this.page).toHaveURL(
      (url) => url.pathname === "/staff" && url.searchParams.get("org") === organizationId,
      { timeout: APP_STAFF_DATA_TIMEOUT },
    );
    await expect(this.page.getByRole("heading", { name: "スタッフ", exact: true })).toBeVisible({
      timeout: APP_STAFF_DATA_TIMEOUT,
    });
    const personRow = this.personRow(personName);
    await expect(personRow).toBeVisible({ timeout: APP_STAFF_DATA_TIMEOUT });
    await expect(personRow).toHaveAccessibleDescription(new RegExp(`所属店舗は${escapeRegExp(shopName)}です`));
  }

  /** 一覧の並びが、上から`personNames`の順であることを確認する。 */
  async expectStaffOrder(personNames: string[]) {
    await expect(this.page.getByRole("list", { name: "スタッフ一覧" }).getByRole("listitem")).toHaveText(
      personNames.map((name) => new RegExp(escapeRegExp(name))),
      { timeout: APP_STAFF_DATA_TIMEOUT },
    );
  }

  /**
   * 行の持ち手をキーボードで操作し、スタッフを上へ`steps`行ぶん動かす。
   * 移動のたびに読み上げの文で位置を確かめ、保存が済んで持ち手をまた使えるようになるまで待つ。
   */
  async moveStaffUp(personName: string, steps: number, positionAfterMove: number) {
    const handle = this.page.getByRole("button", {
      name: new RegExp(`^${escapeRegExp(personName)}をドラッグして並べ替え`),
    });
    await expect(handle).toBeEnabled({ timeout: APP_STAFF_DATA_TIMEOUT });
    await handle.focus();
    await this.page.keyboard.press("Space");
    // 持ち手は、移動を始めると押された状態になる。
    await expect(handle).toHaveAttribute("aria-pressed", "true");
    for (let step = 1; step <= steps; step += 1) {
      await this.page.keyboard.press("ArrowUp");
      await expect(
        this.page.getByText(`${personName}を${positionAfterMove + steps - step}番目へ移動します。`, { exact: true }),
      ).toBeAttached();
    }
    await this.page.keyboard.press("Space");
    await expect(
      this.page.getByRole("button", {
        name: `${personName}をドラッグして並べ替え。現在${positionAfterMove}番目。`,
        exact: true,
      }),
    ).toBeEnabled({ timeout: APP_STAFF_DATA_TIMEOUT });
  }

  personRow(personName: string) {
    return this.page.getByRole("button", { name: `${personName}のスタッフ詳細を開く`, exact: true });
  }

  async expectPersonVisible(personName: string) {
    await expect(this.personRow(personName)).toBeVisible({ timeout: APP_STAFF_DATA_TIMEOUT });
  }

  async expectPersonAbsent(personName: string) {
    await expect(this.personRow(personName)).toHaveCount(0, { timeout: APP_STAFF_DATA_TIMEOUT });
  }
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
