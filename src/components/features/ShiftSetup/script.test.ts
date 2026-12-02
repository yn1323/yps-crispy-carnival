import { describe, expect, it } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { POSITION_COLOR_PALETTE } from "@/convex/constants";
import {
  addPositionDraft,
  findPositionDraftErrors,
  formatPendingSections,
  getShiftSetupReadOnlyReason,
  hasRenamedPosition,
  POSITION_COLOR_OPTIONS,
  type PositionDraft,
  pickUnusedPositionColor,
  reorderPositionDrafts,
  toPositionDrafts,
  toPositionInputs,
  toUnsplitPositionInputs,
} from "./script";
import type { ShiftSetupPosition } from "./types";

const hall = "position-hall" as Id<"positions">;
const kitchen = "position-kitchen" as Id<"positions">;
const register = "position-register" as Id<"positions">;

const positions: ShiftSetupPosition[] = [
  { _id: hall, name: "ホール", color: "#60a5fa", isDefault: true },
  { _id: kitchen, name: "キッチン", color: "#fb923c", isDefault: false },
  { _id: register, name: "レジ", color: "#a78bfa", isDefault: false },
];

describe("名前を付けていない最初のポジション（シフト）", () => {
  const shift = "position-shift" as Id<"positions">;
  const unnamed: ShiftSetupPosition = { _id: shift, name: "シフト", color: "#60a5fa", isDefault: true };
  const kitchenPosition: ShiftSetupPosition = { _id: kitchen, name: "キッチン", color: "#fb923c", isDefault: false };

  it("編集では名前の欄を空にして出し、利用者が付けた名前はそのまま出す", () => {
    expect(toPositionDrafts([unnamed, kitchenPosition]).map((draft) => draft.name)).toEqual(["", "キッチン"]);
    expect(toPositionDrafts(positions).map((draft) => draft.name)).toEqual(["ホール", "キッチン", "レジ"]);
  });

  it("名前を入れずに1件のまま決定すると、分けていない状態のままになる", () => {
    const drafts = toPositionDrafts([unnamed]);

    expect(findPositionDraftErrors(drafts)).toBeNull();
    expect(toPositionInputs(drafts)).toEqual([{ id: shift, name: "シフト", color: "#60a5fa" }]);
  });

  it("1件のままでも、「シフト」と入力した行は誤りにする", () => {
    const typed = toPositionDrafts([unnamed]).map((draft) => ({ ...draft, name: " シフト " }));
    expect(findPositionDraftErrors(typed)).toEqual({ rows: { [shift]: "「シフト」以外の名前を入力してください" } });

    // 最初のポジションを削除して足し直した行も、同じ誤りにする。
    const added = [{ rowKey: "new-1", name: "シフト", color: "#fb923c", isDefault: false }];
    expect(findPositionDraftErrors(added)).toEqual({ rows: { "new-1": "「シフト」以外の名前を入力してください" } });
  });

  it("2件以上では、名前が空の行と「シフト」の行を誤りにする", () => {
    const blank = addPositionDraft(toPositionDrafts([unnamed]), "new-1").map((draft) =>
      draft.rowKey === "new-1" ? { ...draft, name: "キッチン" } : draft,
    );
    expect(findPositionDraftErrors(blank)?.rows[shift]).toBe("ポジション名を入力してください");

    const typed = blank.map((draft) => (draft.rowKey === shift ? { ...draft, name: "シフト" } : draft));
    expect(findPositionDraftErrors(typed)?.rows).toEqual({ [shift]: "「シフト」以外の名前を入力してください" });

    const named = blank.map((draft) => (draft.rowKey === shift ? { ...draft, name: "ホール" } : draft));
    expect(findPositionDraftErrors(named)).toBeNull();
  });

  it("名前を変えたかは保存済みの名前と比べ、仮の名前へ初めて名前を付ける場合は数えない", () => {
    const first = toPositionDrafts([unnamed]).map((draft) => ({ ...draft, name: "ホール" }));
    expect(hasRenamedPosition([unnamed], first)).toBe(false);

    const drafts = toPositionDrafts(positions);
    expect(hasRenamedPosition(positions, drafts)).toBe(false);
    expect(
      hasRenamedPosition(
        positions,
        drafts.map((draft) => (draft.rowKey === kitchen ? { ...draft, name: " 厨房 " } : draft)),
      ),
    ).toBe(true);
    // 名前を消している途中と、行を削除した場合は、名前の変更として数えない。
    expect(
      hasRenamedPosition(
        positions,
        drafts.map((draft) => (draft.rowKey === kitchen ? { ...draft, name: "" } : draft)),
      ),
    ).toBe(false);
    expect(hasRenamedPosition(positions, drafts.slice(0, 1))).toBe(false);
  });
});

describe("ポジションの編集", () => {
  const drafts = toPositionDrafts(positions);
  const names = (items: readonly PositionDraft[]) => items.map((item) => item.name);
  const toDrafts = (colors: readonly string[]): PositionDraft[] =>
    colors.map((color, index) => ({
      rowKey: `row-${index}`,
      name: `ポジション${index}`,
      color,
      isDefault: index === 0,
    }));

  it("選べる色は9色で、削除したポジションの灰色と取り違えやすい「グレー」（#94a3b8）は入らない", () => {
    expect(POSITION_COLOR_OPTIONS).toEqual([
      { value: "#60a5fa", label: "青" },
      { value: "#fb923c", label: "オレンジ" },
      { value: "#a78bfa", label: "紫" },
      { value: "#f472b6", label: "ピンク" },
      { value: "#eda40a", label: "黄" },
      { value: "#14b8a6", label: "青緑" },
      { value: "#f87171", label: "赤" },
      { value: "#78bd14", label: "黄緑" },
      { value: "#06b6d4", label: "水色" },
    ]);
  });

  it("新しく足す行には、まだ使っていない色が入る", () => {
    expect(pickUnusedPositionColor(drafts)).toBe("#f472b6");

    const added = addPositionDraft(drafts, "new-1");
    expect(added.at(-1)).toEqual({ rowKey: "new-1", name: "", color: "#f472b6", isDefault: false });
  });

  it("以前の色を使っている行は、同じ色みの今の色を使っているものとして数える", () => {
    // 以前の青（#3b82f6）とオレンジ（#c2410c）の隣へ、よく似た今の青とオレンジを足さない。
    const legacyDrafts = toPositionDrafts([
      { _id: hall, name: "ホール", color: "#3b82f6", isDefault: true },
      { _id: kitchen, name: "キッチン", color: "#c2410c", isDefault: false },
    ]);

    expect(pickUnusedPositionColor(legacyDrafts)).toBe("#a78bfa");
  });

  it.each([
    ["#3b82f6", "#60a5fa"],
    ["#c2410c", "#fb923c"],
    ["#7c3aed", "#a78bfa"],
    ["#db2777", "#f472b6"],
    ["#b45309", "#eda40a"],
    ["#0f766e", "#14b8a6"],
    ["#dc2626", "#f87171"],
    ["#4d7c0f", "#78bd14"],
    ["#0e7490", "#06b6d4"],
  ] as const)("以前の色 %s は、今の色 %s を使っているものとして数える", (legacyColor, currentColor) => {
    const index = POSITION_COLOR_PALETTE.indexOf(currentColor);
    const earlierColors = POSITION_COLOR_PALETTE.slice(0, index);

    // 対応する今の色を飛ばして、その次の色を選ぶ。最後の色では、9色をすべて使っていることになり、一覧の先頭へ戻る。
    expect(pickUnusedPositionColor(toDrafts([...earlierColors, legacyColor]))).toBe(
      POSITION_COLOR_PALETTE[(index + 1) % POSITION_COLOR_PALETTE.length],
    );
  });

  it("以前のグレー（#475569）は、今のどの色を使っているものとしても数えない", () => {
    expect(pickUnusedPositionColor(toDrafts(["#475569"]))).toBe("#60a5fa");
    // 今の色のうち8色と以前のグレーを使っていれば、残りの1色を選ぶ。
    for (const [index, unusedColor] of POSITION_COLOR_PALETTE.entries()) {
      const usedColors = POSITION_COLOR_PALETTE.filter((_, candidateIndex) => candidateIndex !== index);
      expect(pickUnusedPositionColor(toDrafts([...usedColors, "#475569"]))).toBe(unusedColor);
    }
  });

  it("8色を使っていれば残りの1色を選び、9色すべてを使っていれば、10件目は一覧の先頭の色になる", () => {
    expect(pickUnusedPositionColor(toDrafts(POSITION_COLOR_PALETTE.filter((_, index) => index !== 4)))).toBe(
      POSITION_COLOR_PALETTE[4],
    );
    expect(POSITION_COLOR_PALETTE).toHaveLength(9);
    expect(pickUnusedPositionColor(toDrafts(POSITION_COLOR_PALETTE))).toBe("#60a5fa");
  });

  it("10件に達したら追加しない", () => {
    const ten = Array.from({ length: 10 }, (_, index) => ({
      rowKey: `row-${index}`,
      name: `ポジション${index}`,
      color: POSITION_COLOR_PALETTE[index % POSITION_COLOR_PALETTE.length],
      isDefault: index === 0,
    }));
    const nine = ten.slice(0, 9);

    expect(addPositionDraft(nine, "new-1")).toHaveLength(10);
    expect(addPositionDraft(ten, "new-1")).toEqual(ten);
  });

  it("つかんだ行を、重ねた行の位置へ動かす", () => {
    expect(names(reorderPositionDrafts(drafts, hall, register))).toEqual(["キッチン", "レジ", "ホール"]);
    expect(names(reorderPositionDrafts(drafts, register, hall))).toEqual(["レジ", "ホール", "キッチン"]);
    expect(names(reorderPositionDrafts(drafts, kitchen, register))).toEqual(["ホール", "レジ", "キッチン"]);
    // 同じ行へ重ねた場合と、一覧にない行は、並びを変えない。
    expect(names(reorderPositionDrafts(drafts, hall, hall))).toEqual(["ホール", "キッチン", "レジ"]);
    expect(names(reorderPositionDrafts(drafts, "unknown", hall))).toEqual(["ホール", "キッチン", "レジ"]);
  });

  it("すべて削除して決定すると、既定のポジションを仮の名前へ戻して1件だけ残す", () => {
    expect(findPositionDraftErrors([])).toBeNull();
    expect(toUnsplitPositionInputs(positions)).toEqual([{ id: hall, name: "シフト", color: "#60a5fa" }]);
    // 既定のポジションが見つからない場合は、先頭を残す。ポジションのない店舗では何も残さない。
    expect(toUnsplitPositionInputs(positions.slice(1))).toEqual([{ id: kitchen, name: "シフト", color: "#fb923c" }]);
    expect(toUnsplitPositionInputs([])).toEqual([]);
  });

  it("保存する形では、保存済みの行だけがidを持ち、名前の前後の空白を除く", () => {
    const inputs = toPositionInputs([
      ...drafts.slice(0, 1),
      { rowKey: "new-1", name: " デリバリー ", color: "#f472b6", isDefault: false },
    ]);

    expect(inputs).toEqual([
      { id: hall, name: "ホール", color: "#60a5fa" },
      { name: "デリバリー", color: "#f472b6" },
    ]);
  });

  it("誤りを、空の名前の行と、重複した名前の行へ振り分ける", () => {
    expect(findPositionDraftErrors(drafts)).toBeNull();

    const errors = findPositionDraftErrors([
      ...drafts,
      { rowKey: "empty", name: "  ", color: "#f472b6", isDefault: false },
      { rowKey: "duplicated", name: "キッチン", color: "#eda40a", isDefault: false },
    ]);

    expect(errors).toEqual({
      rows: { empty: "ポジション名を入力してください", duplicated: "ポジション名が重複しています" },
    });
  });

  it("「休憩」の名前は、その行の誤りにする", () => {
    const errors = findPositionDraftErrors([
      ...drafts,
      { rowKey: "break", name: "休憩", color: "#f472b6", isDefault: false },
    ]);

    expect(errors).toEqual({ rows: { break: "「休憩」以外の名前を入力してください" } });
  });
});

describe("保存していない変更の表示", () => {
  it("変更のあるセクションの名前を「と」でつなぐ", () => {
    expect(formatPendingSections(["dayTemplates"])).toBe("必要人数");
    expect(formatPendingSections(["staffs"])).toBe("スタッフ");
    expect(formatPendingSections(["dayTemplates", "staffs"])).toBe("必要人数とスタッフ");
    expect(formatPendingSections(["positions"])).toBe("ポジション");
    expect(formatPendingSections(["positions", "dayTemplates", "staffs"])).toBe("ポジションと必要人数とスタッフ");
  });
});

describe("閲覧専用の案内", () => {
  it("上限超過は確定した超過として案内する", () => {
    expect(getShiftSetupReadOnlyReason("usageLimitExceeded")).toContain("プラン上限を超えているため");
  });

  it("利用状況を確認できない場合を、上限超過と断定しない", () => {
    const reason = getShiftSetupReadOnlyReason("usageLimitEvaluationUnavailable");

    expect(reason).toContain("利用状況を確認できないため");
    expect(reason).not.toContain("上限を超えて");
  });
});
