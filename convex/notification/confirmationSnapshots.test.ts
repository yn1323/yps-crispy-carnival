import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import {
  buildConfirmationSnapshotSignature,
  canonicalizeConfirmationSnapshotAssignments,
  confirmationSnapshotMatchesAssignments,
  hasValidConfirmationSnapshotSignature,
  normalizeConfirmationSnapshotAssignments,
} from "./confirmationSnapshots";

const positionId = "position" as Id<"positions">;

describe("confirmationSnapshots", () => {
  it("既存のempty optionId signatureは維持しつつ、time方式の意味比較ではpresenceを区別する", () => {
    const withoutOption = [{ date: "2026-08-10", startTime: "10:00", endTime: "18:00", positionId }];
    const withEmptyOption = [{ ...withoutOption[0], optionId: "" }];

    expect(normalizeConfirmationSnapshotAssignments(withEmptyOption)).toEqual(withoutOption);
    expect(buildConfirmationSnapshotSignature(withEmptyOption)).toBe(buildConfirmationSnapshotSignature(withoutOption));
    expect(
      hasValidConfirmationSnapshotSignature({
        assignments: withEmptyOption,
        signature: buildConfirmationSnapshotSignature(withoutOption),
      }),
    ).toBe(true);
    expect(
      confirmationSnapshotMatchesAssignments(
        {
          assignments: withEmptyOption,
          signature: buildConfirmationSnapshotSignature(withEmptyOption),
        },
        withoutOption,
        true,
      ),
    ).toBe(false);
    expect(
      confirmationSnapshotMatchesAssignments(
        {
          assignments: withEmptyOption,
          signature: buildConfirmationSnapshotSignature(withEmptyOption),
        },
        withEmptyOption,
        true,
      ),
    ).toBe(true);
  });

  it("unexpected optionIdつきの隣接区間はtime方式でも統合しない", () => {
    const assignments = [
      { date: "2026-08-10", startTime: "10:00", endTime: "12:00", positionId, optionId: "" },
      { date: "2026-08-10", startTime: "12:00", endTime: "18:00", positionId },
    ];

    expect(canonicalizeConfirmationSnapshotAssignments(assignments)).toEqual(assignments);
  });

  it("empty optionIdとmissingが同時刻にあっても入力順に依存しない", () => {
    const missingOption = { date: "2026-08-10", startTime: "10:00", endTime: "12:00", positionId };
    const emptyOption = { ...missingOption, optionId: "" };
    const canonicalAssignments = [missingOption, emptyOption];

    expect(canonicalizeConfirmationSnapshotAssignments([emptyOption, missingOption])).toEqual(canonicalAssignments);
    expect(canonicalizeConfirmationSnapshotAssignments(canonicalAssignments)).toEqual(canonicalAssignments);
    expect(
      confirmationSnapshotMatchesAssignments(
        {
          assignments: [emptyOption, missingOption],
          signature: buildConfirmationSnapshotSignature([emptyOption, missingOption]),
        },
        canonicalAssignments,
        true,
      ),
    ).toBe(true);
  });

  describe("休憩", () => {
    const withoutBreaks = { date: "2026-08-10", startTime: "10:00", endTime: "18:00", positionId };
    // 休憩の導入前に保存したsnapshotのsignature。fieldの並びも含めて、この文字列のまま保つ。
    const legacySignature = '[{"date":"2026-08-10","startTime":"10:00","endTime":"18:00","positionId":"position"}]';
    const lunch = { startTime: "12:00", endTime: "13:00" };
    const tea = { startTime: "15:00", endTime: "15:15" };

    it("休憩のない割当のsignatureは、休憩の導入前と同じ文字列のままである", () => {
      expect(buildConfirmationSnapshotSignature([withoutBreaks])).toBe(legacySignature);
      expect(buildConfirmationSnapshotSignature([{ ...withoutBreaks, breaks: [] }])).toBe(legacySignature);
      expect(
        buildConfirmationSnapshotSignature([
          { date: "2026-08-10", startTime: "10:00", endTime: "18:00", positionId, optionId: "early" },
        ]),
      ).toBe(
        '[{"date":"2026-08-10","startTime":"10:00","endTime":"18:00","positionId":"position","optionId":"early"}]',
      );
    });

    it.each([
      { name: "時間指定", canonicalizeTime: true },
      { name: "時間指定以外", canonicalizeTime: false },
    ])("$name: 休憩の導入前に保存したsnapshotは、休憩のない現在の割当と一致し続ける", ({ canonicalizeTime }) => {
      const legacySnapshot = { assignments: [withoutBreaks], signature: legacySignature };

      expect(hasValidConfirmationSnapshotSignature(legacySnapshot)).toBe(true);
      expect(confirmationSnapshotMatchesAssignments(legacySnapshot, [withoutBreaks], canonicalizeTime)).toBe(true);
      expect(
        confirmationSnapshotMatchesAssignments(legacySnapshot, [{ ...withoutBreaks, breaks: [] }], canonicalizeTime),
      ).toBe(true);
    });

    it.each([
      { name: "時間指定", canonicalizeTime: true },
      { name: "時間指定以外", canonicalizeTime: false },
    ])(
      "$name: 休憩を足す・変える・消しても、休憩だけの違いではsnapshotは一致したままである",
      ({ canonicalizeTime }) => {
        const legacySnapshot = { assignments: [withoutBreaks], signature: legacySignature };
        const withLunch = [{ ...withoutBreaks, breaks: [lunch] }];
        const lunchSnapshot = { assignments: withLunch, signature: buildConfirmationSnapshotSignature(withLunch) };

        // 保存するsnapshotは休憩を持つ。比べるときだけ休憩を除く。
        expect(lunchSnapshot.signature).not.toBe(legacySignature);
        expect(hasValidConfirmationSnapshotSignature(lunchSnapshot)).toBe(true);
        expect(confirmationSnapshotMatchesAssignments(legacySnapshot, withLunch, canonicalizeTime)).toBe(true);
        expect(
          confirmationSnapshotMatchesAssignments(
            lunchSnapshot,
            [{ ...withoutBreaks, breaks: [{ startTime: "12:00", endTime: "12:45" }] }],
            canonicalizeTime,
          ),
        ).toBe(true);
        expect(
          confirmationSnapshotMatchesAssignments(
            lunchSnapshot,
            [{ ...withoutBreaks, breaks: [lunch, tea] }],
            canonicalizeTime,
          ),
        ).toBe(true);
        expect(confirmationSnapshotMatchesAssignments(lunchSnapshot, [withoutBreaks], canonicalizeTime)).toBe(true);
      },
    );

    it.each([
      { name: "時間指定", canonicalizeTime: true },
      { name: "時間指定以外", canonicalizeTime: false },
    ])("$name: 休憩つきのsnapshotでも、勤務の時刻が変わればsnapshotは一致しなくなる", ({ canonicalizeTime }) => {
      const withLunch = [{ ...withoutBreaks, breaks: [lunch] }];
      const lunchSnapshot = { assignments: withLunch, signature: buildConfirmationSnapshotSignature(withLunch) };

      expect(
        confirmationSnapshotMatchesAssignments(
          lunchSnapshot,
          [{ ...withoutBreaks, endTime: "19:00", breaks: [lunch] }],
          canonicalizeTime,
        ),
      ).toBe(false);
    });

    it.each([
      { name: "時間指定", canonicalizeTime: true },
      { name: "時間指定以外", canonicalizeTime: false },
    ])("$name: 休憩の並び順が違うだけでは、snapshotは不一致にならない", ({ canonicalizeTime }) => {
      const ordered = [{ ...withoutBreaks, breaks: [lunch, tea] }];
      const reversed = [{ ...withoutBreaks, breaks: [tea, lunch] }];
      const snapshot = { assignments: ordered, signature: buildConfirmationSnapshotSignature(ordered) };

      expect(buildConfirmationSnapshotSignature(reversed)).toBe(snapshot.signature);
      expect(normalizeConfirmationSnapshotAssignments(reversed)).toEqual(ordered);
      expect(confirmationSnapshotMatchesAssignments(snapshot, reversed, canonicalizeTime)).toBe(true);
    });

    it("時間指定では、隣接する区間に分かれた休憩つきの割当も、統合した割当と同じ内容として比べる", () => {
      const merged = [{ ...withoutBreaks, breaks: [lunch, tea] }];
      const split = [
        { ...withoutBreaks, startTime: "14:00", endTime: "18:00", breaks: [tea] },
        { ...withoutBreaks, startTime: "10:00", endTime: "14:00", breaks: [lunch] },
      ];

      expect(canonicalizeConfirmationSnapshotAssignments(split)).toEqual(merged);
      expect(
        confirmationSnapshotMatchesAssignments(
          { assignments: merged, signature: buildConfirmationSnapshotSignature(merged) },
          split,
          true,
        ),
      ).toBe(true);
    });
  });

  describe("ポジション", () => {
    const hallPositionId = "hall" as Id<"positions">;
    const kitchenPositionId = "kitchen" as Id<"positions">;
    const hallShift = { date: "2026-08-10", startTime: "10:00", endTime: "18:00", positionId: hallPositionId };
    const snapshotOf = (assignments: Array<typeof hallShift & { optionId?: string }>) => ({
      assignments,
      signature: buildConfirmationSnapshotSignature(assignments),
    });

    it.each([
      { name: "時間指定", canonicalizeTime: true },
      { name: "時間指定以外", canonicalizeTime: false },
    ])("$name: ポジションだけを変えても、snapshotは一致したままである", ({ canonicalizeTime }) => {
      const kitchenShift = { ...hallShift, positionId: kitchenPositionId };

      // 保存するsnapshotはポジションを持つ。比べるときだけポジションを除く。
      expect(snapshotOf([hallShift]).signature).not.toBe(snapshotOf([kitchenShift]).signature);
      expect(confirmationSnapshotMatchesAssignments(snapshotOf([hallShift]), [kitchenShift], canonicalizeTime)).toBe(
        true,
      );
    });

    it.each([
      { name: "時間指定", canonicalizeTime: true },
      { name: "時間指定以外", canonicalizeTime: false },
    ])("$name: ポジションを変えて時刻も変えれば、snapshotは一致しなくなる", ({ canonicalizeTime }) => {
      expect(
        confirmationSnapshotMatchesAssignments(
          snapshotOf([hallShift]),
          [{ ...hallShift, positionId: kitchenPositionId, endTime: "19:00" }],
          canonicalizeTime,
        ),
      ).toBe(false);
    });

    it("時間指定では、ポジションが違う続いた勤務に分けても、1つの勤務と同じ内容として比べる", () => {
      const split = [
        { ...hallShift, endTime: "14:00" },
        { ...hallShift, startTime: "14:00", positionId: kitchenPositionId },
      ];

      expect(confirmationSnapshotMatchesAssignments(snapshotOf([hallShift]), split, true)).toBe(true);
      expect(confirmationSnapshotMatchesAssignments(snapshotOf(split), [hallShift], true)).toBe(true);
    });

    it("時間指定では、ポジションが違う勤務の間が空けば、1つの勤務とは別の内容として比べる", () => {
      const splitWithGap = [
        { ...hallShift, endTime: "14:00" },
        { ...hallShift, startTime: "15:00", positionId: kitchenPositionId },
      ];

      expect(confirmationSnapshotMatchesAssignments(snapshotOf([hallShift]), splitWithGap, true)).toBe(false);
    });

    it("パターン選択では、同じパターンのままポジションだけを変えても一致し、パターンが変われば一致しなくなる", () => {
      const early = { ...hallShift, optionId: "early" };

      expect(
        confirmationSnapshotMatchesAssignments(
          snapshotOf([early]),
          [{ ...early, positionId: kitchenPositionId }],
          false,
        ),
      ).toBe(true);
      expect(
        confirmationSnapshotMatchesAssignments(
          snapshotOf([early]),
          [{ ...early, positionId: kitchenPositionId, optionId: "late" }],
          false,
        ),
      ).toBe(false);
    });
  });
});
