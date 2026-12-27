"use client";
// タコの行進（16 タイプが横に流れる。かざりなので読み上げない）。同じ並びを 2 回置いて切れ目なくつなぐ。
// 5 秒より長く動きつづけるので、止めるボタンを添える（§10.2。WCAG 2.2.2）。見出しの上のタコも一緒に止まる
import { useEffect, useState } from "react";
import { Octopus } from "@/components/Octopus";
import { TYPE_CODES } from "@/data/framework";

export function Parade() {
  const [still, setStill] = useState(false);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-still", still);
    return () => document.documentElement.removeAttribute("data-still");
  }, [still]);
  return (
    <div className="parade-wrap">
      <div className="parade" aria-hidden="true">
        <div className="parade-track">
          {[...TYPE_CODES, ...TYPE_CODES].map((code, i) => (
            <Octopus key={i} code={code} size={56} />
          ))}
        </div>
      </div>
      <button
        type="button"
        className="parade-toggle"
        aria-label={still ? "タコの動きを再開する" : "タコの動きを止める"}
        onClick={() => setStill(!still)}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path
            fill="currentColor"
            d={
              still
                ? "M3.5 1.6v8.8a.6.6 0 0 0 .9.5l7-4.4a.6.6 0 0 0 0-1l-7-4.4a.6.6 0 0 0-.9.5z"
                : "M2 1h3v10H2zM7 1h3v10H7z"
            }
          />
        </svg>
      </button>
    </div>
  );
}
