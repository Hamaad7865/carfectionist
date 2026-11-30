import { describe, expect, it } from "vitest";
import { placePeek } from "./peek-placement";

const VIEW = { width: 1280, height: 800 };
const SIZE = { width: 300, height: 500 };
const link = (left: number, top: number) => ({ left, top, right: left + 60, bottom: top + 16 });

describe("placePeek", () => {
  it("sits to the right of the link when there is room", () => {
    const p = placePeek(link(400, 300), SIZE, VIEW);
    expect(p.left).toBe(472);
    expect(p.top).toBe(252);
    expect(p.originX).toBe(0); // grows out of the link on its left
  });

  it("flips to the left near the right edge", () => {
    const p = placePeek(link(1100, 300), SIZE, VIEW);
    expect(p.left).toBe(1100 - 12 - 300);
    expect(p.originX).toBe(300);
  });

  it("slides up so a long slip near the bottom stays on screen", () => {
    const p = placePeek(link(400, 760), SIZE, VIEW);
    expect(p.top).toBe(800 - 12 - 500);
    expect(p.originY).toBe(768 - p.top);
  });

  it("centres over the link on a narrow screen", () => {
    const p = placePeek(link(150, 100), SIZE, { width: 360, height: 700 });
    expect(p.left).toBe(30);
    expect(p.left + SIZE.width).toBeLessThanOrEqual(360 - 12);
  });
});
