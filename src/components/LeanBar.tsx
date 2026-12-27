"use client";
// 軸の帯の塗りとつまみ（§7.3・§4.15）。塗りとつまみは、画面に入ると真ん中（半々）から寄った側へのびる。
// 幅や位置ではなく transform で動かすので、動いているあいだも画面の並べ直しが起きない
import { useEffect, useRef, useState } from "react";
import { leanFill, leanPosition } from "../lib/compare";
import type { AxisResult } from "../lib/scoring";

type Point = Pick<AxisResult, "axis" | "pole" | "percent" | "tie">;

export function LeanBar({
  point,
  label,
  self = false,
  knob,
}: {
  point: Point;
  label: string;
  self?: boolean;
  // つまみの代わりに置くもの（タコ）
  knob?: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // 画面に入ったか。入る少し手前で印を付け、のびる動きを 1 回だけ流す（globals.css の .bar.go）
  const [go, setGo] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        setGo(true);
        io.disconnect();
      },
      { rootMargin: "0px 0px 24px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const fill = leanFill(point);
  // 塗りは帯と同じ幅の板。左の極なら右へ余ったぶんを左に、右の極なら右にずらして、割合のぶんだけ見せる
  const fromLeft = fill.left === 0;
  const shift = fromLeft ? fill.width - 100 : fill.left;
  return (
    <div
      ref={ref}
      className={`bar${self ? " self" : ""}${go ? " go" : ""}`}
      role="img"
      aria-label={label}
    >
      {/* ど真ん中なら、どちらの側にも色を付けない（片方に寄って見えないように） */}
      {!point.tie && (
        <div className="fill-clip">
          <div
            className="fill"
            style={{
              ["--from" as string]: fromLeft ? "-50%" : "50%",
              transform: `translateX(${shift}%)`,
            }}
          />
        </div>
      )}
      <div
        className="knob-run"
        style={{ transform: `translateX(${leanPosition(point)}%)` }}
      >
        <div className={`knob${knob ? " tako" : ""}`}>{knob}</div>
      </div>
    </div>
  );
}
