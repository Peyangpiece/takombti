"use client";
// くわしい分析の売り場の集計（仕様書 §4.11）
import { useState } from "react";
import type { OfferCounts, OfferSummary } from "@/lib/offerStats";

type Range = "week" | "month" | "all";
const RANGES: [Range, string][] = [
  ["week", "最近 7 日"],
  ["month", "最近 30 日"],
  ["all", "すべて"],
];
const STEPS: [keyof OfferCounts, string][] = [
  ["viewed", "案内が画面に入った"],
  ["detail", "中身の説明を見た"],
  ["checkout", "支払いのページを開いた"],
  ["canceled", "支払わずに戻った"],
  ["paid", "支払った"],
  ["closed", "「今回は閉じる」を押した"],
];

export function OffersCard({
  offers,
}: {
  offers: Record<Range, OfferSummary> | null;
}) {
  const [range, setRange] = useState<Range>("all");
  if (!offers) return null;
  const s = offers[range];
  const cols: [string, OfferCounts][] = [
    ["全体", s.all],
    ["自分でも答えた", s.withSelf],
    ["3〜4 人", s.bands["3-4"]],
    ["5〜9 人", s.bands["5-9"]],
    ["10 人〜", s.bands["10+"]],
  ];
  return (
    <section className="card stack">
      <b>くわしい分析の売り場</b>
      <div className="btn-row">
        {RANGES.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`btn ${range === id ? "" : "secondary"} small`}
            onClick={() => setRange(id)}
            aria-pressed={range === id}
          >
            {label}
          </button>
        ))}
      </div>
      <div style={{ overflowX: "auto" }}>
        <table className="visit-table">
          <thead>
            <tr>
              <th></th>
              {cols.map(([label]) => (
                <th key={label}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {STEPS.map(([key, label]) => (
              <tr key={key}>
                <th>{label}</th>
                {cols.map(([col, c]) => (
                  <td key={col}>{c[key]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="muted small" style={{ margin: 0, paddingLeft: 20 }}>
        <li>
          売上：{s.sales.count} 件・{s.sales.total.toLocaleString("ja-JP")}{" "}
          円（うち 18 歳未満 {s.sales.minors} 件。返金・取り消し{" "}
          {s.sales.refunded} 件は含みません）
        </li>
        <li>
          読んでよかった？：よかった {s.feedback.good}・ふつう {s.feedback.ok}
          ・いまいち {s.feedback.bad}
        </li>
      </ul>
      <p className="muted small">
        1 つの診断を 1
        件と数えます。期間は、はじめに記録した日で分けます（売上は支払った日）。案内が画面に入った診断が
        300 件か、公開から 90 日の早いほうまでは、売り場を変えずに待ちます。300
        件で 0 件なら入口を文字 1 行に縮め、1〜2 件なら 600 件まで待ち、3
        件以上なら続けます。文字 1
        行の入口から中身を見た診断は、「画面に入った」には入りません。
      </p>
    </section>
  );
}
