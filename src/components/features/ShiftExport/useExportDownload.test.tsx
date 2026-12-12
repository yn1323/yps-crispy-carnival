// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildShiftCsvRows } from "./csv";
import { createExportFixture } from "./fixtures";
import { buildExportSchedule } from "./script";
import { useExportDownload } from "./useExportDownload";

const exporters = vi.hoisted(() => ({ pdf: vi.fn(), excel: vi.fn() }));
const measurement = vi.hoisted(() => ({ trackProductEvent: vi.fn() }));
vi.mock("./pdf", () => ({ createShiftPdf: exporters.pdf }));
vi.mock("./excel", () => ({ createShiftExcel: exporters.excel }));
vi.mock("@/src/lib/webMeasurement", () => measurement);

beforeEach(() => {
  vi.clearAllMocks();
  exporters.pdf.mockResolvedValue(new Blob(["pdf"]));
  exporters.excel.mockResolvedValue(new Blob(["xlsx"]));
  URL.createObjectURL = vi.fn().mockReturnValue("blob:export-file");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("useExportDownload", () => {
  it("生成を直列化し、保存リンクを残し、再生成と終了時にURLを破棄する", async () => {
    const schedule = buildExportSchedule(createExportFixture());
    const { result, unmount } = renderHook(() => useExportDownload(schedule));
    await act(async () => {
      await Promise.all([result.current.generate("pdf"), result.current.generate("xlsx")]);
    });
    expect(exporters.pdf).toHaveBeenCalledExactlyOnceWith(schedule);
    expect(exporters.excel).not.toHaveBeenCalled();
    expect(result.current.download).toMatchObject({ url: "blob:export-file", format: "pdf" });
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    expect(measurement.trackProductEvent).toHaveBeenCalledExactlyOnceWith({ kind: "shift_export", format: "pdf" });
    await act(async () => {
      await result.current.generate("xlsx");
    });
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(result.current.download?.fileName).toMatch(/\.xlsx$/);
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  });
  it.each(["unmount", "change", "splitPeriod"] as const)(
    "生成中の %s 後に完了してもファイルを公開しない",
    async (action) => {
      let resolve!: (blob: Blob) => void;
      exporters.pdf.mockImplementation(
        () =>
          new Promise<Blob>((done) => {
            resolve = done;
          }),
      );
      const { result, rerender, unmount } = renderHook(({ schedule }) => useExportDownload(schedule), {
        initialProps: { schedule: buildExportSchedule(createExportFixture()) },
      });
      let running!: ReturnType<typeof result.current.generate>;
      await act(async () => {
        running = result.current.generate("pdf");
        await vi.dynamicImportSettled();
      });
      if (action === "unmount") unmount();
      else if (action === "splitPeriod") rerender({ schedule: buildExportSchedule(createExportFixture(), true) });
      else rerender({ schedule: buildExportSchedule(createExportFixture({ shopName: "変更後" })) });
      await act(async () => {
        resolve(new Blob(["old data"]));
        await running;
      });
      expect(URL.createObjectURL).not.toHaveBeenCalled();
      expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
      expect(measurement.trackProductEvent).not.toHaveBeenCalled();
      if (action !== "unmount") expect(result.current.download).toBeNull();
      if (action === "splitPeriod") {
        exporters.pdf.mockResolvedValue(new Blob(["split data"]));
        await act(async () => {
          await result.current.generate("pdf");
        });
        expect(exporters.pdf).toHaveBeenLastCalledWith(expect.objectContaining({ splitPeriod: true }));
        expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
      }
    },
  );
  it("失敗後に再試行でき、例外の内部情報を表示しない", async () => {
    exporters.pdf.mockRejectedValueOnce(new Error("private staff details"));
    const schedule = buildExportSchedule(createExportFixture());
    const { result } = renderHook(() => useExportDownload(schedule));
    await act(async () => {
      await result.current.generate("pdf");
    });
    expect(result.current.error).toBe("ファイルを作成できませんでした。もう一度お試しください。");
    expect(result.current.isGenerating).toBe(false);
    expect(measurement.trackProductEvent).not.toHaveBeenCalled();
    await act(async () => {
      await result.current.generate("pdf");
    });
    expect(result.current.error).toBeNull();
    expect(result.current.download?.format).toBe("pdf");
  });
  it("CSVを選んでいる間は、受け取った行からCSVを作って保存し、計測にcsvを送る", async () => {
    const data = createExportFixture();
    const schedule = buildExportSchedule(data, false, false, "daily");
    const rows = buildShiftCsvRows(data);
    const { result } = renderHook(() => useExportDownload(schedule, rows));
    await act(async () => {
      await result.current.generate("csv");
    });
    expect(exporters.pdf).not.toHaveBeenCalled();
    expect(exporters.excel).not.toHaveBeenCalled();
    const [[blob]] = vi.mocked(URL.createObjectURL).mock.calls as [[Blob]];
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes.slice(3))).toBe(
      "日付,スタッフ名,開始,終了,休憩\r\n2026/08/01,田中 花子,09:00,17:00,\r\n",
    );
    // CSVは、前に選んでいた形の名前をファイル名に付けない。
    expect(result.current.download).toMatchObject({
      format: "csv",
      fileName: "シフトリ駅前店_シフト表_2026-08-01_2026-08-31.csv",
    });
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    expect(measurement.trackProductEvent).toHaveBeenCalledExactlyOnceWith({ kind: "shift_export", format: "csv" });
  });
  it("CSVを選んでいないときにCSVを求められたら、保存せずに失敗の文を出す", async () => {
    const schedule = buildExportSchedule(createExportFixture());
    const { result } = renderHook(() => useExportDownload(schedule));
    await act(async () => {
      await result.current.generate("csv");
    });
    expect(result.current.error).toBe("ファイルを作成できませんでした。もう一度お試しください。");
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    expect(measurement.trackProductEvent).not.toHaveBeenCalled();
  });
  it.each([
    ["CSVに切り替えた", null, "rows"],
    ["CSVからほかの形に戻した", "rows", null],
  ] as const)("%sとき、前の保存のリンクを消す", async (_, before, after) => {
    const data = createExportFixture();
    const schedule = buildExportSchedule(data);
    const rows = buildShiftCsvRows(data);
    const { result, rerender } = renderHook(({ csvRows }) => useExportDownload(schedule, csvRows), {
      initialProps: { csvRows: before === "rows" ? rows : null },
    });
    await act(async () => {
      await result.current.generate(before === "rows" ? "csv" : "pdf");
    });
    expect(result.current.download).not.toBeNull();
    rerender({ csvRows: after === "rows" ? rows : null });
    expect(result.current.download).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  });
  it("CSVに切り替えたとき、前の失敗の文を消す", async () => {
    exporters.pdf.mockRejectedValueOnce(new Error("failed"));
    const data = createExportFixture();
    const schedule = buildExportSchedule(data);
    const { result, rerender } = renderHook(({ csvRows }) => useExportDownload(schedule, csvRows), {
      initialProps: { csvRows: null as ReturnType<typeof buildShiftCsvRows> | null },
    });
    await act(async () => {
      await result.current.generate("pdf");
    });
    expect(result.current.error).not.toBeNull();
    rerender({ csvRows: buildShiftCsvRows(data) });
    expect(result.current.error).toBeNull();
  });
});
