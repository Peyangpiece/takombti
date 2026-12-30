"use client";
// 結果の中身（仕様書 §4.11）。作った人の結果の画面と、公開した「くわしい結果」のページ（§4.12）で共用する。
// 作った人だけに見せるもの（シェア・購入の案内・削除など）は、呼ぶ側から差し込む
import dynamic from "next/dynamic";
// くわしい分析は、買った診断だけが使うので、その画面の JS を分けて読む
const DetailedAnalysis = dynamic(
  () => import("@/components/DetailedAnalysis").then((m) => m.DetailedAnalysis),
  { ssr: false },
);
import { Meters } from "@/components/Meters";
import { Octopus } from "@/components/Octopus";
import { Rich } from "@/components/Rich";
import { TypeCard } from "@/components/TypeCard";
import { getType, matchesOf } from "@/data/framework";
import { paragraphs } from "@/lib/prose";
import { scrollToId } from "@/lib/client";
import { isLoose, visibleInsights, weakAxes } from "@/lib/scoring";
import type { SharedDetail } from "@/lib/surveys";
import {
  describeInsight,
  describeRelations,
  describeSelfAxis,
  describeTopBehavior,
  fewDataMessage,
  selfSummaryLabel,
} from "@/lib/describe";

export function ResultView({
  view,
  hostKey = null,
  selfHref = null,
  askFeedback = false,
  canShare = false,
  underCard,
  sideEnd,
  raiseLink,
  offer,
  children,
}: {
  view: SharedDetail;
  // 作った人の画面だけ。公開したページでは null
  hostKey?: string | null;
  selfHref?: string | null;
  askFeedback?: boolean;
  canShare?: boolean;
  underCard?: React.ReactNode;
  sideEnd?: React.ReactNode;
  raiseLink?: React.ReactNode;
  offer?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const { result } = view;
  const type = getType(result.type);
  const { easy, spark } = matchesOf(result.type);
  const relations = describeRelations(result);
  const top = view.topBehaviors;
  // 人数が少なく、匿名性の決まりで問ごとの分析を出せないことがあると伝える（§4.11）
  const fewData = fewDataMessage(
    result.n,
    result.insights,
    top,
    relations !== null,
  );
  // うなずいた行動の一覧に出す問は、「データでわかる、周りからの見え方」の D5 から外す（同じ行動を 2 回出さない。§7.5）
  const insights = visibleInsights(result.insights, top);

  return (
    <>
      {/* パソコンでは 2 列：左にタイプと 4 つの軸（スクロールしても残す）、右にくわしい中身 */}
      <div className="result-grid">
        <div className={`result-side stack${result.self ? " tall" : ""}`}>
          <TypeCard
            code={result.type}
            ties={result.axes.map((a) => a.tie)}
            weak={weakAxes(result.axes)}
            loose={isLoose(result.axes)}
            lead={`${view.nickname}は友達 ${result.n} 人から見ると`}
          />
          {underCard}
          {/* 長いページなので、見たいところへ飛べる帯を置く（スマホだけ。URL の # は書きかえない。§8.2） */}
          <nav className="jump-nav" aria-label="結果のもくじ">
            {(
              [
                ["sec-axes", "4 つの軸"],
                ...(insights.length > 0 || (top && top.length > 0)
                  ? [["sec-data", "友達の答え"]]
                  : []),
                ...(view.analysis ? [["sec-deep", "くわしい分析"]] : []),
                ["sec-type", "どう見られやすい？"],
                ["sec-strengths", "強み"],
                ["sec-match", "相性"],
              ] as [string, string][]
            ).map(([id, label]) => (
              <button key={id} type="button" onClick={() => scrollToId(id)}>
                {label}
              </button>
            ))}
          </nav>

          {/* 自分で答えた人は、4 つの軸を「周りと自分の比較」にまとめる（同じ帯を 2 回見せない） */}
          {result.self ? (
            <section id="sec-axes" className="card stack">
              <h2 className="section-title">周りと自分の比較</h2>
              {/* ど真ん中の軸があると 4 文字が決まらないので、そのときは出さない */}
              {!result.self.axes.some((a) => a.tie) && (
                <p>
                  自分で思うタイプ：<b>{getType(result.self.type).name}</b>（
                  {result.self.type}）
                </p>
              )}
              {selfSummaryLabel(result.self, result.axes) && (
                <p>
                  <span className="badge">
                    {selfSummaryLabel(result.self, result.axes)}
                  </span>
                </p>
              )}
              <Meters
                axes={result.axes}
                self={result.self.axes}
                spreads={view.spreads}
                mascot={result.type}
              />
              <ul className="list-plain">
                {result.self.axes.map((s, i) => (
                  <li key={s.axis} className="insight">
                    <span>
                      <Rich
                        text={describeSelfAxis(
                          s,
                          result.axes[i].pole,
                          result.axes[i].percent,
                          result.axes[i].tie,
                        )}
                      />
                    </span>
                  </li>
                ))}
              </ul>
              {/* 結果を見たあとに答えた自己回答は、結果に引きずられているかもしれないので、そう添える（§4.4・§7.6） */}
              {view.selfAfterResult && (
                <p className="muted small">
                  自分の答えは、結果を見たあとのものです
                </p>
              )}
              {selfHref && (
                <a href={selfHref} className="small">
                  自分の答えを直す
                </a>
              )}
            </section>
          ) : (
            <section id="sec-axes" className="card stack">
              <h2 className="section-title">4 つの軸</h2>
              <Meters
                axes={result.axes}
                spreads={view.spreads}
                mascot={result.type}
              />
              {/* 結果が出たあとでも自己回答はできる（§4.4）。答えると、ここが「周りと自分の比較」になる */}
              {selfHref && (
                <div className="stack-tight">
                  <a href={selfHref} className="btn secondary">
                    自分でも答える
                  </a>
                  <p className="muted small center">
                    自分の見方と、周りの見方のちがいが分かります
                  </p>
                </div>
              )}
            </section>
          )}
          {sideEnd}
        </div>
        <div className="result-main stack">
          {/* 友達の答えから計算した部分を先に、タイプごとに決まった文をそのあとに置く（§4.11） */}
          {insights.length > 0 && (
            <details id="sec-data" className="card" open>
              <summary>
                <GuideTitle tako="INTP">
                  データでわかる、周りからの見え方
                </GuideTitle>
              </summary>
              <div>
                <ul className="list-plain insight-cards">
                  {insights.map((ins, i) => (
                    <li key={i}>
                      <Rich
                        text={
                          describeInsight(
                            ins,
                            result.algorithmVersion,
                            result.axes,
                          ).text
                        }
                      />
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          )}

          {/* 友達の答えから選んだ、多くの友達が「そう思う」と答えた行動（§4.11・§7.5）。1 つもなければ出さない */}
          {top && top.length > 0 && (
            <details
              id={insights.length > 0 ? undefined : "sec-data"}
              className="card"
              open
            >
              <summary>
                <GuideTitle tako="ENFJ">友達の多くがうなずいた行動</GuideTitle>
              </summary>
              <div className="stack">
                <ul className="list-plain agree-list">
                  {top.map((b) => {
                    const line = describeTopBehavior(b, result.n, result.axes);
                    return (
                      <li key={b.no}>
                        <div className="agree-head">
                          <b>{b.summary}</b>
                          {/* 何人中何人かは、下の文でも言う（数字と帯はその見た目。読み上げは文で足りる） */}
                          <span className="agree-num" aria-hidden="true">
                            {b.agree}
                            <small> / {b.answered} 人</small>
                          </span>
                        </div>
                        <div className="agree-bar" aria-hidden="true">
                          <div
                            style={{
                              width: `${(b.agree / b.answered) * 100}%`,
                            }}
                          />
                        </div>
                        <p className="small muted" style={{ marginTop: 6 }}>
                          {line.count}
                        </p>
                        {line.note && (
                          <p className="small muted">
                            <Rich text={line.note} />
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <details className="fine-print">
                  <summary>数え方</summary>
                  <p>
                    3 分の 2
                    以上の人が「そう思う」の側を選んだ行動を、割合の高い順に 3
                    つまで出しています。「わからない」と答えた人と、その質問が出なかった人は、人数に入れていません。
                  </p>
                </details>
              </div>
            </details>
          )}

          {fewData && (
            <section className="card stack-tight">
              <p className="small">{fewData}</p>
              {raiseLink}
            </section>
          )}

          {offer}
          {view.analysis && view.reading && (
            <DetailedAnalysis
              hostKey={hostKey}
              nickname={view.nickname}
              code={result.type}
              n={result.n}
              axes={result.axes}
              spreads={view.spreads}
              analysis={view.analysis}
              reading={view.reading}
              selfHref={selfHref}
              askFeedback={askFeedback}
              canShare={canShare}
            />
          )}

          {relations && (
            <details className="card">
              <summary>
                <GuideTitle tako="ESFJ">関係ごとの見え方</GuideTitle>
              </summary>
              <div className="stack">
                <p>
                  <Rich text={relations} />
                </p>
                <p className="muted small">
                  同じ関係を選んだ人が 3 人以上いるものだけを出しています。
                </p>
              </div>
            </details>
          )}

          <section id="sec-type" className="card stack">
            {/* ここはタイプごとに決まった文。友達の答えから計算した部分（「データでわかる、周りからの見え方」）と分ける */}
            <h2 className="section-title with-tako">
              <Octopus code={result.type} size={44} />
              <span>{type.name}タイプは、こう見られやすい</span>
            </h2>
            {/* 長い 1 段落にせず、2 文ずつの短い段落に分けて出す（文は変えない） */}
            <div className="prose">
              {paragraphs(type.friendView).map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
            <p className="muted small">{type.name}タイプのあるある</p>
            <div className="aruaru" aria-label={`${type.name}タイプのあるある`}>
              {type.aruaru.map((a) => (
                <span key={a}>#{a}</span>
              ))}
            </div>
            <p className="muted small">
              ここは、{type.name}
              タイプに共通の読み物です。友達がこう答えたわけではありません。
            </p>
          </section>

          <section id="sec-strengths" className="card stack">
            <GuideTitle tako="ENTJ" as="h2">
              周りから見た強み
            </GuideTitle>
            <ul className="list-plain strengths">
              {type.strengths.map((s) => (
                <li key={s.title}>
                  <b className="text-group">{s.title}</b>
                  <p>{s.text}</p>
                </li>
              ))}
            </ul>
          </section>

          <section className="card stack">
            <GuideTitle tako="ISFJ" as="h2">
              気をつけたいところ
            </GuideTitle>
            <p className="muted small">周りには、こう映ることもあります。</p>
            <ul className="list-plain cares">
              {type.cautions.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </section>

          <details id="sec-match" className="card" open>
            <summary>
              <GuideTitle tako="INFJ">おまけ：相性のいいタイプ</GuideTitle>
            </summary>
            <div className="stack">
              <div className="match">
                {[
                  ["一緒にいるとラク", easy],
                  ["刺激をくれる", spark],
                ].map(([label, code]) => (
                  <div key={label}>
                    <p className="small muted">{label}</p>
                    <Octopus code={code} size={64} />
                    <p style={{ fontWeight: 900 }}>{code}</p>
                    <p className="small" style={{ fontWeight: 700 }}>
                      {getType(code as typeof easy).name}
                    </p>
                  </div>
                ))}
              </div>
              <p className="muted small">
                遊びとして決めた組み合わせです。相性に正解はありません。
              </p>
            </div>
          </details>

          {children}
        </div>
      </div>
    </>
  );
}

// 見出しの横に、案内役のタコを置く（かざり。読み上げない）。
// たためるカードの見出し（summary）の中では文字だけのまとまり、ふつうのカードでは見出し（h2）にする
export function GuideTitle({
  tako,
  as = "span",
  children,
}: {
  tako: string;
  as?: "span" | "h2";
  children: React.ReactNode;
}) {
  const Tag = as;
  return (
    <Tag className="section-title with-tako">
      <Octopus code={tako} size={40} />
      <span>{children}</span>
    </Tag>
  );
}
