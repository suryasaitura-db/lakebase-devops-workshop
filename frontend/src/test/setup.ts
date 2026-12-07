import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { MotionGlobalConfig } from "framer-motion";
import { afterEach, beforeEach } from "vitest";
import { resetMocks } from "../mocks";

// Animations complete instantly in tests (AnimatePresence exits, route cross-fades).
MotionGlobalConfig.skipAnimations = true;

// jsdom gaps that framer-motion, recharts' ResponsiveContainer and the shell touch.
if (!window.matchMedia) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent: () => false,
    }),
  });
}
class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
const g = globalThis as unknown as Record<string, unknown>;
g.ResizeObserver = g.ResizeObserver ?? NoopObserver;
g.IntersectionObserver = g.IntersectionObserver ?? NoopObserver;
Element.prototype.scrollTo = Element.prototype.scrollTo ?? function () {};
Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? function () {};

beforeEach(() => {
  try {
    localStorage.clear();
  } catch {
    /* ignore */
  }
  resetMocks();
  document.documentElement.className = "dark";
});

afterEach(() => {
  cleanup();
});
