import type { AssignmentWarningCode } from "@/src/domains/shift/assignmentWarnings";

type AssignmentWarningTextCode = AssignmentWarningCode | "OTHER";

export const ASSIGNMENT_WARNING_TEXTS = {
  OFF_REQUEST: "休み希望の日にシフトを設定",
  OUTSIDE_REQUESTED_TIME: "希望時間外にシフトを設定",
  NOT_SUBMITTED: "未提出のスタッフにシフトを設定",
  POSITION_UNAVAILABLE: "担当外のポジションにシフトを設定",
  OTHER: "その他の確認事項",
} as const satisfies Record<AssignmentWarningTextCode, string>;

export const getAssignmentWarningSettingText = (code: string): string => {
  if (code in ASSIGNMENT_WARNING_TEXTS) {
    return ASSIGNMENT_WARNING_TEXTS[code as AssignmentWarningTextCode];
  }
  return ASSIGNMENT_WARNING_TEXTS.OTHER;
};
