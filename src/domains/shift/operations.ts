import { BREAK_POSITION, DEFAULT_POSITION, UNASSIGNED_POSITION_ID } from "./constants";
import { minutesToTime, timeToMinutes } from "./time";
import type { LinkedResizeTarget, PositionSegment, PositionType, ShiftData } from "./types";

// このファイルは ShiftForm の純粋操作だけを扱う。
// requestedTime はスタッフ提出の原本なので、シフト担当者の編集操作では positions だけを更新する。

/** 有効なポジションだけを返す。削除したあとも勤務が使っているポジションは、新しい勤務の選択肢と人数に使わない。 */
export const filterActivePositions = <Position extends Pick<PositionType, "isDeleted">>(
  positions: readonly Position[],
): Position[] => positions.filter((position) => !position.isDeleted);

/**
 * 「シフト」に入っている勤務を、表示と集計でどのポジションの勤務として扱うかを返す。
 * サーバーは、「シンプル」表示だけが使う既定の「シフト」を一覧に入れずに返す。その勤務は、画面では仮のID（DEFAULT_POSITION.id）の区間として持つ。
 * 扱う先は、「くわしく」表示で使う有効なポジションの先頭である。仮のポジションと休憩は選ばない。1件もない店舗（「シフト」だけの店舗）ではnullを返す。
 */
export const resolveUnassignedTargetPosition = <Position extends Pick<PositionType, "id" | "isDeleted">>(
  positions: readonly Position[],
): Position | null =>
  filterActivePositions(positions).find(
    (position) => position.id !== DEFAULT_POSITION.id && position.id !== BREAK_POSITION.id,
  ) ?? null;

/**
 * ポジションを選ばずに入れる勤務の入れ先（「シンプル」表示の勤務と、希望から作る候補）を返す。
 * 名前を付けたポジションが既定の店舗では、その既定のポジション。
 * それ以外では仮のポジションを返し、保存ではポジションを付けずに送る。サーバーが「シフト」へ入れる。
 * 仮のポジションの名前と色は、表示で扱う先のポジションのものにする。「シフト」という名前を画面に出さないためである。
 */
export const resolveDefaultPosition = (positions: readonly PositionType[]): PositionType => {
  const explicit = positions.find((position) => position.isDefault);
  if (explicit) return explicit;
  const target = resolveUnassignedTargetPosition(positions);
  return target ? { ...DEFAULT_POSITION, name: target.name, color: target.color } : DEFAULT_POSITION;
};

/**
 * 表示と集計に使う勤務を返す。仮のIDの区間を、扱う先のポジションのIDへ引き直す。
 * 人数、充足、担当外と見習いの判定、選ばれているポジションの表示に使う。保存には使わない（保存では、仮のIDのまま送る）。
 */
export const toDisplayShifts = (
  shifts: readonly ShiftData[],
  positions: readonly Pick<PositionType, "id" | "isDeleted">[],
): ShiftData[] => {
  const target = resolveUnassignedTargetPosition(positions);
  if (
    !target ||
    !shifts.some((shift) => shift.positions.some((segment) => segment.positionId === DEFAULT_POSITION.id))
  ) {
    return shifts as ShiftData[];
  }
  return shifts.map((shift) =>
    shift.positions.some((segment) => segment.positionId === DEFAULT_POSITION.id)
      ? {
          ...shift,
          positions: shift.positions.map((segment) =>
            segment.positionId === DEFAULT_POSITION.id ? { ...segment, positionId: target.id } : segment,
          ),
        }
      : shift,
  );
};

/**
 * ポジションを決めていない勤務の区間かを返す。スタッフ向けの確定シフトだけが持つ。
 * 名前を出さず、色は「シンプル」と同じにする。
 */
export const isUnassignedPositionSegment = (segment: { positionId?: string }): boolean =>
  segment.positionId === UNASSIGNED_POSITION_ID;

/**
 * 店舗を作ったときにできる最初のポジションで、名前をまだ付けていないかを返す。
 * 「シフト」は、ポジションを分けていない店舗の勤務を入れておくための仮の名前で、利用者が付けた名前として扱わない。
 */
export const isUnnamedDefaultPosition = (position: { name: string; isDefault: boolean }): boolean =>
  position.isDefault && position.name === DEFAULT_POSITION.name;

/** ポジションを分けていない店舗かを返す。ポジションがないか、名前を付けていない最初のポジションだけの店舗。 */
export const isPositionsUnsplit = (positions: ReadonlyArray<{ name: string; isDefault: boolean }>): boolean =>
  positions.length === 0 || (positions.length === 1 && isUnnamedDefaultPosition(positions[0]));

/** ポジションを分けていない店舗で、ポジションの名前の代わりに出す言葉。 */
export const UNSPLIT_POSITION_LABEL = "全体";

/** 人数の表示に使うポジション。分けていない店舗では、仮の名前を見せず、店全体の人数として出す。 */
export const toStaffingDisplayPositions = <Position extends { name: string; isDefault: boolean }>(
  positions: readonly Position[],
): Position[] =>
  isPositionsUnsplit(positions)
    ? positions.map((position) => ({ ...position, name: UNSPLIT_POSITION_LABEL }))
    : [...positions];

// === シフト検索ユーティリティ ===

// 指定位置のシフトを検索（希望シフト時間内かどうかに関わらず、スタッフのシフトを返す）
export const findShiftAtPosition = (params: {
  shifts: ShiftData[];
  staffId: string;
  date: string;
  minutes: number;
}): ShiftData | null => {
  const { shifts, staffId, date } = params;
  // スタッフの当日シフトを返す（希望時間外にもポジションを塗れるため、位置は問わない）
  return shifts.find((shift) => shift.staffId === staffId && shift.date === date) ?? null;
};

// 指定位置のポジションセグメントを検索
export const findPositionAtPosition = (params: {
  shifts: ShiftData[];
  staffId: string;
  date: string;
  minutes: number;
}): { shiftId: string; positionId: string } | null => {
  const { shifts, staffId, date, minutes } = params;

  for (const shift of shifts) {
    if (shift.staffId !== staffId || shift.date !== date) {
      continue;
    }

    for (const pos of shift.positions) {
      const posStart = timeToMinutes(pos.start);
      const posEnd = timeToMinutes(pos.end);

      if (minutes >= posStart && minutes < posEnd) {
        return { shiftId: shift.id, positionId: pos.id };
      }
    }
  }

  return null;
};

// === ポジション操作（希望シフトバーは編集不可） ===

// ポジション消去（指定範囲のポジションセグメントを削除）。
// 途中だけ消す場合は前後に分割し、後続の正規化で休憩バーを再計算できる形にする。
export const erasePosition = (params: { shift: ShiftData; startMinutes: number; endMinutes: number }): ShiftData => {
  const { shift, startMinutes, endMinutes } = params;

  const [eraseStart, eraseEnd] = startMinutes < endMinutes ? [startMinutes, endMinutes] : [endMinutes, startMinutes];

  // 既存ポジションとの重複処理（削除/分割）
  const adjustedPositions = shift.positions
    .flatMap((pos) => {
      const posStart = timeToMinutes(pos.start);
      const posEnd = timeToMinutes(pos.end);

      // 完全に消去範囲内 → 削除
      if (posStart >= eraseStart && posEnd <= eraseEnd) {
        return null;
      }

      // 重複なし → そのまま
      if (posEnd <= eraseStart || posStart >= eraseEnd) {
        return pos;
      }

      // 部分重複 → 分割 or カット
      const segments: PositionSegment[] = [];

      // 前半残り
      if (posStart < eraseStart) {
        segments.push({
          ...pos,
          id: `${pos.id}-before`,
          end: minutesToTime(eraseStart),
        });
      }

      // 後半残り
      if (posEnd > eraseEnd) {
        segments.push({
          ...pos,
          id: `${pos.id}-after`,
          start: minutesToTime(eraseEnd),
        });
      }

      return segments.length === 1 ? segments[0] : segments;
    })
    .filter((pos): pos is PositionSegment => pos !== null);

  return {
    ...shift,
    positions: adjustedPositions,
  };
};

// ポジションリサイズ。
// 伸ばした範囲が他ポジションに重なる場合は、ユーザー操作の直感に合わせて新しい範囲を優先する。
export const resizePosition = (params: {
  shift: ShiftData;
  positionId: string;
  edge: "start" | "end";
  newMinutes: number;
  minDuration: number;
}): ShiftData => {
  const { shift, positionId, edge, newMinutes, minDuration } = params;

  const targetPosition = shift.positions.find((pos) => pos.id === positionId);
  if (!targetPosition) return shift;

  const currentPosStart = timeToMinutes(targetPosition.start);
  const currentPosEnd = timeToMinutes(targetPosition.end);

  let newPosStart = currentPosStart;
  let newPosEnd = currentPosEnd;

  if (edge === "start") {
    newPosStart = Math.min(newMinutes, currentPosEnd - minDuration);
  } else {
    newPosEnd = Math.max(newMinutes, currentPosStart + minDuration);
  }

  if (newPosStart === currentPosStart && newPosEnd === currentPosEnd) return shift;

  // 他のポジションとの重複処理（上書き）
  const adjustedPositions = shift.positions
    .flatMap((pos) => {
      if (pos.id === positionId) {
        return {
          ...pos,
          start: minutesToTime(newPosStart),
          end: minutesToTime(newPosEnd),
        };
      }

      const posStart = timeToMinutes(pos.start);
      const posEnd = timeToMinutes(pos.end);

      // 完全に上書き → 削除
      if (posStart >= newPosStart && posEnd <= newPosEnd) {
        return null;
      }

      // 重複なし → そのまま
      if (posEnd <= newPosStart || posStart >= newPosEnd) {
        return pos;
      }

      // 部分重複 → 分割 or カット
      const segments: PositionSegment[] = [];

      // 前半残り
      if (posStart < newPosStart) {
        segments.push({
          ...pos,
          id: `${pos.id}-before`,
          end: minutesToTime(newPosStart),
        });
      }

      // 後半残り
      if (posEnd > newPosEnd) {
        segments.push({
          ...pos,
          id: `${pos.id}-after`,
          start: minutesToTime(newPosEnd),
        });
      }

      return segments.length === 1 ? segments[0] : segments;
    })
    .filter((pos): pos is PositionSegment => pos !== null);

  // 希望シフト時間（requestedTime）は変更しない
  return {
    ...shift,
    positions: adjustedPositions,
  };
};

// 連結リサイズ（隣接する2つのポジションの境界を同時に移動）
// 隣接バーがUNIT未満になる場合はそのバーを削除（上書き）する
export const resizeLinkedPositions = (params: {
  shift: ShiftData;
  linkedTarget: LinkedResizeTarget;
  newMinutes: number;
  minDuration: number;
}): ShiftData => {
  const { shift, linkedTarget, newMinutes, minDuration } = params;
  const { prevPosition, nextPosition } = linkedTarget;

  // prev/nextの実体を取得
  const prev = prevPosition ? shift.positions.find((p) => p.id === prevPosition.positionId) : null;
  const next = nextPosition ? shift.positions.find((p) => p.id === nextPosition.positionId) : null;

  const prevStart = prev ? timeToMinutes(prev.start) : 0;
  const nextEnd = next ? timeToMinutes(next.end) : 24 * 60;

  // UNIT未満になるバーを判定
  const shouldDeletePrev = prev && newMinutes - prevStart < minDuration;
  const shouldDeleteNext = next && nextEnd - newMinutes < minDuration;

  // ポジションを更新（UNIT未満のバーは削除）
  const updatedPositions = shift.positions
    .filter((pos) => {
      if (shouldDeletePrev && prevPosition && pos.id === prevPosition.positionId) return false;
      if (shouldDeleteNext && nextPosition && pos.id === nextPosition.positionId) return false;
      return true;
    })
    .map((pos) => {
      if (!shouldDeletePrev && prevPosition && pos.id === prevPosition.positionId) {
        return { ...pos, end: minutesToTime(newMinutes) };
      }
      if (!shouldDeleteNext && nextPosition && pos.id === nextPosition.positionId) {
        return { ...pos, start: minutesToTime(newMinutes) };
      }
      return pos;
    });

  return { ...shift, positions: updatedPositions };
};

// ポジション塗り。
// ドラッグで塗った範囲を上書き扱いにし、既存ポジションの重複部分は削除または分割する。
export const paintPosition = (params: {
  shift: ShiftData;
  positionId: string;
  positionName: string;
  positionColor: string;
  startMinutes: number;
  endMinutes: number;
  segmentId: string;
}): ShiftData => {
  const { shift, positionId, positionName, positionColor, startMinutes, endMinutes, segmentId } = params;

  const [paintStart, paintEnd] = startMinutes < endMinutes ? [startMinutes, endMinutes] : [endMinutes, startMinutes];

  if (paintStart === paintEnd) return shift;

  // 既存ポジションとの重複処理（上書き）
  const adjustedPositions = shift.positions
    .flatMap((pos) => {
      const posStart = timeToMinutes(pos.start);
      const posEnd = timeToMinutes(pos.end);

      // 完全に上書き → 削除
      if (posStart >= paintStart && posEnd <= paintEnd) {
        return null;
      }

      // 重複なし → そのまま
      if (posEnd <= paintStart || posStart >= paintEnd) {
        return pos;
      }

      // 部分重複 → 分割 or カット
      const segments: PositionSegment[] = [];

      // 前半残り
      if (posStart < paintStart) {
        segments.push({
          ...pos,
          id: `${pos.id}-before`,
          end: minutesToTime(paintStart),
        });
      }

      // 後半残り
      if (posEnd > paintEnd) {
        segments.push({
          ...pos,
          id: `${pos.id}-after`,
          start: minutesToTime(paintEnd),
        });
      }

      return segments.length === 1 ? segments[0] : segments;
    })
    .filter((pos): pos is PositionSegment => pos !== null);

  // 新しいポジション追加
  const newPosition: PositionSegment = {
    id: segmentId,
    positionId,
    positionName,
    color: positionColor,
    start: minutesToTime(paintStart),
    end: minutesToTime(paintEnd),
  };

  // 希望シフト時間（requestedTime）は変更しない
  return {
    ...shift,
    positions: [...adjustedPositions, newPosition],
  };
};

// === 正規化ユーティリティ ===

// 同一positionIdの隣接/重複バーをマージ
export const mergeAdjacentPositions = (positions: PositionSegment[]): PositionSegment[] => {
  if (positions.length <= 1) return positions;

  const sorted = [...positions].sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));

  const merged: PositionSegment[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const current = sorted[i];
    const last = merged[merged.length - 1];

    const lastEnd = timeToMinutes(last.end);
    const currentStart = timeToMinutes(current.start);

    // 同じpositionIdかつ隣接(end === start)または重複(end > start)
    if (current.positionId === last.positionId && lastEnd >= currentStart) {
      const newEnd = Math.max(lastEnd, timeToMinutes(current.end));
      merged[merged.length - 1] = {
        ...last,
        end: minutesToTime(newEnd),
      };
    } else {
      merged.push(current);
    }
  }

  return merged;
};

// ポジション間のギャップを休憩として計算（UI表示専用、DB保存しない）
// 最初のstartから最後のendの間のみ対象（出勤前・退勤後は対象外）
export const computeVisualBreaks = (positions: PositionSegment[]): { start: string; end: string }[] => {
  if (positions.length <= 1) return [];

  const sorted = [...positions].sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
  const breaks: { start: string; end: string }[] = [];

  for (let i = 1; i < sorted.length; i++) {
    const prevEnd = timeToMinutes(sorted[i - 1].end);
    const currentStart = timeToMinutes(sorted[i].start);

    if (currentStart > prevEnd) {
      breaks.push({
        start: minutesToTime(prevEnd),
        end: minutesToTime(currentStart),
      });
    }
  }

  return breaks;
};

// バー間の空白を休憩で埋める（端は埋めない）
export const fillGapsWithBreak = (params: {
  positions: PositionSegment[];
  breakPosition: { id: string; name: string; color: string };
}): PositionSegment[] => {
  const { positions, breakPosition } = params;

  if (positions.length <= 1) return positions;

  const sorted = [...positions].sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));

  const result: PositionSegment[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const prev = result[result.length - 1];
    const current = sorted[i];

    const prevEnd = timeToMinutes(prev.end);
    const currentStart = timeToMinutes(current.start);

    if (currentStart > prevEnd) {
      result.push({
        id: `break-${prevEnd}-${currentStart}`,
        positionId: breakPosition.id,
        positionName: breakPosition.name,
        color: breakPosition.color,
        start: minutesToTime(prevEnd),
        end: minutesToTime(currentStart),
      });
    }

    result.push(current);
  }

  return result;
};

// 正規化パイプライン: 休憩除去 → マージ → ギャップ埋め。
// 休憩はDB保存用の原本ではなく、勤務セグメントの隙間から再生成する派生データとして扱う。
export const normalizePositions = (params: {
  positions: PositionSegment[];
  breakPosition: { id: string; name: string; color: string };
}): PositionSegment[] => {
  const { positions, breakPosition } = params;

  if (positions.length === 0) return positions;

  // 既存の休憩バーを除去（再計算するため）
  const nonBreakPositions = positions.filter((p) => p.positionId !== breakPosition.id);

  if (nonBreakPositions.length === 0) return [];

  // 同一positionIdの隣接/重複バーをマージ
  const merged = mergeAdjacentPositions(nonBreakPositions);

  // ギャップに休憩を挿入
  return fillGapsWithBreak({ positions: merged, breakPosition });
};

// ポジション削除（休憩削除時は前のバーを延長）
export const deletePositionFromShift = (params: {
  shift: ShiftData;
  positionSegmentId: string;
  breakPositionId: string;
}): ShiftData => {
  const { shift, positionSegmentId, breakPositionId } = params;

  const target = shift.positions.find((p) => p.id === positionSegmentId);
  if (!target) return shift;

  const isBreak = target.positionId === breakPositionId;

  if (!isBreak) {
    // 非休憩: 単純削除（正規化で休憩が自動挿入される）
    return {
      ...shift,
      positions: shift.positions.filter((p) => p.id !== positionSegmentId),
    };
  }

  // 休憩削除: 前のバーを延長して隙間を埋める
  const sorted = [...shift.positions].sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
  const sortedIndex = sorted.findIndex((p) => p.id === positionSegmentId);
  const prevBar = sortedIndex > 0 ? sorted[sortedIndex - 1] : null;

  if (prevBar && prevBar.positionId !== breakPositionId) {
    return {
      ...shift,
      positions: shift.positions
        .filter((p) => p.id !== positionSegmentId)
        .map((p) => (p.id === prevBar.id ? { ...p, end: target.end } : p)),
    };
  }

  // 前のバーがない or 前も休憩: 単純削除
  return {
    ...shift,
    positions: shift.positions.filter((p) => p.id !== positionSegmentId),
  };
};
