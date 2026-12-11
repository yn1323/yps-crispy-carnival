import { Link, useRouter } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import type { ReactNode } from "react";
import { LuArrowLeft, LuRefreshCw, LuTriangleAlert } from "react-icons/lu";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  opensShiftExportInSameWindow,
  ShiftExportPage,
  useReceivedShiftExport,
} from "@/src/components/features/ShiftExport";
import { Button } from "@/src/components/ui/Button";
import { Empty } from "@/src/components/ui/Empty";
import { ErrorBoundary } from "@/src/components/ui/ErrorBoundary";
import { ShiftoriLoading } from "@/src/components/ui/ShiftoriLoading";

type Props = { organizationId: string; recruitmentId: string };

export function ShiftExportRoutePage(props: Props) {
  const router = useRouter();
  // 同じ画面で出力を開く環境には別タブがなく、ブラウザの戻る操作もない端末があるため、どの状態にもシフト表へ戻る操作を置く。
  const backToBoard = opensShiftExportInSameWindow() ? (
    <Button asChild variant="ghost" size="sm">
      <Link
        to="/shifts/$recruitmentId/board"
        params={{ recruitmentId: props.recruitmentId }}
        search={{ org: props.organizationId }}
        onClick={(event) => {
          // シフト表から開いた場合は履歴を戻す。履歴を積むと、シフト表で戻る操作をしたときに出力画面へ戻ってしまう。
          if (!router.history.canGoBack()) return;
          event.preventDefault();
          router.history.back();
        }}
      >
        <LuArrowLeft aria-hidden="true" focusable="false" />
        シフト表へ戻る
      </Link>
    </Button>
  ) : undefined;
  return (
    <ErrorBoundary
      key={`${props.organizationId}:${props.recruitmentId}`}
      fallback={<ExportUnavailable retry backAction={backToBoard} />}
    >
      <ShiftExportQuery {...props} backToBoard={backToBoard} />
    </ErrorBoundary>
  );
}

function ShiftExportQuery({ organizationId, recruitmentId, backToBoard }: Props & { backToBoard?: ReactNode }) {
  const organizationDocumentId = organizationId as Id<"organizations">;
  const recruitmentDocumentId = recruitmentId as Id<"recruitments">;
  const scope = useQuery(api.shiftBoard.queries.getShiftBoardShopScopeForOrganization, {
    organizationId: organizationDocumentId,
    recruitmentId: recruitmentDocumentId,
  });
  const received = useReceivedShiftExport(
    { organizationId, recruitmentId, shopId: scope?.shopId },
    scope === undefined ? undefined : scope !== null,
  );
  if (scope === null) return <ExportUnavailable backAction={backToBoard} />;
  if (scope === undefined || !received || (!received.snapshot && !received.error))
    return <ShiftoriLoading variant="section" message="Loading..." minH="100dvh" />;
  if (received.error || !received.snapshot)
    return (
      <Empty
        icon={LuTriangleAlert}
        title="シフトの読み込みに失敗しました。"
        description={received.error ?? "シフト表から出力画面を開き直してください。"}
        minH="100dvh"
        action={backToBoard}
      />
    );
  return (
    <>
      {!received.storageAvailable && (
        <p>このブラウザでは一時保存できません。再読み込みせずにダウンロードしてください。</p>
      )}
      <ShiftExportPage data={received.snapshot.data} backAction={backToBoard} />
    </>
  );
}

function ExportUnavailable({ retry = false, backAction }: { retry?: boolean; backAction?: ReactNode }) {
  return (
    <Empty
      icon={retry ? LuRefreshCw : LuTriangleAlert}
      title={retry ? "シフトの読み込みに失敗しました。" : "シフトが見つかりません"}
      description={
        retry
          ? "通信状態を確認して、もう一度お試しください。"
          : "募集が削除されたか、この組織から閲覧できない可能性があります。"
      }
      minH="100dvh"
      action={
        <>
          {retry && <Button onClick={() => window.location.reload()}>再読み込みする</Button>}
          {backAction}
        </>
      }
    />
  );
}
