"use client";
// 結果発表の演出（仕様書 §4.11）。約 3 秒、飛ばせる。動きを減らす設定なら出さない。
import { useEffect, useState } from "react";
import { GROUPS, getType, groupOf, type TypeCode } from "../data/framework";
import { prefersReducedMotion } from "../lib/client";
import { Confetti } from "./Confetti";
import { Octopus } from "./Octopus";

const LETTERS = ["EI", "SN", "TF", "JP"];

// 0 集計中 → 1〜4 文字が 1 つずつ決まる → 5 タコとタイプ名 → 6 うすれて、下の結果へつながる
const TIMES = [650, 950, 1250, 1550, 1900, 3000];
const NAME = 5;
const LEAVE = 6;
// globals.css の .reveal.leaving の長さと合わせる
const LEAVE_MS = 240;

export function Reveal({
  code,
  n,
  onEnd,
}: {
  code: TypeCode;
  n: number;
  onEnd: () => void;
}) {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    if (prefersReducedMotion()) {
      onEnd();
      return;
    }
    const ids = TIMES.map((t, i) => setTimeout(() => setPhase(i + 1), t));
    ids.push(setTimeout(onEnd, TIMES[TIMES.length - 1] + LEAVE_MS));
    return () => ids.forEach(clearTimeout);
  }, [onEnd]);

  const group = GROUPS[groupOf(code)];
  const named = phase >= NAME;
  return (
    <div
      className={`reveal${phase >= LEAVE ? " leaving" : ""}`}
      style={{ ["--gc" as string]: group.color }}
      role="dialog"
      aria-label="結果発表"
    >
      <button type="button" className="skip" onClick={onEnd} autoFocus>
        とばす
      </button>
      {named && <div className="burst" />}
      {/* タコの場所は最初からとっておく（出てきたときに文字がずれないように） */}
      <div className="reveal-tako">
        {named && (
          <>
            <Confetti />
            <Octopus code={code} size={156} />
          </>
        )}
      </div>
      <p className="reveal-lead" key={phase === 0 ? "count" : "lead"}>
        {phase === 0 ? `${n} 人の答えを集計中…` : "あなたは周りから見ると…"}
      </p>
      <div className="slots">
        {LETTERS.map((pair, i) => (
          <div key={pair} className={`slot${phase > i ? " set" : ""}`}>
            {phase > i ? (
              <b>{code[i]}</b>
            ) : (
              // 2 つの文字が縦に流れる帯（かざり）。同じ並びを 2 回置いて切れ目なくつなぐ
              <span
                className="reel"
                aria-hidden="true"
                style={{ animationDelay: `${i * -60}ms` }}
              >
                {[...pair, ...pair].map((c, k) => (
                  <span key={k}>{c}</span>
                ))}
              </span>
            )}
          </div>
        ))}
      </div>
      <p className="reveal-name" role="status">
        {named && <span>{getType(code).name}</span>}
      </p>
    </div>
  );
}
