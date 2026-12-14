import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => cleanup());

// jsdom lacks these browser APIs
if (!window.matchMedia) {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {},
    addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
}
class RO { observe() {} unobserve() {} disconnect() {} }
(globalThis as unknown as { ResizeObserver: typeof RO }).ResizeObserver ??= RO;
(globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver ??= class {
  observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
};
Element.prototype.scrollIntoView ??= function () {};

// jsdom has no layout engine; Range geometry is only used to position the selection popover.
Range.prototype.getBoundingClientRect ??= () => ({ top: 100, left: 100, bottom: 120, right: 200, width: 100, height: 20, x: 100, y: 100, toJSON() {} }) as DOMRect;
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
