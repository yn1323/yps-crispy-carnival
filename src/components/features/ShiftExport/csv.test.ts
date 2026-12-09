import { describe, expect, it } from "vitest";
import { buildShiftCsvRows, createShiftCsv, toShiftCsvText } from "./csv";
import { createDailyExportFixture, createExportFixture } from "./fixtures";
import type { ShiftExportData } from "./types";

type Assignment = ShiftExportData["assignments"][number];
const work = (
  staffId: string,
  date: string,
  startTime: string,
  endTime: string,
  extra: Partial<Assignment> = {},
): Assignment => ({ staffId, date, startTime, endTime, optionId: null, ...extra });

describe("buildShiftCsvRows", () => {
  it("時間指定は、ポジションの違う隣の勤務を1行にし、休憩を「;」でつないで書く", () => {
    const data = createDailyExportFixture();
    data.assignments = [
      work("staff-3", "2026-08-01", "11:00", "14:00", {
        positionId: "hall",
        breaks: [{ startTime: "12:00", endTime: "12:30" }],
      }),
      work("staff-3", "2026-08-01", "14:00", "20:00", {
        positionId: "kitchen",
        breaks: [{ startTime: "16:00", endTime: "16:30" }],
      }),
    ];
    expect(buildShiftCsvRows(data)).toEqual([["2026/08/01", "高橋 美咲", "11:00", "20:00", "12:00-12:30;16:00-16:30"]]);
  });

  it("時間指定の重なる勤務は1行にまとめ、離れた勤務は空きを休憩にせず2行に分ける", () => {
    const data = createExportFixture();
    data.assignments = [
      work("staff-1", "2026-08-01", "09:00", "13:00"),
      work("staff-1", "2026-08-01", "12:00", "14:00"),
      work("staff-1", "2026-08-01", "18:00", "22:00"),
    ];
    expect(buildShiftCsvRows(data)).toEqual([
      ["2026/08/01", "鈴木 太郎", "09:00", "14:00", ""],
      ["2026/08/01", "鈴木 太郎", "18:00", "22:00", ""],
    ]);
  });

  it("時間指定の休憩は、入っているひと続きの勤務の行にだけ書き、勤務の端に接する休憩は書かない", () => {
    const data = createExportFixture();
    data.assignments = [
      work("staff-1", "2026-08-01", "09:00", "13:00", { breaks: [{ startTime: "10:00", endTime: "10:15" }] }),
      work("staff-1", "2026-08-01", "18:00", "22:00", {
        breaks: [
          { startTime: "18:00", endTime: "18:30" },
          { startTime: "20:00", endTime: "20:30" },
        ],
      }),
    ];
    expect(buildShiftCsvRows(data)).toEqual([
      ["2026/08/01", "鈴木 太郎", "09:00", "13:00", "10:00-10:15"],
      ["2026/08/01", "鈴木 太郎", "18:00", "22:00", "20:00-20:30"],
    ]);
  });

  it("24時を超える時刻は、そのまま書く", () => {
    const data = createExportFixture();
    data.assignments = [
      work("staff-1", "2026-08-01", "18:00", "26:00", {
        breaks: [
          { startTime: "21:00", endTime: "21:30" },
          { startTime: "23:45", endTime: "24:00" },
        ],
      }),
    ];
    expect(buildShiftCsvRows(data)).toEqual([["2026/08/01", "鈴木 太郎", "18:00", "26:00", "21:00-21:30;23:45-24:00"]]);
  });

  it("パターン選択は、入ったパターンごとに1行にし、続いていても重なっていてもまとめず、休憩を書かない", () => {
    const data = createExportFixture();
    data.recruitment.submissionPattern = {
      kind: "shiftType",
      options: [
        { id: "late", name: "遅番", startTime: "13:00", endTime: "22:00", sortOrder: 0 },
        { id: "early", name: "早番", startTime: "09:00", endTime: "13:00", sortOrder: 1 },
        { id: "middle", name: "中番", startTime: "11:00", endTime: "17:00", sortOrder: 2 },
      ],
    };
    data.assignments = [
      work("staff-1", "2026-08-01", "13:00", "22:00", { optionId: "late" }),
      work("staff-1", "2026-08-01", "09:00", "13:00", {
        optionId: "early",
        breaks: [{ startTime: "10:00", endTime: "10:30" }],
      }),
      work("staff-1", "2026-08-01", "11:00", "17:00", { optionId: "middle" }),
      work("staff-1", "2026-08-01", "09:00", "13:00", { optionId: "early" }),
    ];
    expect(buildShiftCsvRows(data)).toEqual([
      ["2026/08/01", "鈴木 太郎", "09:00", "13:00", ""],
      ["2026/08/01", "鈴木 太郎", "11:00", "17:00", ""],
      ["2026/08/01", "鈴木 太郎", "13:00", "22:00", ""],
    ]);
  });

  it("日付選択は、1人1日を1行にし、開始、終了、休憩を空にする", () => {
    const data = createExportFixture();
    data.recruitment.submissionPattern = { kind: "dateOnly" };
    data.assignments = [
      work("staff-1", "2026-08-01", "00:00", "00:01", { positionId: "hall" }),
      work("staff-1", "2026-08-01", "00:00", "00:01", { positionId: "kitchen" }),
    ];
    expect(buildShiftCsvRows(data)).toEqual([["2026/08/01", "鈴木 太郎", "", "", ""]]);
  });

  it("日付、スタッフの並び順、開始の順に並べ、定休日と勤務のない日を書かない", () => {
    const data = createExportFixture();
    data.staffSortMode = "workTime";
    data.assignments = [
      work("staff-1", "2026-08-03", "09:00", "12:00"),
      work("staff-1", "2026-08-01", "18:00", "22:00"),
      work("staff-1", "2026-08-01", "09:00", "12:00"),
      work("staff-2", "2026-08-01", "13:00", "17:00"),
      work("staff-2", "2026-08-02", "09:00", "17:00"),
    ];
    // スタッフの並び順は「田中 花子」「鈴木 太郎」で、8/2は定休日である。勤務時間順を選んでいても、並び順のままにする。
    expect(buildShiftCsvRows(data).map(([date, name, start]) => [date, name, start])).toEqual([
      ["2026/08/01", "田中 花子", "13:00"],
      ["2026/08/01", "鈴木 太郎", "09:00"],
      ["2026/08/01", "鈴木 太郎", "18:00"],
      ["2026/08/03", "鈴木 太郎", "09:00"],
    ]);
  });

  it("削除済みのスタッフは、帳票と同じく名前のあとに「（削除済み）」を付ける", () => {
    const data = createExportFixture();
    data.staffs[0].isRemoved = true;
    expect(buildShiftCsvRows(data)[0][1]).toBe("田中 花子（削除済み）");
  });

  it.each([
    ["=1+1", "'=1+1"],
    ["+81", "'+81"],
    ["-田中", "'-田中"],
    ["@佐藤", "'@佐藤"],
    ["＝山田", "'＝山田"],
    ["＋山田", "'＋山田"],
    ["－山田", "'－山田"],
    ["＠山田", "'＠山田"],
    ["\t山田", "'\t山田"],
    ["\n山田", "'\n山田"],
    ["山田=1", "山田=1"],
    ["'山田", "'山田"],
  ])("数式として読まれる文字で始まる名前（%j）だけ、先頭に「'」を付ける", (name, expected) => {
    const data = createExportFixture();
    data.staffs[0].name = name;
    expect(buildShiftCsvRows(data)[0][1]).toBe(expected);
  });

  it("勤務が1件もない募集では、行を作らない", () => {
    expect(buildShiftCsvRows(createExportFixture({ assignments: [] }))).toEqual([]);
  });
});

describe("toShiftCsvText", () => {
  it("1行目を項目名にし、改行をCRLFにする", () => {
    expect(toShiftCsvText([["2026/08/01", "鈴木 太郎", "09:00", "17:00", "12:00-13:00"]])).toBe(
      "日付,スタッフ名,開始,終了,休憩\r\n2026/08/01,鈴木 太郎,09:00,17:00,12:00-13:00\r\n",
    );
  });

  it('カンマ、「"」、改行を含む値と、「\'」を付けた名前だけを「"」で囲み、「"」を2つ重ねる', () => {
    expect(
      toShiftCsvText([
        ["2026/08/01", "山田,太郎", "", "", ""],
        ["2026/08/01", '山田 "タロ" 太郎', "", "", ""],
        ["2026/08/01", "山田\r\n太郎", "", "", ""],
        ["2026/08/01", "'=1+1", "", "", ""],
        ["2026/08/01", "'山田", "", "", ""],
      ]),
    ).toBe(
      [
        "日付,スタッフ名,開始,終了,休憩",
        '2026/08/01,"山田,太郎",,,',
        '2026/08/01,"山田 ""タロ"" 太郎",,,',
        '2026/08/01,"山田\r\n太郎",,,',
        '2026/08/01,"\'=1+1",,,',
        "2026/08/01,'山田,,,",
        "",
      ].join("\r\n"),
    );
  });

  it("勤務が1件もないときは、項目名の1行だけにする", () => {
    expect(toShiftCsvText([])).toBe("日付,スタッフ名,開始,終了,休憩\r\n");
  });
});

describe("createShiftCsv", () => {
  it("BOM付きのUTF-8にする", async () => {
    const blob = createShiftCsv([]);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(blob.type).toBe("text/csv;charset=utf-8");
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes.slice(3))).toBe("日付,スタッフ名,開始,終了,休憩\r\n");
  });
});
