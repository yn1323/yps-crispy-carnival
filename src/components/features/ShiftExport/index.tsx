import { type ReactNode, useMemo, useState } from "react";
import { buildShiftCsvRows } from "./csv";
import { buildExportSchedule } from "./script";
import type { ExportView, ShiftExportData } from "./types";
import { useExportDownload } from "./useExportDownload";
import { ShiftExportView } from "./View";

export function ShiftExportPage({ data, backAction }: { data: ShiftExportData; backAction?: ReactNode }) {
  const [view, setView] = useState<ExportView>("overview");
  const [splitPeriod, setSplitPeriod] = useState(false);
  // 店に貼り出す印刷物へメモが混ざらないよう、連絡事項は管理者が選んだときだけ出力する。
  const [includeNotes, setIncludeNotes] = useState(false);
  const schedule = useMemo(
    () => buildExportSchedule(data, splitPeriod, includeNotes, view),
    [data, splitPeriod, includeNotes, view],
  );
  // 「CSV」は帳票の形（view）に入れない。選んでも帳票の形とチェックの状態を残し、ほかの形へ戻すと元のまま出す。
  const [isCsvSelected, setIsCsvSelected] = useState(false);
  const csvRows = useMemo(() => (isCsvSelected ? buildShiftCsvRows(data) : null), [data, isCsvSelected]);
  const download = useExportDownload(schedule, csvRows);
  return (
    <ShiftExportView
      schedule={schedule}
      download={download}
      csvRows={csvRows}
      onCsvSelect={() => setIsCsvSelected(true)}
      onViewChange={(nextView) => {
        setIsCsvSelected(false);
        setView(nextView);
      }}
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
