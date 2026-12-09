import { describe, expect, it } from "vitest";
import { timeToMinutes } from "@/src/domains/shift/time";
import type { ShiftData } from "@/src/domains/shift/types";
import {
  BREAK_STAFF_ID,
  BREAK_TIME,
  buildHandsOnScenario,
  buildSatoMixedWork,
  buildStaffSubmissionData,
  getHandsOnPeriodStart,
  HANDS_ON_POSITIONS,
  HANDS_ON_TIME_RANGE,
  type HandsOnScenario,
  runHandsOnAutoCreate,
  SATO_REQUEST_TIME,
  SATO_STAFF_ID,
} from "./scenario";

describe("体験デモの募集の期間", () => {
  it.each([
    ["月の途中に開くと、翌月の1日から始める", "2026-11-28", "2026-12-01"],
    ["月の初日に開いても、翌月の1日から始める", "2026-11-01", "2026-12-01"],
    ["月の最後の日に開くと、翌日の1日から始める", "2026-11-30", "2026-12-01"],
    ["12月に開くと、翌年の1月1日から始める", "2026-12-31", "2027-01-01"],
  ])("%s", (_name, today, expected) => {
    expect(getHandsOnPeriodStart(today)).toBe(expected);
  });

  it("1週間の日付と、ボタン、お知らせ、提出期限の表示を作る", () => {
    const scenario = buildHandsOnScenario("2026-12-01");

    expect(scenario.dates).toEqual([
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
      "2026-12-07",
    ]);
    expect(scenario.startLabel).toBe("12/1〜12/7の募集を開始");
    expect(scenario.periodLabel).toBe("12/1(火)〜12/7(月)");
    expect(scenario.deadline).toBe("2026-11-30");
  });
});

describe("体験デモのスタッフと希望", () => {
  const scenario = buildHandsOnScenario("2026-12-01");

  it("佐藤さんは、提出画面で出す3日だけに17時から22時の希望を持つ", () => {
    const satoRequests = scenario.requests
      .filter((shift) => shift.staffId === SATO_STAFF_ID)
      .map((shift) => ({ date: shift.date, requestedTime: shift.requestedTime }))
      .sort((a, b) => a.date.localeCompare(b.date));

    expect(satoRequests).toEqual([
      { date: "2026-12-01", requestedTime: SATO_REQUEST_TIME },
      { date: "2026-12-03", requestedTime: SATO_REQUEST_TIME },
      { date: "2026-12-05", requestedTime: SATO_REQUEST_TIME },
    ]);
  });

  it("シンプル表示の始まりは、佐藤さんの初日だけ勤務を空け、ほかの希望には同じ時間の勤務を入れる", () => {
    const satoFirstDay = scenario.simpleInitialShifts.find(
      (shift) => shift.staffId === SATO_STAFF_ID && shift.date === "2026-12-01",
    );
    expect(satoFirstDay).toBeDefined();
    expect(satoFirstDay?.requestedTime).toEqual(SATO_REQUEST_TIME);
    expect(satoFirstDay?.positions).toEqual([]);

    const others = scenario.simpleInitialShifts.filter((shift) => shift !== satoFirstDay);
    expect(others).toHaveLength(scenario.requests.length - 1);
    for (const shift of others) {
      expect(shift.positions.map((segment) => ({ start: segment.start, end: segment.end }))).toEqual([
        shift.requestedTime,
      ]);
    }
  });

  it("くわしく表示の必要人数は、平日と土日でテンプレートを分ける", () => {
    const templateNames = scenario.staffing.days.map((day) => [day.date, day.templateName]);

    expect(templateNames).toEqual([
      ["2026-12-01", "平日"],
      ["2026-12-02", "平日"],
      ["2026-12-03", "平日"],
      ["2026-12-04", "平日"],
      ["2026-12-05", "土日"],
      ["2026-12-06", "土日"],
      ["2026-12-07", "平日"],
    ]);
  });

  it("佐藤さんの提出画面は、まだ何も出していない状態で、期間と提出期限を募集にそろえる", () => {
    const data = buildStaffSubmissionData(scenario);

    expect({
      staffName: data.staffName,
      periodStart: data.periodStart,
      periodEnd: data.periodEnd,
      deadline: data.deadline,
      hasSubmitted: data.hasSubmitted,
      existingRequests: data.existingRequests,
      legalConsentRequired: data.legalConsentRequired,
    }).toEqual({
      staffName: "佐藤 大輔",
      periodStart: "2026-12-01",
      periodEnd: "2026-12-07",
      deadline: "2026-11-30",
      hasSubmitted: false,
      existingRequests: [],
      legalConsentRequired: false,
    });
  });
});

describe("休憩を入れる渡辺さんの初日", () => {
  it.each([
    ["平日", "2026-12-01"],
    ["土曜", "2027-05-01"],
    ["日曜", "2027-08-01"],
  ])("初日が%sでも、休憩の時間を含む勤務の希望を持つ", (_name, periodStart) => {
    const firstDay = buildHandsOnScenario(periodStart).requests.filter(
      (shift) => shift.staffId === BREAK_STAFF_ID && shift.date === periodStart,
    );

    expect(firstDay).toHaveLength(1);
    const requested = firstDay[0].requestedTime;
    expect(requested).not.toBeNull();
    expect(requested && requested.start <= BREAK_TIME.start && BREAK_TIME.end <= requested.end).toBe(true);
  });
});

describe("くわしく表示の自動作成", () => {
  const withSatoWork = (scenario: HandsOnScenario, positions: ShiftData["positions"]) =>
    scenario.requests.map((shift) =>
      shift.staffId === SATO_STAFF_ID && shift.date === scenario.dates[0] ? { ...shift, positions } : shift,
    );

  /** 初日の、必要人数より多い時間帯。ポジションと、その時間の始まり（分）を並べる。 */
  const findOverstaffedSlots = (scenario: HandsOnScenario, shifts: ShiftData[]) => {
    const day1 = scenario.dates[0];
    const requirements = scenario.staffing.days[0].requirements;
    const bars = requirements?.kind === "time" ? requirements.bars : [];
    const includes = (start: string, end: string, minute: number) =>
      timeToMinutes(start) <= minute && minute < timeToMinutes(end);
    const over: Array<{ positionId: string; minute: number }> = [];
    for (const { id: positionId } of HANDS_ON_POSITIONS) {
      for (let minute = HANDS_ON_TIME_RANGE.start * 60; minute < HANDS_ON_TIME_RANGE.end * 60; minute += 30) {
        const required = bars.filter(
          (bar) => bar.positionId === positionId && includes(bar.startTime, bar.endTime, minute),
        ).length;
        const assigned = shifts.filter(
          (shift) =>
            shift.date === day1 &&
            shift.positions.some(
              (segment) => segment.positionId === positionId && includes(segment.start, segment.end, minute),
            ) &&
            !(shift.breaks ?? []).some((item) => includes(item.start, item.end, minute)),
        ).length;
        if (assigned > required) over.push({ positionId, minute });
      }
    }
    return over;
  };

  it("佐藤さんの初日に手で入れた勤務は、自動作成で作り直さず、そのまま残す", () => {
    const scenario = buildHandsOnScenario("2026-12-01");
    const handMade = withSatoWork(scenario, buildSatoMixedWork("2026-12-01"));
    const satoFirstDay = handMade.find((shift) => shift.staffId === SATO_STAFF_ID && shift.date === "2026-12-01");

    const created = runHandsOnAutoCreate(scenario, handMade, true);

    expect(created.find((shift) => shift.staffId === SATO_STAFF_ID && shift.date === "2026-12-01")).toBe(satoFirstDay);
  });

  it("佐藤さんのほかの日と、ほかの人の勤務は、自動作成で入れる", () => {
    const scenario = buildHandsOnScenario("2026-12-01");

    const created = runHandsOnAutoCreate(scenario, withSatoWork(scenario, buildSatoMixedWork("2026-12-01")), true);

    const worked = created.filter((shift) => shift.positions.length > 0);
    expect(
      worked
        .filter((shift) => shift.staffId === SATO_STAFF_ID)
        .map((shift) => shift.date)
        .sort(),
    ).toEqual(["2026-12-01", "2026-12-03", "2026-12-05"]);
    expect(worked.filter((shift) => shift.staffId !== SATO_STAFF_ID && shift.date === "2026-12-01")).not.toHaveLength(
      0,
    );
  });

  it.each([
    ["平日", "2026-12-01"],
    ["土曜", "2027-05-01"],
    ["日曜", "2027-08-01"],
  ])("初日が%sでも、佐藤さんの勤務を残した分だけ、初日の人数が必要人数より多くならない", (_name, periodStart) => {
    const scenario = buildHandsOnScenario(periodStart);

    const created = runHandsOnAutoCreate(scenario, withSatoWork(scenario, buildSatoMixedWork(periodStart)), true);

    expect(findOverstaffedSlots(scenario, created)).toEqual([]);
  });

  it("佐藤さんの初日に勤務を入れていなければ、佐藤さんの初日も希望から自動作成する", () => {
    const scenario = buildHandsOnScenario("2026-12-01");

    const created = runHandsOnAutoCreate(scenario, scenario.requests, true);

    const satoFirstDay = created.find((shift) => shift.staffId === SATO_STAFF_ID && shift.date === "2026-12-01");
    expect(satoFirstDay?.positions).not.toHaveLength(0);
  });
});
