// 軸の帯（LeanBar）の塗りとつまみが、割合どおりの位置に出るか（§7.3）。
// 塗りは帯と同じ幅の板を横にずらして見せるので、ずらす量を確かめる
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LeanBar } from "../src/components/LeanBar";

type Point = Parameters<typeof LeanBar>[0]["point"];
const shifts = (point: Point) => {
  const html = renderToStaticMarkup(
    createElement(LeanBar, { point, label: "x" }),
  );
  return [...html.matchAll(/translateX\((-?[\d.]+)%\)/g)].map((m) =>
    Number(m[1]),
  );
};

describe("LeanBar", () => {
  it("左の極：左端から割合のぶんだけ見え、つまみはその先", () => {
    // 板の右端が 100 − 28 = 72% の位置
    expect(shifts({ axis: "A1", pole: "E", percent: 72, tie: false })).toEqual([
      -28, 72,
    ]);
  });
  it("右の極：右端から割合のぶんだけ見え、つまみはその先", () => {
    // 板の左端が 28% の位置
    expect(shifts({ axis: "A1", pole: "I", percent: 72, tie: false })).toEqual([
      28, 28,
    ]);
  });
  it("満場一致なら、帯がいっぱいになる", () => {
    expect(shifts({ axis: "A1", pole: "E", percent: 100, tie: false })).toEqual(
      [0, 100],
    );
    expect(shifts({ axis: "A1", pole: "I", percent: 100, tie: false })).toEqual(
      [0, 0],
    );
  });
  it("ど真ん中なら塗らず、つまみだけを真ん中に置く", () => {
    expect(shifts({ axis: "A1", pole: "I", percent: 50, tie: true })).toEqual([
      50,
    ]);
  });
});
