import type { Project } from "@playwright/test";
const desktop = { viewport: { width: 1280, height: 900 } };
const selected = /E2E-(AUTH-001|CAT-003|CART-001|CART-002|ORD-001|ADMIN-003)\b/;
export const advancedProjects: Project[] = [
  {
    name: "last-unit",
    testMatch: "**/concurrency/*.spec.ts",
    grep: /CONC-ORD-001/,
    repeatEach: 5,
  },
  {
    name: "contention",
    testMatch: "**/concurrency/*.spec.ts",
    grepInvert: /CONC-ORD-001/,
  },
  { name: "recovery", testMatch: "**/recovery/*.spec.ts", use: desktop },
  { name: "boundary", testMatch: "**/boundary/*.spec.ts" },
  ...(["chromium", "firefox", "webkit"] as const).map((browserName) => ({
    name: "smoke-" + browserName,
    testMatch: "**/e2e/**/*.spec.ts",
    grep: selected,
    use: { browserName, ...desktop },
  })),
  ...[390, 360].map((width) => ({
    name: "mobile-" + width,
    testMatch: "**/mobile/*.spec.ts",
    use: {
      browserName: "chromium" as const,
      viewport: { width, height: 844 },
      isMobile: true,
      hasTouch: true,
    },
  })),
  {
    name: "accessibility",
    testMatch: "**/accessibility/*.spec.ts",
    use: desktop,
  },
  { name: "corrected", testMatch: "**/regression/*.spec.ts" },
];
