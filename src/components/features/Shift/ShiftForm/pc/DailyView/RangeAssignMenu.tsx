import { Box, Icon, Kbd, Menu, Portal, Stack } from "@chakra-ui/react";
import { useAtomValue, useSetAtom } from "jotai";
import { type RefObject, useEffect, useRef } from "react";
import { LuCheck, LuClock, LuCoffee, LuTrash2 } from "react-icons/lu";
import type { MinuteRange } from "@/src/domains/shift/breaks";
import type { ShiftData } from "@/src/domains/shift/types";
import {
  activePositionsAtom,
  assignShiftRangeAtom,
  breakEditorTargetAtom,
  clearShiftDraftPositionsAtom,
  deleteShiftRangeAtom,
  paintsPositionColorAtom,
  shiftConfigAtom,
  usesPositionColorsAtom,
} from "../../stores";
import { buildRangeAssignMenuViewModel, RANGE_BREAK_VALUE, toRangeAssignment } from "./script";

type RangeAssignMenuProps = {
  shift: ShiftData;
  /** 勤務のバーの上で選んだ範囲（分）。 */
  range: MinuteRange;
  /** 選んだ範囲を示す面。メニューを、この面のすぐ上に出す。 */
  anchorRef: RefObject<HTMLDivElement | null>;
  /**
   * メニューを収める範囲。表のスクロールする入れ物を渡す。
   * 上に入りきらない場合は面の下に出し、画面のヘッダーの後ろに隠れないようにする。
   */
  boundaryRef: RefObject<HTMLElement | null>;
  /** 何も変えずに閉じる。選んだあとも呼ぶ。 */
  onClose: () => void;
};

const EDIT_BREAKS_VALUE = "edit-breaks";
const DELETE_RANGE_VALUE = "delete-range";
const DELETE_ALL_VALUE = "delete-all";
const itemStyle = { cursor: "pointer", ps: 8, pe: 3, py: 2 } as const;

/**
 * 勤務のバーの上で選んだ範囲に、ポジションまたは休憩を入れるメニュー。シンプル表示とくわしく表示で、同じメニューを使う。
 * ポジションを塗り分けない表示では、ポジションの代わりに「勤務」を出す。くわしく表示のポジションが1つの店舗では、「勤務」をそのポジションの名前と色で出す。
 * 時刻を指定して休憩を足し引きする編集を開く項目と、勤務の削除もここに置く。休憩の編集を開く項目は、ドラッグで区間の一部だけを選んだときは出さない。
 * 削除は、選んだ範囲だけを削除する項目（「ホールを削除」など）と、その日の勤務をすべて削除する「全削除」に分ける。
 * 選んだ範囲がバーの端から端までなら「削除」だけを出し、ポジションの境目も休憩もないバーの一部を選んだときは削除を出さない。
 */
export const RangeAssignMenu = ({ shift, range, anchorRef, boundaryRef, onClose }: RangeAssignMenuProps) => {
  // 削除したあとも勤務が使っているポジションは、範囲へ入れる選択肢に出さない。
  const positions = useAtomValue(activePositionsAtom);
  const allPositions = useAtomValue(shiftConfigAtom).positions;
  const assignShiftRange = useSetAtom(assignShiftRangeAtom);
  const deleteShiftRange = useSetAtom(deleteShiftRangeAtom);
  const clearShiftPositions = useSetAtom(clearShiftDraftPositionsAtom);
  const setBreakEditorTarget = useSetAtom(breakEditorTargetAtom);
  const contentRef = useRef<HTMLDivElement>(null);
  const showsPositions = useAtomValue(usesPositionColorsAtom);
  const paintsPositionColor = useAtomValue(paintsPositionColorAtom);
  // バーをポジションの色で塗っていて、塗り分けてはいない表示は、ポジションが1つの店舗のくわしく表示。
  const solePosition = paintsPositionColor && !showsPositions ? (positions[0] ?? null) : null;
  const viewModel = buildRangeAssignMenuViewModel({
    shift,
    range,
    positions,
    allPositions,
    showsPositions,
    solePosition,
  });

  const assign = (value: string) => {
    assignShiftRange({
      shiftId: shift.id,
      range,
      // チェックの出ている「休憩」をもう一度選んだ場合は、その休憩を外す。
      assignment:
        value === RANGE_BREAK_VALUE && viewModel.checkedValue === RANGE_BREAK_VALUE
          ? { kind: "removeBreak" }
          : toRangeAssignment(value),
      segmentId: `segment-${Date.now()}`,
    });
    onClose();
  };

  // チェックの出ている項目をもう一度選んだ場合も受け取れるよう、項目の選択はメニュー全体で受ける。
  const handleSelect = (value: string) => {
    if (value === EDIT_BREAKS_VALUE) {
      setBreakEditorTarget({ staffId: shift.staffId, date: shift.date });
      return;
    }
    if (value === DELETE_RANGE_VALUE) {
      deleteShiftRange({ shiftId: shift.id, range, segmentId: `segment-${Date.now()}` });
      return;
    }
    if (value === DELETE_ALL_VALUE) {
      clearShiftPositions({ staffId: shift.staffId, date: shift.date });
      return;
    }
    assign(value);
  };

  // キーとスクロールの監視は開いている間に1回だけ登録し、最新の表示内容と操作を参照する。
  const latestRef = useRef({ viewModel, assign, onClose });
  latestRef.current = { viewModel, assign, onClose };

  useEffect(() => {
    // 1〜9のキーで、表示順のポジションを選ぶ。
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const choice = latestRef.current.viewModel.positions.find((position) => position.shortcut === event.key);
      if (!choice) return;
      event.preventDefault();
      latestRef.current.assign(choice.value);
    };
    // 表がスクロールすると選んだ範囲から離れるため閉じる。メニューの中のスクロールでは閉じない。
    const handleScroll = (event: Event) => {
      if (event.target instanceof Node && contentRef.current?.contains(event.target)) return;
      latestRef.current.onClose();
    };
    window.addEventListener("keydown", handleKeydown, true);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      window.removeEventListener("keydown", handleKeydown, true);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, []);

  return (
    <Menu.Root
      open
      onOpenChange={(details) => {
        if (!details.open) onClose();
      }}
      onSelect={(details) => handleSelect(details.value)}
      // 数字のキーをポジションの選択に使うため、文字での項目の検索は止める。
      typeahead={false}
      positioning={{
        placement: "top",
        gutter: 8,
        getAnchorRect: () => anchorRef.current?.getBoundingClientRect() ?? null,
        // 画面の上端ではなく表の上端を境にして、上に入りきらなければ下へ出す。
        boundary: () => boundaryRef.current ?? "clippingAncestors",
      }}
    >
      <Portal>
        <Menu.Positioner>
          <Menu.Content
            ref={contentRef}
            aria-label={`${viewModel.timeLabel}の${showsPositions || solePosition ? "ポジション" : "勤務"}と休憩`}
            w="min(240px, calc(100vw - 24px))"
          >
            <Menu.RadioItemGroup value={viewModel.checkedValue ?? ""}>
              <Menu.ItemGroupLabel textStyle="xs" color="gray.600" fontVariantNumeric="tabular-nums">
                {viewModel.timeLabel}
              </Menu.ItemGroupLabel>
              {viewModel.positions.map((position) => (
                <Menu.RadioItem key={position.value} value={position.value} {...itemStyle}>
                  <Menu.ItemIndicator color="teal.600">
                    <LuCheck aria-hidden />
                  </Menu.ItemIndicator>
                  {position.color && (
                    <Box
                      boxSize="10px"
                      borderRadius="full"
                      flexShrink={0}
                      style={{ background: position.color }}
                      aria-hidden
                    />
                  )}
                  <Menu.ItemText fontSize="sm" fontWeight="medium" truncate>
                    {position.name}
                  </Menu.ItemText>
                  {position.shortcut && (
                    <Menu.ItemCommand aria-hidden>
                      <Kbd size="sm">{position.shortcut}</Kbd>
                    </Menu.ItemCommand>
                  )}
                </Menu.RadioItem>
              ))}
              <Menu.RadioItem value={RANGE_BREAK_VALUE} disabled={viewModel.isBreakDisabled} {...itemStyle}>
                <Menu.ItemIndicator color="teal.600">
                  <LuCheck aria-hidden />
                </Menu.ItemIndicator>
                <Icon boxSize={3.5} color="gray.600" aria-hidden>
                  <LuCoffee />
                </Icon>
                <Stack gap={0.5} minW={0}>
                  <Menu.ItemText fontSize="sm" fontWeight="medium">
                    休憩
                  </Menu.ItemText>
                  {viewModel.isBreakDisabled && (
                    <Box fontSize="xs" color="fg.muted" whiteSpace="normal">
                      まるごと休憩にはできません
                    </Box>
                  )}
                </Stack>
              </Menu.RadioItem>
            </Menu.RadioItemGroup>
            {/* 区切りの下に出す項目がない場合は、区切りも出さない。 */}
            {(viewModel.breakEditorLabel || viewModel.allDeleteLabel) && <Menu.Separator />}
            {viewModel.breakEditorLabel && (
              <Menu.Item value={EDIT_BREAKS_VALUE} {...itemStyle} ps={3}>
                <Icon boxSize={3.5} color="gray.600" aria-hidden>
                  <LuClock />
                </Icon>
                <Menu.ItemText fontSize="sm">{viewModel.breakEditorLabel}</Menu.ItemText>
              </Menu.Item>
            )}
            {viewModel.rangeDeleteName && (
              <Menu.Item
                value={DELETE_RANGE_VALUE}
                color="red.600"
                {...itemStyle}
                ps={3}
                // 名前と「を削除」を分けて並べると、読み上げの名前の間に空白が入るため、続けた名前を付ける。
                aria-label={`${viewModel.rangeDeleteName}を削除`}
              >
                <Icon boxSize={3.5} aria-hidden>
                  <LuTrash2 />
                </Icon>
                {/* ポジションの名前が長い場合は、名前だけを省略し、「を削除」は残す。 */}
                <Menu.ItemText fontSize="sm" display="flex" minW={0}>
                  <Box as="span" truncate>
                    {viewModel.rangeDeleteName}
                  </Box>
                  <Box as="span" flexShrink={0}>
                    を削除
                  </Box>
                </Menu.ItemText>
              </Menu.Item>
            )}
            {viewModel.allDeleteLabel && (
              <Menu.Item value={DELETE_ALL_VALUE} color="red.600" {...itemStyle} ps={3}>
                <Icon boxSize={3.5} aria-hidden>
                  <LuTrash2 />
                </Icon>
                <Menu.ItemText fontSize="sm">{viewModel.allDeleteLabel}</Menu.ItemText>
              </Menu.Item>
            )}
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
};
