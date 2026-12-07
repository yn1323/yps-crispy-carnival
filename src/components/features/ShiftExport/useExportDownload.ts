import { useLayoutEffect, useRef, useState } from "react";
import { useSingleFlight } from "@/src/hooks/useSingleFlight";
import { trackProductEvent } from "@/src/lib/webMeasurement";
import { createShiftCsv, type ShiftCsvRow } from "./csv";
import { getExportFileName } from "./script";
import type { ExportSchedule } from "./types";

type Format = "pdf" | "xlsx" | "csv";
type Download = {
  url: string;
  fileName: string;
  format: Format;
  schedule: ExportSchedule;
  csvRows: readonly ShiftCsvRow[] | null;
};

/**
 * 出力ファイルを作って保存を始める。
 * csvRowsは「CSV」を選んでいる間だけ渡す。帳票の内容が変わったときと同じく、「CSV」との切り替えでも、
 * 前に保存したファイルのリンクと失敗の文を消す。帳票の内容は切り替えで変わらないためである。
 */
export function useExportDownload(schedule: ExportSchedule, csvRows: readonly ShiftCsvRow[] | null = null) {
  const [download, setDownload] = useState<Download | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [format, setFormat] = useState<Format | null>(null);
  const currentSchedule = useRef(schedule);
  currentSchedule.current = schedule;
  const currentCsvRows = useRef(csvRows);
  currentCsvRows.current = csvRows;
  const generation = useRef(0);
  const url = useRef<string | null>(null);
  const revoke = () => {
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
  };
  const { run, isRunning, release } = useSingleFlight(async (requestedFormat: Format) => {
    const request = ++generation.current;
    const isCurrent = () =>
      request === generation.current && currentSchedule.current === schedule && currentCsvRows.current === csvRows;
    setFormat(requestedFormat);
    setError(null);
    setDownload(null);
    revoke();
    try {
      const blob =
        requestedFormat === "csv"
          ? createCsvBlob(csvRows)
          : requestedFormat === "pdf"
            ? await (await import("./pdf")).createShiftPdf(schedule)
            : await (await import("./excel")).createShiftExcel(schedule);
      if (!isCurrent()) return;
      const createdUrl = URL.createObjectURL(blob);
      url.current = createdUrl;
      const fileName = getExportFileName(schedule, requestedFormat);
      setDownload({ url: createdUrl, fileName, format: requestedFormat, schedule, csvRows });
      const link = document.createElement("a");
      link.href = createdUrl;
      link.download = fileName;
      document.body.append(link);
      link.click();
      link.remove();
      trackProductEvent({ kind: "shift_export", format: requestedFormat });
    } catch {
      if (isCurrent()) {
        setError("ファイルを作成できませんでした。もう一度お試しください。");
      }
    }
  });
  useLayoutEffect(() => {
    currentSchedule.current = schedule;
    currentCsvRows.current = csvRows;
    generation.current += 1;
    setDownload(null);
    setError(null);
    setFormat(null);
    release();
    return () => {
      generation.current += 1;
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = null;
    };
  }, [schedule, csvRows, release]);
  return {
    generate: run,
    isGenerating: isRunning,
    generatingFormat: format,
    download: download?.schedule === schedule && download.csvRows === csvRows ? download : null,
    error,
  };
}

/** 「CSV」を選んでいない間に呼ばれた場合は、失敗として扱う。 */
const createCsvBlob = (rows: readonly ShiftCsvRow[] | null): Blob => {
  if (!rows) throw new Error("CSVを選んでいません。");
  return createShiftCsv(rows);
};
