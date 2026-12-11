import type { Id } from "@/convex/_generated/dataModel";
import type { ShiftFormHeader } from "@/src/components/features/Shift/ShiftForm";
import type { ShiftBoardData } from "../types";
import { ShiftBoardPageView } from "./ShiftBoardPageView";
import {
  type ShiftBoardDateNotes,
  type ShiftBoardExportData,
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
};

export const ShiftBoardPage = ({
  data,
  recruitmentId,
  layout = "legacy",
  header,
  onExport,
  exportLeavesPage,
  dateNotes,
}: ShiftBoardPageProps) => {
  const controller = useShiftBoardPageController(data, recruitmentId, onExport, dateNotes, exportLeavesPage);

  return <ShiftBoardPageView {...controller} layout={layout} header={header} />;
};
