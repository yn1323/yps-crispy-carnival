import { Alert, Box, Flex, Grid, Icon, Text } from "@chakra-ui/react";
import { Link } from "@tanstack/react-router";
import { LuChevronLeft, LuCircleCheck, LuExternalLink } from "react-icons/lu";
import { ShiftForm } from "@/src/components/features/Shift/ShiftForm";
import { RecruitmentChangedNotice } from "@/src/components/shared/RecruitmentChangedNotice";
import { ConfirmShiftContent } from "@/src/components/shared/ShiftConfirmationContent";
import { HEADER_HEIGHT } from "@/src/components/templates/Header";
import { Button } from "@/src/components/ui/Button";
import { Dialog } from "@/src/components/ui/Dialog";
import { ShiftoriLoading } from "@/src/components/ui/ShiftoriLoading";
import { RemindUnsubmittedContent } from "../RemindUnsubmittedContent";
import { UnsavedChangesDialog } from "../UnsavedChangesDialog";
import type { ShiftBoardPageViewProps } from "./types";

export const ShiftBoardPageView = ({
  viewModel,
  intents,
  layout = "legacy",
  header,
  onChromeHiddenChange,
}: ShiftBoardPageViewProps) => {
  const { shiftForm, confirmDialog, unsubmittedDialog, unsavedChangesDialog, detailModeSwitchDialog } = viewModel;
  if (viewModel.isRecruitmentChanged) {
    return <RecruitmentChangedNotice onReload={intents.onReload ?? (() => window.location.reload())} />;
  }

  return (
    <Flex
      direction="column"
      h={
        layout === "app"
          ? "full"
          : {
              base: `calc(100dvh - ${HEADER_HEIGHT.base})`,
              md: `calc(100dvh - ${HEADER_HEIGHT.md})`,
            }
      }
      minH={0}
    >
      {layout === "legacy" && (
        <Grid
          templateColumns={{ base: "56px minmax(0, 1fr) 56px", lg: "minmax(0, 1fr) auto minmax(0, 1fr)" }}
          alignItems="center"
          bg="white"
          px={{ base: 4, lg: 6 }}
          py={2}
          flexShrink={0}
        >
          <Box justifySelf="start">
            <Link to="/dashboard" search={{ shop: shiftForm.shopId }}>
              <Flex
                align="center"
                gap={1}
                color="gray.500"
                whiteSpace="nowrap"
                _hover={{ color: "gray.700" }}
                cursor="pointer"
              >
                <Icon boxSize={4}>
                  <LuChevronLeft />
                </Icon>
                <Text fontSize="sm">戻る</Text>
              </Flex>
            </Link>
          </Box>
          <Text
            fontSize={{ base: "sm", lg: "md" }}
            fontWeight={600}
            color="gray.900"
            textAlign="center"
            whiteSpace="nowrap"
            overflow="hidden"
            textOverflow="ellipsis"
          >
            {viewModel.periodLabel}
          </Text>
          <Flex justifySelf="end" align="center" gap={3} minW={0}>
            {viewModel.isConfirmed && viewModel.confirmedAtLabel && (
              <Flex align="center" gap={1} flexShrink={0}>
                <Icon color="green.600" boxSize={3.5}>
                  <LuCircleCheck />
                </Icon>
                <Text fontSize="xs" color="green.600" display={{ base: "none", lg: "inline" }}>
                  確定済み（{viewModel.confirmedAtLabel}）
                </Text>
                <Text fontSize="2xs" color="green.600" display={{ base: "inline", lg: "none" }}>
                  確定済み
                </Text>
              </Flex>
            )}
            {viewModel.showTimeInputGuide && (
              <Button
                asChild
                size="sm"
                variant="ghost"
                colorPalette="teal"
                display={{ base: "none", lg: "inline-flex" }}
                flexShrink={0}
              >
                <a
                  href="/demo/shiftboard"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="勤務時間の入力方法（別タブで開きます）"
                >
                  勤務時間の入力方法
                  <LuExternalLink aria-hidden="true" focusable="false" />
                </a>
              </Button>
            )}
          </Flex>
        </Grid>
      )}

      {viewModel.isReadOnly && (
        <Alert.Root status="info" borderRadius={0} flexShrink={0}>
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>このシフトは閲覧のみです</Alert.Title>
            <Alert.Description whiteSpace="pre-line">{viewModel.readOnlyReason}</Alert.Description>
          </Alert.Content>
        </Alert.Root>
      )}

      <Box flex={1} minH={0}>
        <ShiftForm
          key={viewModel.isReadOnly ? "read-only" : "editable"}
          shopId={shiftForm.shopId}
          staffs={shiftForm.staffs}
          positions={shiftForm.positions}
          initialShifts={shiftForm.initialShifts}
          dates={shiftForm.dates}
          timeRange={shiftForm.timeRange}
          holidays={shiftForm.holidays}
          submissionPattern={shiftForm.submissionPattern}
          isReadOnly={viewModel.isReadOnly}
          onShiftsChange={intents.onShiftsChange}
          isConfirmed={viewModel.isConfirmed}
          onSaveDraft={intents.onSaveDraft}
          onConfirm={intents.onConfirmRequest}
          isSavingDraft={shiftForm.isSavingDraft}
          isConfirming={shiftForm.isConfirming}
          reminderStatus={shiftForm.reminderStatus}
          onOpenUnsubmittedDetails={intents.onOpenUnsubmittedDetails}
          validationIssues={shiftForm.validationIssues}
          validationWarnings={shiftForm.validationWarnings}
          newcomerOnlyPeriods={shiftForm.newcomerOnlyPeriods}
          dateNotes={shiftForm.dateNotes}
          staffing={shiftForm.staffing}
          initialDetailMode={shiftForm.initialDetailMode}
          staffSortMode={shiftForm.staffSortMode}
          // 切り替えを出さない画面（確定済み、変更できない画面）では、表示の通知を渡さない。
          onDetailModeChange={shiftForm.canSwitchDetailMode ? intents.onDetailModeChange : undefined}
          detailActions={shiftForm.detailActions}
          applyShiftsRef={shiftForm.applyShiftsRef}
          confirmationMarks={shiftForm.confirmationMarks}
          focusCellRef={shiftForm.focusCellRef}
          onChromeHiddenChange={onChromeHiddenChange}
          onDismissValidationIssues={intents.onDismissValidationIssues}
          header={layout === "app" ? header : undefined}
          exportAction={
            viewModel.exportAction
              ? { onClick: intents.onOpenExport, isDisabled: viewModel.exportAction.isDisabled }
              : undefined
          }
        />
      </Box>

      <Dialog
        title={confirmDialog.title}
        isOpen={confirmDialog.isOpen}
        onOpenChange={intents.onConfirmDialogOpenChange}
        // 送るものがないときは、「閉じる」だけにする。
        onSubmit={confirmDialog.hasSubmit ? intents.onConfirmDialogSubmit : undefined}
        submitLabel={confirmDialog.submitLabel}
        onClose={intents.onCloseConfirmDialog}
        isLoading={shiftForm.isConfirming}
        isSubmitDisabled={viewModel.isReadOnly || shiftForm.isConfirming || confirmDialog.isCheckingResendTargets}
        // 一覧が長くなっても確定の操作が画面の外へ出ないよう、本文だけをスクロールさせる。
        mobileFullScreen
        maxW={{ md: "560px" }}
        maxH={{ md: "85dvh" }}
        // 「ほか○名を見る」で開いた一覧は、開き直したときに閉じた形へ戻す。
        unmountOnExit
        // 本文の先頭から押せる行が並ぶため、開いたときは行ではなく確認全体へフォーカスを置く。
        focusContentOnOpen
      >
        {confirmDialog.noChangesMessage !== null ? (
          <Text fontSize="sm" lineHeight="tall">
            {confirmDialog.noChangesMessage}
          </Text>
        ) : confirmDialog.isCheckingResendTargets ? (
          <ShiftoriLoading variant="compact" />
        ) : (
          <ConfirmShiftContent
            description={confirmDialog.description ?? undefined}
            unsubmittedNames={confirmDialog.unsubmittedNames}
            changes={confirmDialog.changes}
            requestMismatches={confirmDialog.requestMismatches}
            staffingItems={confirmDialog.staffingItems}
            onSelect={intents.onSelectConfirmationItem}
          />
        )}
      </Dialog>

      <Dialog
        title="未提出のスタッフ"
        isOpen={unsubmittedDialog.isOpen}
        onOpenChange={intents.onUnsubmittedDialogOpenChange}
        onClose={intents.onCloseUnsubmittedDialog}
        closeLabel="閉じる"
        mobileFullScreen
        maxW={{ md: "560px" }}
        maxH={{ md: "85dvh" }}
      >
        <RemindUnsubmittedContent unsubmittedNames={unsubmittedDialog.names} deadline={unsubmittedDialog.deadline} />
      </Dialog>

      <Dialog
        title="表示を切り替えますか？"
        isOpen={detailModeSwitchDialog.isOpen}
        onOpenChange={({ open }) => {
          if (!open) intents.onCancelDetailModeSwitch();
        }}
        role="alertdialog"
        onSubmit={intents.onConfirmDetailModeSwitch}
        submitLabel="切り替える"
        submitColorPalette="red"
        onClose={intents.onCancelDetailModeSwitch}
        isLoading={detailModeSwitchDialog.isSwitching}
        preventClose={detailModeSwitchDialog.isSwitching}
      >
        <Text fontSize="sm" lineHeight="tall">
          下書き、現在の状態が消えてしまいます。
          <br />
          よろしいですか？
          <br />
          （スタッフが提出した希望は残ります）
        </Text>
      </Dialog>

      <UnsavedChangesDialog
        isOpen={unsavedChangesDialog.isOpen}
        onStay={intents.onStay}
        onLeaveWithoutSaving={intents.onLeaveWithoutSaving}
        onSaveAndLeave={intents.onSaveAndLeave}
        isSaving={unsavedChangesDialog.isSaving}
      />
    </Flex>
  );
};
