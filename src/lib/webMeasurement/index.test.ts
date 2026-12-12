// @vitest-environment jsdom

import { ConvexError } from "convex/values";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  hasActiveWebMeasurement,
  initializeDocumentWebMeasurement,
  isWebMeasurementRuntimeEnabled,
  resetWebMeasurementForTests,
  setManagerMeasurementIdentity,
  setManagerMeasurementOrganization,
  setManagerMeasurementShop,
  setStaffMeasurementIdentity,
  stopDocumentWebMeasurement,
  trackAppError,
  trackAppTiming,
  trackPageView,
  trackProductEvent,
  trackPublicCta,
} from ".";

const config = {
  environment: "preview",
  gtmId: "GTM-TEST123",
  releaseId: "release-1",
  webVitalsSampleRate: 1,
} as const;

describe("Web計測runtime", () => {
  beforeEach(() => {
    resetWebMeasurementForTests();
    window.dataLayer = [];
  });

  it.each([
    [{ ...config, gtmId: "G-invalid" }, false],
    [{ ...config, environment: "local" }, false],
    [{ ...config, environment: "staging" }, false],
    [{ ...config, releaseId: "unknown" }, false],
    [{ ...config, releaseId: "local" }, false],
    [{ ...config, releaseId: "secret/value" }, false],
    [{ ...config, environment: "develop" }, true],
    [{ ...config, environment: "preview" }, true],
    [{ ...config, environment: "production" }, true],
  ] as const)("deploy環境・GTM ID・releaseの設定を検証する", (candidate, expected) => {
    expect(isWebMeasurementRuntimeEnabled(candidate)).toBe(expected);
  });

  it.each([
    ["/", "home", "public", "/"],
    ["/dashboard", "dashboard", "manager", "/dashboard"],
    ["/staff/person_internal_id", "staff_detail", "manager", "/staff/:personId"],
    ["/shifts/submit?token=secret", "staff_submit", "staff", "/shifts/submit"],
    ["/privacy", "legal", "other", "/privacy"],
    ["/unknown", "not_found", "other", "/404"],
  ] as const)(
    "同意・認証状態に関係なく%sでGTMと集計用page viewを開始する",
    (pathname, routeFamily, routeArea, pagePath) => {
      expect(
        initializeDocumentWebMeasurement({
          config: { ...config, webVitalsSampleRate: 0 },
          currentPathname: pathname,
          initialDocumentPathname: pathname,
          viewportWidth: 1280,
        }),
      ).toBe("initialized");

      expect(document.head.querySelectorAll('script[src*="googletagmanager"]').length).toBe(1);
      expect(window.dataLayer?.filter((event) => event.event === "page_view")).toEqual([
        {
          event: "page_view",
          app_environment: "preview",
          display_mode: "browser",
          page_location: `${window.location.origin}${pagePath}`,
          release_id: "release-1",
          route_area: routeArea,
          route_family: routeFamily,
        },
      ]);
      expect(JSON.stringify(window.dataLayer)).not.toContain("secret");
      expect(JSON.stringify(window.dataLayer)).not.toContain("internal_id");
    },
  );

  it("静的404 documentは記事URLの形をしたpathでも404として送る", () => {
    initializeDocumentWebMeasurement({
      config: { ...config, webVitalsSampleRate: 0 },
      currentPathname: "/articles/secret-token",
      initialDocumentPathname: "/articles/secret-token",
      isNotFoundDocument: true,
      viewportWidth: 1280,
    });

    expect(window.dataLayer?.filter((event) => event.event === "page_view")).toEqual([
      expect.objectContaining({
        page_location: `${window.location.origin}/404`,
        route_area: "other",
        route_family: "not_found",
      }),
    ]);
    expect(JSON.stringify(window.dataLayer)).not.toContain("secret");
  });

  it("OAuthとLINE連携のcallbackではGTMを開始し、page viewを送らない", () => {
    expect(
      initializeDocumentWebMeasurement({
        config: { ...config, webVitalsSampleRate: 0 },
        currentPathname: "/line/callback?code=secret&state=secret",
        initialDocumentPathname: "/line/callback?code=secret&state=secret",
        viewportWidth: 1280,
      }),
    ).toBe("initialized");

    expect(document.head.querySelectorAll('script[src*="googletagmanager"]').length).toBe(1);
    expect(window.dataLayer?.filter((event) => event.event === "page_view")).toEqual([]);
  });

  it("同じdocumentではGTMと初回page viewを一度だけ開始する", () => {
    const reportVitals = vi.fn(async () => {});
    const args = {
      config,
      currentPathname: "/articles/shiftori-line-workflow?token=secret",
      initialDocumentPathname: "/articles/shiftori-line-workflow?token=secret",
      viewportWidth: 375,
    };

    expect(initializeDocumentWebMeasurement(args, { random: () => 0, reportVitals })).toBe("initialized");
    expect(initializeDocumentWebMeasurement(args, { random: () => 0, reportVitals })).toBe("initialized");

    expect(document.head.querySelectorAll('script[src*="googletagmanager"]').length).toBe(1);
    expect(window.dataLayer?.filter((event) => event.event === "page_view")).toHaveLength(1);
    expect(reportVitals).toHaveBeenCalledTimes(1);
  });

  it("同一pathの重複を止め、SPA遷移先を全routeで送る", () => {
    initializeDocumentWebMeasurement(
      {
        config: { ...config, webVitalsSampleRate: 0 },
        currentPathname: "/articles/first",
        initialDocumentPathname: "/articles/first",
        viewportWidth: 1280,
      },
      { random: () => 0 },
    );

    expect(trackPageView("/articles/first?query=ignored")).toBe(false);
    expect(trackPageView("/dashboard")).toBe(true);
    expect(trackPageView("/staff/person_internal_id")).toBe(true);
    expect(document.head.querySelectorAll('script[src*="googletagmanager"]').length).toBe(1);
    const origin = window.location.origin;
    const pageViews = window.dataLayer?.filter((event) => event.event === "page_view");
    expect(pageViews).toEqual([
      expect.objectContaining({ route_family: "article_detail", page_location: `${origin}/articles/first` }),
      expect.objectContaining({
        route_family: "dashboard",
        page_location: `${origin}/dashboard`,
        page_referrer: `${origin}/articles/first`,
      }),
      expect.objectContaining({
        route_family: "staff_detail",
        page_location: `${origin}/staff/:personId`,
        page_referrer: `${origin}/dashboard`,
      }),
    ]);
    expect(pageViews?.[0]).not.toHaveProperty("page_referrer");
    expect(JSON.stringify(window.dataLayer)).not.toContain("person_internal_id");
  });

  it("CTAを登録済みpayloadだけで送る", () => {
    initializeDocumentWebMeasurement({
      config: { ...config, webVitalsSampleRate: 0 },
      currentPathname: "/",
      initialDocumentPathname: "/",
      viewportWidth: 1280,
    });

    expect(trackPublicCta("hero_signup", "/")).toBe(true);
    expect(window.dataLayer?.at(-1)).toEqual(
      expect.objectContaining({ event: "select_content", content_id: "hero_signup" }),
    );
  });

  it("画面操作のイベントを現在のroute familyと一緒に送る", () => {
    expect(trackProductEvent({ kind: "shift_export", format: "pdf" }, "/shifts/recruitment_internal_id/export")).toBe(
      false,
    );
    expect(window.dataLayer).toEqual([]);

    initializeDocumentWebMeasurement({
      config: { ...config, webVitalsSampleRate: 0 },
      currentPathname: "/dashboard",
      initialDocumentPathname: "/dashboard",
      viewportWidth: 1280,
    });

    expect(trackProductEvent({ kind: "shift_export", format: "pdf" }, "/shifts/recruitment_internal_id/export")).toBe(
      true,
    );
    expect(window.dataLayer?.at(-1)).toEqual({
      event: "shift_export",
      app_environment: "preview",
      display_mode: "browser",
      format: "pdf",
      release_id: "release-1",
      route_area: "manager",
      route_family: "shift_export",
    });
  });

  it("管理者とスタッフの識別子を、それぞれの画面のイベントだけに付ける", () => {
    initializeDocumentWebMeasurement({
      config: { ...config, webVitalsSampleRate: 0 },
      currentPathname: "/dashboard",
      initialDocumentPathname: "/dashboard",
      viewportWidth: 1280,
    });
    setManagerMeasurementIdentity({ userId: "user_2abc" });
    setManagerMeasurementOrganization({ organizationId: "org123", organizationPlan: "pro" });
    setManagerMeasurementShop("shop456");
    setStaffMeasurementIdentity({ recruitmentId: "recruitment789" });

    trackProductEvent({ kind: "manage_action", target: "shift", action: "save" }, "/shifts/recruitment789/board");
    expect(window.dataLayer?.at(-1)).toMatchObject({
      event: "manage_action",
      user_id: "user_2abc",
      organization_id: "org123",
      shop_id: "shop456",
      organization_plan: "pro",
      recruitment_id: undefined,
      display_mode: "browser",
    });

    trackProductEvent({ kind: "staff_link_reissue" }, "/shifts/reissue");
    expect(window.dataLayer?.at(-1)).toMatchObject({ recruitment_id: "recruitment789", user_id: undefined });

    setManagerMeasurementIdentity(null);
    trackProductEvent({ kind: "feature_request_submit" }, "/dashboard");
    expect(window.dataLayer?.at(-1)).toMatchObject({ user_id: undefined, shop_id: undefined });
  });

  it.each([
    { error: new ConvexError("Not found"), surface: "toast", source: "server_business", code: "not_found" },
    { error: new ConvexError("提出期限を過ぎています"), surface: "toast", source: "server_business", code: "other" },
    {
      error: new Error("[CONVEX M(shiftBoard:save)] [Request ID: abc] Server Error"),
      surface: "toast",
      source: "server_unexpected",
      code: "none",
    },
    {
      error: new TypeError("Failed to fetch dynamically imported module: /assets/a.js"),
      surface: "screen",
      source: "chunk_load",
      code: "none",
    },
    { error: new TypeError("Failed to fetch"), surface: "toast", source: "network", code: "none" },
    { error: new Error("secret name"), surface: "screen", source: "render", code: "none" },
    { error: new Error("secret name"), surface: "toast", source: "client", code: "none" },
  ] as const)("画面に出たエラーを$sourceに分類し、messageを送らない", ({ error, surface, source, code }) => {
    initializeDocumentWebMeasurement({
      config: { ...config, webVitalsSampleRate: 0 },
      currentPathname: "/dashboard",
      initialDocumentPathname: "/dashboard",
      viewportWidth: 1280,
    });

    expect(trackAppError(surface, error)).toBe(true);
    expect(window.dataLayer?.at(-1)).toMatchObject({
      event: "app_error",
      error_surface: surface,
      error_source: source,
      error_code: code,
    });
    expect(JSON.stringify(window.dataLayer)).not.toContain("secret");
    expect(JSON.stringify(window.dataLayer)).not.toContain("Request ID");
  });

  it("表示までの時間はsampling対象documentで段階ごとに一度だけ送る", () => {
    initializeDocumentWebMeasurement(
      {
        config,
        currentPathname: "/dashboard",
        initialDocumentPathname: "/dashboard",
        viewportWidth: 1280,
      },
      { random: () => 0, reportVitals: async () => {} },
    );

    expect(trackAppTiming("clerk_loaded")).toBe(true);
    expect(trackAppTiming("clerk_loaded")).toBe(false);
    expect(window.dataLayer?.filter((event) => event.event === "app_timing")).toEqual([
      expect.objectContaining({ phase: "clerk_loaded", document_route_family: "dashboard" }),
    ]);

    resetWebMeasurementForTests();
    window.dataLayer = [];
    initializeDocumentWebMeasurement({
      config: { ...config, webVitalsSampleRate: 0 },
      currentPathname: "/dashboard",
      initialDocumentPathname: "/dashboard",
      viewportWidth: 1280,
    });
    expect(trackAppTiming("clerk_loaded")).toBe(false);
  });

  it("Web Vitalsのdocument routeはcallback時の現在routeへ変えない", async () => {
    let reporter: import("@/src/reportWebVitals").WebVitalsReporter = () => {};
    initializeDocumentWebMeasurement(
      {
        config,
        currentPathname: "/dashboard",
        initialDocumentPathname: "/dashboard",
        viewportWidth: 375,
      },
      {
        random: () => 0,
        reportVitals: async (nextReporter) => {
          reporter = nextReporter;
        },
      },
    );
    trackPageView("/staff/person_internal_id");
    reporter({
      name: "LCP",
      value: 1200,
      rating: "good",
      navigationType: "navigate",
      navigationId: 1,
      delta: 1200,
      id: "not-sent",
      entries: [],
    });
    await Promise.resolve();

    expect(window.dataLayer?.at(-1)).toEqual({
      event: "web_vital",
      app_environment: "preview",
      document_route_family: "dashboard",
      metric_name: "LCP",
      metric_value: 1200,
      metric_rating: "good",
      navigation_type: "navigate",
      release_id: "release-1",
      viewport_class: "mobile",
    });
  });

  it("停止時にruntimeとscriptを停止する", () => {
    initializeDocumentWebMeasurement({
      config: { ...config, webVitalsSampleRate: 0 },
      currentPathname: "/dashboard",
      initialDocumentPathname: "/dashboard",
      viewportWidth: 1280,
    });
    expect(hasActiveWebMeasurement()).toBe(true);

    stopDocumentWebMeasurement();
    expect(hasActiveWebMeasurement()).toBe(false);
    expect(document.head.querySelector('script[src*="googletagmanager"]')).toBeNull();
  });
});
