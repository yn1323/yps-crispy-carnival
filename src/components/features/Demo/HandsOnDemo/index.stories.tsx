import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";
import { HandsOnDemo } from ".";

const meta = {
  title: "Features/Demo/HandsOnDemo",
  component: HandsOnDemo,
  args: {
    variant: "simple",
    // 撮るたびに日付が変わらないよう、募集の初日を固定する。
    periodStart: "2026-12-01",
  },
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof HandsOnDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 始まりの画面。まっさらな画面の中央に、募集を開始するボタンだけを置く。 */
export const Start: Story = {};

export const StartMobile: Story = {
  tags: ["vrt-mobile2"],
  globals: {
    viewport: { value: "mobile2", isRotated: false },
  },
};

/**
 * 募集を開始すると、提出依頼を送る場面に進む。どの場面も利用者の操作で進み、上の段の手順は1のままにする。
 * 送る動きを終えると見出しの場所が「提出依頼のLINEを見てみる」に替わり、押すとスタッフに届いたお知らせへ進む。
 * お知らせは3か所を照らして「次へ」で説明し、最後の「次へ」でスタッフの提出画面へ進む。
 */
export const StartsRecruitment: Story = {
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "12/1〜12/7の募集を開始" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("提出依頼を自動で送ります");

    await userEvent.click(await canvas.findByRole("button", { name: "提出依頼のLINEを見てみる" }, { timeout: 5000 }));
    for (const text of [
      "スタッフごとに専用のお知らせが届きます",
      "お知らせには提出期限が入ります",
      "リンクから提出画面へ進みます",
    ]) {
      // 吹き出しは、位置を決めてから現れる。
      await waitFor(() => expect(screen.getByText(text)).toBeVisible(), { timeout: 3000 });
      await userEvent.click(screen.getByRole("button", { name: "次へ" }));
    }

    await expect(await canvas.findByTitle("スタッフが希望を出す画面")).toBeInTheDocument();
    await expect(canvas.getByRole("button", { current: "step" })).toHaveAccessibleName("希望シフトを集める");
  },
};

/**
 * 上の段の手順を押すと、その手順の始めへ移る。
 * シフト表から「確定シフトを送る」へ移ると、「確定」を押したときと同じく、その時の下書きを送る。
 */
export const JumpsBetweenChapters: Story = {
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "シフトを作る" }));

    await expect(await screen.findByRole("region", { name: "やること" })).toBeInTheDocument();
    await expect(canvas.getByRole("button", { current: "step" })).toHaveAccessibleName("シフトを作る");
    // 届いた希望を並べ終えると、吹き出しで案内を始める。
    await expect(await screen.findByText("点線が希望シフトです", undefined, { timeout: 5000 })).toBeInTheDocument();

    await userEvent.click(canvas.getByRole("button", { name: "確定シフトを送る" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("確定したシフトを自動で送ります");
    await expect(canvas.getByRole("button", { current: "step" })).toHaveAccessibleName("確定シフトを送る");

    // 送る動きを終えると見出しの場所に出るボタンで、届いたお知らせへ進む。
    await userEvent.click(await canvas.findByRole("button", { name: "確定したシフトを見る" }, { timeout: 5000 }));
    // シフト表で何もしていないため、佐藤さんの勤務は、始まりの下書きにある3日目と5日目だけが届く。
    const shifts = (await canvas.findByText("▼あなたのシフト")).parentElement as HTMLElement;
    await expect(within(shifts).getAllByText("17:00-22:00")).toHaveLength(2);

    // 照らして説明する2つを「次へ」で進め、3つ目で「全員のシフトを確認する」を押すと、閲覧だけのシフト画面へ進む。
    for (const text of ["スタッフごとにシフトが届きます", "自分の勤務日と勤務時間が表示されます。"]) {
      // 吹き出しは、位置を決めてから現れる。
      await waitFor(() => expect(screen.getByText(text)).toBeVisible(), { timeout: 3000 });
      await userEvent.click(screen.getByRole("button", { name: "次へ" }));
    }
    await waitFor(() => expect(screen.getByText("このボタンから全員の確定シフトを確認できます。")).toBeVisible(), {
      timeout: 3000,
    });
    await userEvent.click(canvas.getByRole("button", { name: "全員のシフトを確認する" }));

    // 閲覧だけの画面の案内の「終了する」で、完成の画面へ進む。
    const guide = await screen.findByRole("region", { name: "スタッフが見る画面の案内" });
    await userEvent.click(within(guide).getByRole("button", { name: "終了する" }));
    await expect(await canvas.findByRole("heading", { name: "シフトの完成です！" })).toBeInTheDocument();
  },
};

/**
 * 確定したあとの場面からシフト表へ戻ると、案内を終えたものとして、吹き出しと暗くした面を出さない。
 * 「シフト表に戻って編集を続ける」と同じく、どこでも自由に操作できるようにするため。
 */
export const ReturnsToBoardWithoutGuide: Story = {
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "シフトを作る" }));
    // 初めて開いたシフト表では、吹き出しで案内する。
    await expect(await screen.findByText("点線が希望シフトです", undefined, { timeout: 5000 })).toBeInTheDocument();

    await userEvent.click(canvas.getByRole("button", { name: "確定シフトを送る" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("確定したシフトを自動で送ります");
    await userEvent.click(canvas.getByRole("button", { name: "シフトを作る" }));

    await expect(await screen.findByRole("region", { name: "やること" })).toBeInTheDocument();
    // 吹き出し（react-joyrideのalertdialog）を出さない。吹き出しを出すまでの待ち時間より長く確かめる。
    await expect(screen.findByRole("alertdialog", undefined, { timeout: 2000 })).rejects.toThrow();
  },
};

/**
 * 12/1の行をシナリオのスタッフの順（「固定」）に並べたもの。休み希望の鈴木さん、加藤さん、山田さんは、表の下にたたむ。
 * 「勤務時間順」なら、勤務の早い順に並び替わる。
 */
const DAY1_STAFF_ORDER = ["渡辺 優子", "高橋 翔太", "中村 真理", "伊藤 健一", "田中 次郎", "佐藤 大輔", "小林 あかり"];

/** シフト表に並んだスタッフの名前を、上から順に返す。 */
const readStaffOrder = (canvasElement: HTMLElement): string[] =>
  within(canvasElement)
    .getAllByText((content) => DAY1_STAFF_ORDER.includes(content))
    .map((element) => element.textContent ?? "");

/**
 * シフト表の行は勤務と希望の時刻によらず、シナリオのスタッフの順（「固定」）で並ぶ。
 * 案内と、届いた希望を行ごとに並べる動きを、この順で作ってあるため。
 */
export const ListsStaffInScenarioOrder: Story = {
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "シフトを作る" }));

    // 届いた希望を並べ終えて、吹き出しで案内を始めてから、並びを確かめる。
    await screen.findByText("点線が希望シフトです", undefined, { timeout: 5000 });
    await expect(readStaffOrder(canvasElement)).toEqual(DAY1_STAFF_ORDER);
  },
};

/** 金曜始まりだと佐藤さんは9行目になる。背の低いPC画面でも、希望の両端でドラッグできることを確かめる。 */
export const CanDragEntireRequest: Story = {
  args: { variant: "detail", periodStart: "2027-01-01" },
  globals: { viewport: { value: "desktop", isRotated: false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "シフトを作る" }));
    await userEvent.click(await screen.findByRole("button", { name: "次へ" }, { timeout: 5000 }));
    await userEvent.click(await screen.findByRole("button", { name: "次へ" }));
    await userEvent.click(canvas.getByRole("radio", { name: "ホール" }));
    await screen.findByText("17時〜22時をドラッグしましょう");

    const row = canvas.getByText("佐藤 大輔").closest("[data-tour]");
    await expect(row).toBeInTheDocument();
    // 吹き出しが移動し終わると、暗い面の切り抜きから対象の行を直接操作できる。
    await waitFor(() => {
      const name = canvas.getByText("佐藤 大輔").getBoundingClientRect();
      for (const time of ["17:00", "22:00"]) {
        const hour = canvas.getAllByText(time)[0].getBoundingClientRect();
        const hit = document.elementFromPoint(hour.left + hour.width / 2, name.top + name.height / 2);
        expect(row?.contains(hit), `${time}で佐藤さんの行を操作できる`).toBe(true);
      }
    });
  },
};

const mobileGlobals = { viewport: { value: "mobile2", isRotated: false } };

/** 暗くした面が、その位置の一番上にあるか。押しても後ろの操作へ届かない。 */
const expectDimmedAt = async (element: HTMLElement) => {
  await waitFor(() => {
    const rect = element.getBoundingClientRect();
    const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    expect(top?.closest("[data-hands-on-sp-guide]")).not.toBeNull();
  });
};

/**
 * スマートフォンでは、下に浮かせた案内で手順を1つずつ出し、押す場所のまわりを暗くする。
 * 暗くした所は押しても反応しない。勤務を編集する画面と「保存・確定」のメニューを開いている間も、同じ案内で進める。
 */
export const PhoneGuide: Story = {
  globals: mobileGlobals,
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "シフトを作る" }));

    const guide = await screen.findByRole("region", { name: "やること" }, { timeout: 5000 });
    await expect(guide).toHaveTextContent("点線が希望シフトです");
    await expectDimmedAt(canvas.getByRole("button", { name: "表示設定" }));

    await userEvent.click(within(guide).getByRole("button", { name: "次へ" }));
    await expect(guide).toHaveTextContent("佐藤さんのカードをタップしましょう");
    await userEvent.click(canvas.getByRole("button", { name: "佐藤 大輔の勤務を追加" }));

    const sheet = within(await screen.findByRole("dialog", { name: /^佐藤 大輔のシフト/ }));
    await expect(guide).toHaveTextContent("開始時間に17:00、終了時間に22:00を選びましょう。");
    await expectDimmedAt(sheet.getByRole("button", { name: "キャンセル" }));
    await userEvent.click(sheet.getByRole("combobox", { name: "開始時間" }));
    await userEvent.click(await sheet.findByRole("option", { name: "17:00" }));
    await userEvent.click(sheet.getByRole("combobox", { name: "終了時間" }));
    await userEvent.click(await sheet.findByRole("option", { name: "22:00" }));
    await waitFor(() => expect(guide).toHaveTextContent("「変更する」を押しましょう"));
    await userEvent.click(sheet.getByRole("button", { name: "変更する" }));

    await waitFor(() => expect(guide).toHaveTextContent("「保存・確定」を押しましょう"));
    await expect(within(guide).getByRole("status")).toHaveTextContent("佐藤さんのシフトを設定しました！");
    await userEvent.click(canvas.getByRole("button", { name: "保存・確定" }));
    await waitFor(() => expect(guide).toHaveTextContent("「シフトを確定」を押しましょう"));
    await expectDimmedAt(await screen.findByRole("menuitem", { name: /下書きを保存/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: /シフトを確定/ }));

    await expect(await canvas.findByRole("status")).toHaveTextContent("確定したシフトを自動で送ります");
    await expect(screen.queryByRole("region", { name: "やること" })).not.toBeInTheDocument();
  },
};

/** 募集を開始し、提出依頼のお知らせの説明を読み終えて、スタッフの提出画面の場面まで進める。 */
const startAndReadRequestMessage = async (canvasElement: HTMLElement) => {
  const canvas = within(canvasElement);
  await userEvent.click(await canvas.findByRole("button", { name: "12/1〜12/7の募集を開始" }));
  await userEvent.click(await canvas.findByRole("button", { name: "提出依頼のLINEを見てみる" }, { timeout: 5000 }));
  for (const text of [
    "スタッフごとに専用のお知らせが届きます",
    "お知らせには提出期限が入ります",
    "リンクから提出画面へ進みます",
  ]) {
    await waitFor(() => expect(screen.getByText(text)).toBeVisible(), { timeout: 3000 });
    await userEvent.click(screen.getByRole("button", { name: "次へ" }));
  }
  await expect(await canvas.findByTitle("スタッフが希望を出す画面")).toBeInTheDocument();
};

/** スマートフォンのシフト表で、案内に沿って佐藤さんの17時から22時の勤務を入れる。 */
const setSatoWorkOnPhone = async (canvasElement: HTMLElement, variant: "simple" | "detail") => {
  // くわしく版の編集の画面は、勤務時間の行に番号を付ける。
  const rowLabel = variant === "detail" ? "勤務時間1の" : "";
  const canvas = within(canvasElement);
  const guide = await screen.findByRole("region", { name: "やること" }, { timeout: 5000 });
  await userEvent.click(await within(guide).findByRole("button", { name: "次へ" }));
  await userEvent.click(await canvas.findByRole("button", { name: "佐藤 大輔の勤務を追加" }));
  const sheet = within(await screen.findByRole("dialog", { name: /^佐藤 大輔のシフト/ }));
  await userEvent.click(sheet.getByRole("combobox", { name: `${rowLabel}開始時間` }));
  await userEvent.click(await sheet.findByRole("option", { name: "17:00" }));
  await userEvent.click(sheet.getByRole("combobox", { name: `${rowLabel}終了時間` }));
  await userEvent.click(await sheet.findByRole("option", { name: "22:00" }));
  await waitFor(() => expect(guide).toHaveTextContent("「変更する」を押しましょう"));
  await userEvent.click(sheet.getByRole("button", { name: "変更する" }));
  await waitFor(() => expect(guide).toHaveTextContent("「保存・確定」を押しましょう"));
  return guide;
};

/** 確定したあと、届いたお知らせ、全員のシフト、完成の画面まで進め、「最初からやり直す」で始まりの画面へ戻る。 */
const finishAfterConfirmAndRestart = async (canvasElement: HTMLElement) => {
  const canvas = within(canvasElement);
  await expect(await canvas.findByRole("status")).toHaveTextContent("確定したシフトを自動で送ります");
  await userEvent.click(await canvas.findByRole("button", { name: "確定したシフトを見る" }, { timeout: 5000 }));
  // 入れた佐藤さんの17時から22時が、届いたお知らせに入っている。
  const shifts = (await canvas.findByText("▼あなたのシフト")).parentElement as HTMLElement;
  await expect(within(shifts).getAllByText("17:00-22:00").length).toBeGreaterThan(0);
  for (const text of ["スタッフごとにシフトが届きます", "自分の勤務日と勤務時間が表示されます。"]) {
    await waitFor(() => expect(screen.getByText(text)).toBeVisible(), { timeout: 3000 });
    await userEvent.click(screen.getByRole("button", { name: "次へ" }));
  }
  await waitFor(() => expect(screen.getByText("このボタンから全員の確定シフトを確認できます。")).toBeVisible(), {
    timeout: 3000,
  });
  await userEvent.click(canvas.getByRole("button", { name: "全員のシフトを確認する" }));
  const viewGuide = await screen.findByRole("region", { name: "スタッフが見る画面の案内" });
  await userEvent.click(within(viewGuide).getByRole("button", { name: "終了する" }));
  await expect(await canvas.findByRole("heading", { name: "シフトの完成です！" })).toBeInTheDocument();

  await userEvent.click(canvas.getByRole("button", { name: "最初からやり直す" }));
  await expect(await canvas.findByRole("button", { name: "12/1〜12/7の募集を開始" })).toBeInTheDocument();
  await expect(canvas.queryByRole("heading", { name: "シフトの完成です！" })).not.toBeInTheDocument();
};

/**
 * シンプル版を、スマートフォンで最初から最後まで進める。
 * 募集の開始、提出依頼のお知らせ、シフト表で佐藤さんの勤務を入れて確定、届いた確定シフト、完成の画面、やり直しの順に通る。
 * スタッフの提出画面は別のページを読み込むため、ここでは開いたところまでを確かめ、上の段の手順からシフト表へ進む。
 */
export const CompletesSimpleOnPhone: Story = {
  globals: mobileGlobals,
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await startAndReadRequestMessage(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "シフトを作る" }));

    const guide = await setSatoWorkOnPhone(canvasElement, "simple");
    await userEvent.click(canvas.getByRole("button", { name: "保存・確定" }));
    await waitFor(() => expect(guide).toHaveTextContent("「シフトを確定」を押しましょう"));
    await userEvent.click(await screen.findByRole("menuitem", { name: /シフトを確定/ }));

    await finishAfterConfirmAndRestart(canvasElement);
  },
};

/**
 * くわしく版を、スマートフォンで最初から最後まで進める。
 * シンプル版との違いは、確定の前に「シフトを自動作成」で残りの勤務を作るところである。
 */
export const CompletesDetailOnPhone: Story = {
  args: { variant: "detail" },
  globals: mobileGlobals,
  parameters: { screenshot: { skip: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await startAndReadRequestMessage(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "シフトを作る" }));

    const guide = await setSatoWorkOnPhone(canvasElement, "detail");
    await userEvent.click(canvas.getByRole("button", { name: "保存・確定" }));
    await waitFor(() => expect(guide).toHaveTextContent("「シフトを自動作成」を押しましょう"));
    await userEvent.click(await screen.findByRole("menuitem", { name: /シフトを自動作成/ }));
    await waitFor(() => expect(guide).toHaveTextContent("「作成する」を押しましょう"));
    await userEvent.click(await screen.findByRole("button", { name: "作成する" }));

    // 自動作成を終えると、確定の案内へ進む。
    await waitFor(() => expect(guide).toHaveTextContent("「保存・確定」を押しましょう"), { timeout: 5000 });
    await userEvent.click(canvas.getByRole("button", { name: "保存・確定" }));
    await waitFor(() => expect(guide).toHaveTextContent("「シフトを確定」を押しましょう"));
    await userEvent.click(await screen.findByRole("menuitem", { name: /シフトを確定/ }));

    await finishAfterConfirmAndRestart(canvasElement);
  },
};
