import { expect } from "bun:test";
import { gen, property, type Gen } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/bun";
import { sites } from "../src/sites";
import { stackLabels, type LabelRect } from "../src/ui/labels";

// Wherever the camera is (any pan, zoom or 90° rotation), the labels' anchors land somewhere on
// screen. So generate the anchors directly: one per island plus the volcano, on a coarse grid so
// they pile up often, with chip sizes from compact to wide.
const label: Gen<LabelRect> = gen.record({
  x: gen.int({ min: 0, max: 8 }).map((i) => i * 30),
  y: gen.int({ min: 0, max: 8 }).map((i) => i * 20),
  w: gen.int({ min: 2, max: 8 }).map((i) => i * 20),
  h: gen.int({ min: 20, max: 40 }),
});
const labels = gen.array(label, { minLength: 1, maxLength: sites.length + 1 });

const overlaps = (a: LabelRect, ay: number, b: LabelRect, by: number) =>
  a.x - a.w / 2 < b.x + b.w / 2 && b.x - b.w / 2 < a.x + a.w / 2 && ay - a.h < by && by - b.h < ay;

propTest(
  "stacked labels never overlap, only move up, and the front label stays put",
  property(labels, (items, cx) => {
    const off = stackLabels(items);
    cx.collect(off.some((o) => o < 0) ? "some stacked" : "none stacked");
    expect(off.length, "one-offset-per-label").toBe(items.length);
    for (const o of off) expect(o, "moves-up-only").toBeLessThanOrEqual(0);
    const front = Math.max(...items.map((it) => it.y));
    expect(off[items.findIndex((it) => it.y === front)], "front-label-stays").toBe(0);
    for (let i = 0; i < items.length; i++)
      for (let j = i + 1; j < items.length; j++)
        expect(
          overlaps(items[i]!, items[i]!.y + off[i]!, items[j]!, items[j]!.y + off[j]!),
          "no-overlap",
        ).toBe(false);
  }),
);
