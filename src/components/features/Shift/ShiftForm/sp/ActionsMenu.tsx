import { Flex, Menu, Portal, Stack, Text, VisuallyHidden } from "@chakra-ui/react";
import { useId, useRef } from "react";
import { LuChevronDown, LuFileDown, LuSave, LuSend, LuSparkles } from "react-icons/lu";
import { Button } from "@/src/components/ui/Button";
import { ChangedStaffCountPill, changedStaffCountDescription, type ShiftFormExportAction } from "../components";

type Props = {
  isConfirmed: boolean;
  isSavingDraft: boolean;
  isConfirming: boolean;
  onSaveDraft?: () => void;
  onConfirm?: () => void;
  exportAction?: ShiftFormExportAction;
  /** 渡した場合だけ、メニューの先頭に自動作成を出す。 */
  onAutoCreate?: () => void;
  /** 確定済みの募集で、前回の通知からシフトが変わった人数。1人以上のときだけ、メニューの「変更を通知」の横に出す。 */
  changedStaffCount?: number;
};

export function ActionsMenu({
  isConfirmed,
  isSavingDraft,
  isConfirming,
  onSaveDraft,
  onConfirm,
  exportAction,
  onAutoCreate,
  changedStaffCount = 0,
}: Props) {
  const descriptionId = useId();
  // スマートフォンでは上の行に場所がないため、人数はメニューの中だけに出す。
  const showsChangedStaffCount = isConfirmed && changedStaffCount > 0;
  const isBusy = isSavingDraft || isConfirming;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const returnExportFocus = useRef(false);
  // エクスポートはボタンの名前に入れず、開いたメニューの項目にだけ置く。幅の狭い画面で上の行が折れないようにするためである。
  const label = `保存・${isConfirmed ? "変更を通知" : "確定"}`;
  const confirmLabel = isConfirmed ? "変更を通知" : "シフトを確定";

  return (
    <Menu.Root
      onExitComplete={() => {
        if (returnExportFocus.current) {
          returnExportFocus.current = false;
          triggerRef.current?.focus();
        }
      }}
      positioning={{ placement: "bottom-end", gutter: 8 }}
      lazyMount
      unmountOnExit
    >
      <Menu.Trigger ref={triggerRef} asChild>
        <Button
          type="button"
          size="xs"
          variant="outline"
          colorPalette="teal"
          position="relative"
          // Keep the compact appearance while extending the touch target to 44px.
          _after={{ content: '""', position: "absolute", insetX: 0, insetY: "-7px" }}
          px={3}
          gap={1}
          flexShrink={0}
          whiteSpace="nowrap"
          aria-label={label}
          data-tour="sp-actions-menu"
          aria-busy={isBusy}
          disabled={isBusy}
          loading={isBusy}
        >
          {label}
          <LuChevronDown aria-hidden />
        </Button>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content w="min(320px, calc(100vw - 24px))" maxH="calc(100dvh - 96px)" overflowY="auto">
            {onAutoCreate && (
              <>
                <Menu.Item
                  value="auto-create"
                  aria-label="シフトを自動作成"
                  aria-describedby={`${descriptionId}-auto-create`}
                  disabled={isBusy}
                  onClick={isBusy ? undefined : onAutoCreate}
                  gap={3}
                  px={3}
                  py={3}
                  cursor="pointer"
                >
                  <LuSparkles aria-hidden />
                  <Stack gap={1} minW={0}>
                    <Menu.ItemText fontWeight="semibold">シフトを自動作成</Menu.ItemText>
                    <Text id={`${descriptionId}-auto-create`} fontSize="xs" color="fg.muted" whiteSpace="normal">
                      希望シフトと必要人数をもとに、募集期間全体の下書きを作ります
                    </Text>
                  </Stack>
                </Menu.Item>
                <Menu.Separator />
              </>
            )}
            <Menu.Item
              value="save-draft"
              aria-label="下書きを保存"
              aria-describedby={`${descriptionId}-save`}
              disabled={isBusy || !onSaveDraft}
              onClick={isBusy ? undefined : onSaveDraft}
              gap={3}
              px={3}
              py={3}
              cursor="pointer"
            >
              <LuSave aria-hidden />
              <Stack gap={1} minW={0}>
                <Menu.ItemText fontWeight="semibold">下書きを保存</Menu.ItemText>
                <Text id={`${descriptionId}-save`} fontSize="xs" color="fg.muted" whiteSpace="normal">
                  スタッフには通知しません
                </Text>
              </Stack>
            </Menu.Item>
            <Menu.Item
              value="confirm"
              aria-label={confirmLabel}
              aria-describedby={
                showsChangedStaffCount
                  ? `${descriptionId}-confirm ${descriptionId}-changed`
                  : `${descriptionId}-confirm`
              }
              data-tour="confirm-button"
              disabled={isBusy || !onConfirm}
              onClick={isBusy ? undefined : onConfirm}
              gap={3}
              px={3}
              py={3}
              cursor="pointer"
            >
              <LuSend aria-hidden />
              <Stack gap={1} minW={0}>
                <Flex align="center" gap={2}>
                  <Menu.ItemText fontWeight="semibold">{confirmLabel}</Menu.ItemText>
                  {showsChangedStaffCount && <ChangedStaffCountPill count={changedStaffCount} />}
                </Flex>
                {showsChangedStaffCount && (
                  <VisuallyHidden id={`${descriptionId}-changed`}>
                    {changedStaffCountDescription(changedStaffCount)}
                  </VisuallyHidden>
                )}
                <Text id={`${descriptionId}-confirm`} fontSize="xs" color="fg.muted" whiteSpace="normal">
                  編集内容を保存し、対象スタッフへ通知します
                </Text>
              </Stack>
            </Menu.Item>
            {exportAction && (
              <>
                <Menu.Separator />
                <Menu.Item
                  value="export"
                  aria-label="エクスポート"
                  aria-describedby={`${descriptionId}-export`}
                  disabled={isBusy || exportAction.isDisabled}
                  onClick={
                    isBusy || exportAction.isDisabled
                      ? undefined
                      : () => {
                          returnExportFocus.current = true;
                          exportAction.onClick();
                        }
                  }
                  gap={3}
                  px={3}
                  py={3}
                  cursor="pointer"
                >
                  <LuFileDown aria-hidden />
                  <Stack gap={1} minW={0}>
                    <Menu.ItemText fontWeight="semibold">エクスポート</Menu.ItemText>
                    <Text id={`${descriptionId}-export`} fontSize="xs" color="fg.muted" whiteSpace="normal">
                      {exportAction.opensInNewTab
                        ? "表示中のシフトの出力画面を別タブで開きます"
                        : "表示中のシフトの出力画面を開きます"}
                    </Text>
                  </Stack>
                </Menu.Item>
              </>
            )}
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
}
