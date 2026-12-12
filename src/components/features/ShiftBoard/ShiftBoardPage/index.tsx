import { useState } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import type { ShiftFormHeader } from "@/src/components/features/Shift/ShiftForm";
import type { ShiftBoardData, ShiftBoardStaffingData } from "../types";
import type { ConfirmationBaseline } from "./confirmationChanges";
import type { ShiftBoardExportData } from "./exportData";
import { ShiftBoardPageView } from "./ShiftBoardPageView";
import {
  resolveInitialDetailMode,
  type ShiftBoardDateNotes,
  useShiftBoardPageController,
} from "./useShiftBoardPageController";

export type ShiftBoardPageProps = {
  data: ShiftBoardData;
  recruitmentId: Id<"recruitments">;
  layout?: "legacy" | "app";
  header?: ShiftFormHeader;
  onExport?: (data: ShiftBoardExportData) => void;
  /** 出力画面を同じ画面で開き、シフト表を離れる環境か。未保存の変更があるときは出力を止める。 */
  exportLeavesPage?: boolean;
  dateNotes?: ShiftBoardDateNotes;
  /** 「くわしく」表示に使う店舗の設定。渡さない場合は、従来の画面だけを出す。 */
  staffing?: ShiftBoardStaffingData;
  /** シフト表の内側のスクロールで、上の行を隠した・表示したときに通知する。アプリのヘッダーを合わせて隠すために使う。 */
  onChromeHiddenChange?: (isHidden: boolean) => void;
  /** 前回スタッフに通知した勤務。確定済みの募集で、通知していない変更を示すために使う。読み込み中はundefined。 */
  confirmationBaseline?: ConfirmationBaseline | null;
};

/**
 * シフト表は、開いたときに決めた表示（シンプル / くわしく）のまま編集する。
 * この募集の表示がこの画面やほかの端末で切り替わり、開いている表示と違う値が募集に記録されたデータを受けたら、
 * 下書きが削除され、勤務の候補も作り直しになるため、編集中の状態を持ち越さずにページ全体を開き直す。
 * 下書きの保存で開いている表示と同じ値が記録されただけのときと、ほかの募集の切り替えで店舗の値だけが変わったときは開き直さない。
 */
export const ShiftBoardPage = (props: ShiftBoardPageProps) => {
  const [opened, setOpened] = useState(() => ({
    key: 0,
    detailMode: resolveInitialDetailMode(props.data, props.staffing),
  }));
  const recordedDetailMode = props.data.recruitment.shiftDetailMode ?? null;
  if (recordedDetailMode !== null && recordedDetailMode !== opened.detailMode) {
    setOpened({ key: opened.key + 1, detailMode: recordedDetailMode });
  }
  return <ShiftBoardPageContent key={opened.key} {...props} />;
};

const ShiftBoardPageContent = ({
  data,
  recruitmentId,
  layout = "legacy",
  header,
  onExport,
  exportLeavesPage,
  dateNotes,
  staffing,
  onChromeHiddenChange,
  confirmationBaseline,
}: ShiftBoardPageProps) => {
  const controller = useShiftBoardPageController(
    data,
    recruitmentId,
    onExport,
    dateNotes,
    staffing,
    confirmationBaseline,
    exportLeavesPage,
  );

  return (
    <ShiftBoardPageView {...controller} layout={layout} header={header} onChromeHiddenChange={onChromeHiddenChange} />
  );
};
