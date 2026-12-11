import { type ReactNode, useMemo, useState } from "react";
import { buildExportSchedule } from "./script";
import type { ShiftExportData } from "./types";
import { useExportDownload } from "./useExportDownload";
import { ShiftExportView } from "./View";

export function ShiftExportPage({ data, backAction }: { data: ShiftExportData; backAction?: ReactNode }) {
  const [splitPeriod, setSplitPeriod] = useState(false);
  // 店に貼り出す印刷物へメモが混ざらないよう、連絡事項は管理者が選んだときだけ出力する。
  const [includeNotes, setIncludeNotes] = useState(false);
  const schedule = useMemo(
    () => buildExportSchedule(data, splitPeriod, includeNotes),
    [data, splitPeriod, includeNotes],
  );
  const download = useExportDownload(schedule);
  return (
    <ShiftExportView
      schedule={schedule}
      download={download}
      onSplitPeriodChange={setSplitPeriod}
      includeNotes={includeNotes}
      onIncludeNotesChange={setIncludeNotes}
      backAction={backAction}
    />
  );
}

export { opensShiftExportInSameWindow } from "./transfer";
export type { ShiftExportData } from "./types";
export { useOpenShiftExport, useReceivedShiftExport } from "./useShiftExportTransfer";
