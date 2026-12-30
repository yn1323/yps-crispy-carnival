import { Box, Flex } from "@chakra-ui/react";
import { useQuery } from "convex/react";
import { useEffect } from "react";
import { LuRefreshCw, LuTriangleAlert } from "react-icons/lu";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ShiftBoardPage } from "@/src/components/features/ShiftBoard";
import { useOpenShiftExport } from "@/src/components/features/ShiftExport";
import { Animation } from "@/src/components/templates/Animation";
import { AUTHENTICATED_APP_CONTENT_HEIGHT } from "@/src/components/templates/AuthenticatedAppShell";
import { AUTHENTICATED_APP_HEADER_HEIGHT } from "@/src/components/templates/Header";
import { Button } from "@/src/components/ui/Button";
import { Empty } from "@/src/components/ui/Empty";
import { ErrorBoundary } from "@/src/components/ui/ErrorBoundary";
import { ShiftoriLoading } from "@/src/components/ui/ShiftoriLoading";
import { formatDateRangeShort } from "@/src/domains/shift/date";
import { useShiftBoardDayKey } from "@/src/hooks/useShiftBoardDayKey";
import { useAppHeaderVisibility } from "@/src/providers/AppHeaderVisibilityProvider";
import { ManagerShopScopeProvider } from "@/src/providers/ManagerShopScopeProvider";
import { useRetainedShiftBoardData } from "./useRetainedShiftBoardData";

type Props = {
  organizationId: string;
  recruitmentId: string;
};

/** アプリのヘッダーを隠している間の高さ。ヘッダーの分だけ、シフト表を上へ広げる。 */
const HEADER_HIDDEN_CONTENT_HEIGHT = {
  base: `calc(${AUTHENTICATED_APP_CONTENT_HEIGHT.base} + ${AUTHENTICATED_APP_HEADER_HEIGHT.base})`,
  md: `calc(${AUTHENTICATED_APP_CONTENT_HEIGHT.md} + ${AUTHENTICATED_APP_HEADER_HEIGHT.md})`,
  lg: `calc(${AUTHENTICATED_APP_CONTENT_HEIGHT.lg} + ${AUTHENTICATED_APP_HEADER_HEIGHT.md})`,
} as const;
const HEADER_HIDE_TRANSITION = "margin-top 0.3s cubic-bezier(0.4, 0, 0.2, 1), height 0.3s cubic-bezier(0.4, 0, 0.2, 1)";

export function AppShiftBoardRoutePage({ organizationId, recruitmentId }: Props) {
  // シフト表は画面の内側でスクロールするため、ページのスクロールではヘッダーが隠れない。
  // シフト表が上の行を隠すのに合わせて、アプリのヘッダーも隠し、空いた分だけシフト表を広げる。
  const { isHiddenByContent, setHiddenByContent } = useAppHeaderVisibility();
  // ほかの画面へ移るときは、ヘッダーを表示した状態へ戻す。
  useEffect(() => () => setHiddenByContent(false), [setHiddenByContent]);

  return (
    <Flex
      direction="column"
      h={isHiddenByContent ? HEADER_HIDDEN_CONTENT_HEIGHT : AUTHENTICATED_APP_CONTENT_HEIGHT}
      mt={isHiddenByContent ? `-${AUTHENTICATED_APP_HEADER_HEIGHT.base}` : 0}
      minH={0}
      transition={HEADER_HIDE_TRANSITION}
      _motionReduce={{ transition: "none" }}
      data-header-hidden={isHiddenByContent ? "" : undefined}
    >
      <Box flex={1} minH={0}>
        <ErrorBoundary
          fallback={
            <ShiftBoardUnavailable
              title="シフト表を読み込めませんでした"
              description="通信状態を確認して、もう一度お試しください。"
              retry
            />
          }
        >
          <AppShiftBoardQuery
            organizationId={organizationId}
            recruitmentId={recruitmentId}
            onChromeHiddenChange={setHiddenByContent}
          />
        </ErrorBoundary>
      </Box>
    </Flex>
  );
}

function AppShiftBoardQuery({
  organizationId,
  recruitmentId,
  onChromeHiddenChange,
}: Required<Props> & { onChromeHiddenChange: (isHidden: boolean) => void }) {
  const organizationDocumentId = organizationId as Id<"organizations">;
  const recruitmentDocumentId = recruitmentId as Id<"recruitments">;
  const refreshDayKey = useShiftBoardDayKey();
  const shopScope = useQuery(api.shiftBoard.queries.getShiftBoardShopScopeForOrganization, {
    organizationId: organizationDocumentId,
    recruitmentId: recruitmentDocumentId,
  });
  const shiftExport = useOpenShiftExport({
    organizationId,
    recruitmentId,
    shopId: shopScope?.shopId,
    shopName: shopScope?.shopName,
  });
  const queriedData = useQuery(
    api.shiftBoard.queries.getShiftBoardData,
    shopScope
      ? {
          shopId: shopScope.shopId,
          expectedOrganizationId: organizationDocumentId,
          recruitmentId: recruitmentDocumentId,
          refreshDayKey,
        }
      : "skip",
  );
  const queriedDateNotes = useQuery(
    api.shiftBoard.queries.getShiftBoardDateNotes,
    shopScope
      ? {
          shopId: shopScope.shopId,
          expectedOrganizationId: organizationDocumentId,
          recruitmentId: recruitmentDocumentId,
        }
      : "skip",
  );
  const queriedStaffing = useQuery(
    api.shiftBoard.queries.getShiftBoardStaffing,
    shopScope
      ? {
          shopId: shopScope.shopId,
          expectedOrganizationId: organizationDocumentId,
          recruitmentId: recruitmentDocumentId,
        }
      : "skip",
  );
  const data = useRetainedShiftBoardData(
    `${organizationId}:${shopScope?.shopId ?? "none"}:${recruitmentId}`,
    queriedData,
  );
  // 確定後に、前回スタッフに通知した勤務と比べて、通知していない変更を示す。確定前の募集では読まない。
  const queriedConfirmationBaseline = useQuery(
    api.shiftBoard.queries.getShiftConfirmationBaseline,
    shopScope && data?.recruitment.status === "confirmed"
      ? {
          shopId: shopScope.shopId,
          expectedOrganizationId: organizationDocumentId,
          recruitmentId: recruitmentDocumentId,
        }
      : "skip",
  );
  if (shopScope === undefined) {
    return <ShiftoriLoading variant="section" message="Loading..." minH="full" />;
  }
  if (shopScope === null) {
    return (
      <ShiftBoardUnavailable
        title="シフト表が見つかりません"
        description="募集が削除されたか、この組織から閲覧できない可能性があります。"
      />
    );
  }
  // 休憩の決まりと表示の初期状態は、編集を始める前に確定させる。編集中に勤務の初期値が変わらないようにするためである。
  if (data === undefined || queriedStaffing === undefined) {
    return <ShiftoriLoading variant="section" message="Loading..." minH="full" />;
  }
  if (data === null) {
    return (
      <ShiftBoardUnavailable
        title="シフト表が見つかりません"
        description="募集が削除されたか、この組織から閲覧できない可能性があります。"
      />
    );
  }

  const periodTitle = formatDateRangeShort(data.recruitment.periodStart, data.recruitment.periodEnd);

  return (
    <Animation>
      <ManagerShopScopeProvider shopId={shopScope.shopId} expectedOrganizationId={organizationDocumentId}>
        <ShiftBoardPage
          key={recruitmentId}
          data={data}
          onExport={shiftExport.open}
          exportLeavesPage={shiftExport.leavesPage}
          dateNotes={queriedDateNotes === undefined ? "loading" : (queriedDateNotes ?? [])}
          staffing={queriedStaffing ?? undefined}
          recruitmentId={recruitmentDocumentId}
          confirmationBaseline={queriedConfirmationBaseline}
          layout="app"
          onChromeHiddenChange={onChromeHiddenChange}
          header={{
            shopName: shopScope.shopName,
            periodTitle,
            backLabel: "前の画面へ戻る",
            backAriaLabel: "前の画面へ戻る",
          }}
        />
      </ManagerShopScopeProvider>
    </Animation>
  );
}

function ShiftBoardUnavailable({
  title,
  description,
  retry = false,
}: {
  title: string;
  description: string;
  retry?: boolean;
}) {
  return (
    <Empty
      icon={retry ? LuRefreshCw : LuTriangleAlert}
      title={title}
      description={description}
      tone="warning"
      minH="full"
      action={
        retry ? (
          <Button colorPalette="teal" size="md" borderRadius="lg" px={6} onClick={() => window.location.reload()}>
            再読み込みする
          </Button>
        ) : undefined
      }
    />
  );
}
