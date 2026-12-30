"use client";
// 購入で開く「くわしい分析」（仕様書 §4.11）。その人の友達の答えから作った部分を先に、タイプ共通の読み物は付録として後に置く：
// 自分の見方と友達の見方（分かれた質問・ジョハリの窓）→ 4 つの軸の読み解き → 答えの集まり方 → 付録。だれが何と答えたかは出さない
import { useEffect, useState } from "react";
import type { DetailedAnalysis as Analysis, QuestionStat } from "@/lib/premium";
import { AXES, POLE_LABEL, getType, type TypeCode } from "@/data/framework";
import type { DeepReading } from "@/lib/deepAnalysis";
import { DotPlot } from "./DotPlot";
import { Octopus } from "./Octopus";
import { scrollToId } from "@/lib/client";
import { OPENED_KEY, sendOfferEvent } from "./OfferCard";
import type { AxisResult, Spread } from "@/lib/scoring";

function Bar({ s }: { s: QuestionStat }) {
  const pct = (v: number) => `${(v / s.answered) * 100}%`;
  return (
    <div className="analysis-bar" aria-hidden="true">
      <span style={{ width: pct(s.agree), background: "var(--gc)" }} />
      <span style={{ width: pct(s.neutral), background: "var(--line)" }} />
      <span
        style={{ width: pct(s.disagree), background: "var(--muted, #999)" }}
      />
    </div>
  );
}

function Row({ s }: { s: QuestionStat }) {
  return (
    <li className="stack" style={{ gap: 4 }}>
      <span>『{s.summary}』</span>
      <Bar s={s} />
      <span className="muted small">
        {s.answered} 人のうち そう思う {s.agree} 人・どちらとも {s.neutral}{" "}
        人・ちがう {s.disagree} 人
        {s.self !== null ? `（自分の答え：${s.self}／7）` : ""}
      </span>
    </li>
  );
}

function Legend() {
  const dot = (color: string) => (
    <span className="legend-dot" style={{ background: color }} />
  );
  return (
    <p className="muted small legend">
      {dot("var(--gc)")}そう思う（5〜7）{dot("var(--line)")}どちらとも（4）
      {dot("var(--muted, #999)")}ちがう（1〜3）
    </p>
  );
}

function axisLabel(axis: string): string {
  const def = AXES.find((a) => a.axis === axis)!;
  return `${POLE_LABEL[def.left].name} / ${POLE_LABEL[def.right].name}`;
}

const quote = (list: string[]) => list.map((s) => `『${s}』`).join("と");

// 盲点の窓の言い方。問いの受け取られ方（§3.2 の tone）で変える。気にしやすい行動を「長所」とは言わない
function blindText(j: NonNullable<DeepReading["johari"]>): string {
  const head = `${quote(j.blind)}。自分で思っているより、周りにはそう見えているようです。`;
  if (j.blindTone === "positive")
    return `${head}思いがけない長所かもしれません。`;
  if (j.blindTone === "negative")
    return `${head}自分では気づきにくいくせとして、周りの目には映っているのかもしれません。責めるためのものではなく、知っておくと役に立つ見え方です。`;
  return head;
}

export function DetailedAnalysis({
  hostKey,
  nickname,
  code,
  n,
  axes,
  spreads,
  analysis,
  reading,
  selfHref = null,
  askFeedback = false,
  canShare = true,
}: {
  // 公開した「くわしい結果」のページ（§4.12）では null
  hostKey: string | null;
  nickname: string;
  code: TypeCode;
  n: number;
  axes: AxisResult[];
  spreads: (Spread | null)[] | null;
  analysis: Analysis;
  // サーバーで組み立てた読み物（surveys.ts getHost）
  reading: DeepReading;
  // 自己回答の画面へのリンク（自己回答ができる診断だけ。§4.4）
  selfHref?: string | null;
  // 「読んでよかった？」を聞くか
  askFeedback?: boolean;
  canShare?: boolean;
}) {
  const byNo = new Map(analysis.questions.map((q) => [q.no, q]));
  const pick = (nos: number[]) =>
    nos.map((no) => byNo.get(no)).filter((q): q is QuestionStat => Boolean(q));
  const split = analysis.split;
  const diverged = pick(analysis.diverged);
  const toc = [
    { id: "diff", title: "自分の見方と、友達の見方" },
    { id: "yours", title: "4 つの軸の読み解き" },
    { id: "data", title: "友達の答えの集まり方" },
    { id: "appendix", title: "付録：タイプに共通の読み物" },
  ];
  // 支払いのあと、はじめて開いたときは「開きました」と知らせて、ちがいの先頭へ移る
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (hostKey === null) return;
    try {
      if (window.sessionStorage.getItem(OPENED_KEY) !== "1") return;
      window.sessionStorage.removeItem(OPENED_KEY);
    } catch {
      return;
    }
    // 端末に覚えた印は、画面に出てからでないと読めない
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpened(true);
    const t = setTimeout(() => scrollToId("sec-deep"), 100);
    return () => clearTimeout(t);
  }, [hostKey]);
  const type = getType(code);

  return (
    <section id="sec-deep" className="card stack deep-analysis">
      {opened && (
        <p className="notice" role="status">
          くわしい分析が開きました。ありがとうございます。
        </p>
      )}
      <h2 className="section-title">くわしい分析</h2>
      <div className="deep-lead">
        <Octopus code={code} size={64} />
        <p className="small">
          友達 {n}
          人の答えから組み立てた、
          {hostKey === null ? `${nickname}の` : "あなただけの"}
          読み解きです。最後に、付録として
          {type.name}（{code}）タイプに共通の読み物があります。
        </p>
      </div>
      <nav aria-label="くわしい分析の目次" className="deep-toc">
        <b className="small">目次</b>
        <ol className="small">
          {toc.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="link-btn"
                onClick={() => scrollToId(`deep-${c.id}`)}
              >
                {c.title}
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <Chapter no={1} id="diff" title="自分の見方と、友達の見方">
        {reading.johari && (
          <>
            <h4>見方が分かれた質問</h4>
            <p className="small">
              自分は「そう思う」で友達の過半数は「ちがう」、またはその逆だった質問です。
            </p>
            {diverged.length > 0 ? (
              <>
                <Legend />
                <ul className="stack list-plain">
                  {diverged.map((s) => (
                    <Row key={s.no} s={s} />
                  ))}
                </ul>
              </>
            ) : (
              <p>はっきり分かれた質問は、今回はありませんでした。</p>
            )}
          </>
        )}
        <h4>ジョハリの窓で見ると</h4>
        <p className="small">
          「ジョハリの窓」は、自分のことを「自分が知っているか」「周りが知っているか」で
          4
          つの窓に分けて考える図です（自己理解やコミュニケーションの説明によく使われます）。
        </p>
        {reading.johari ? (
          <>
            <p className="small">
              自分の答えと友達の答えを比べると、次のようになりました。
            </p>
            <ul className="deep-list johari">
              <li className="open">
                <b>開放の窓</b>
                <span className="deep-sub">
                  自分も周りも「そう」と思っている
                </span>
                <p>
                  {reading.johari.open.length > 0
                    ? `${quote(reading.johari.open)}。自分の見方と周りの見方がはっきり重なっている、あなたらしいところです。`
                    : "今回は、はっきり重なった質問はありませんでした。"}
                </p>
              </li>
              <li className="blind">
                <b>盲点の窓</b>
                <span className="deep-sub">
                  周りは「そう」と思っているのに、自分では気づいていない
                </span>
                <p>
                  {reading.johari.blind.length > 0
                    ? blindText(reading.johari)
                    : "今回は、大きなずれはありませんでした。自分の見え方を、よくつかめているようです。"}
                </p>
              </li>
              <li className="secret">
                <b>秘密の窓</b>
                <span className="deep-sub">
                  自分では「そう」と思っているのに、周りの多くは「わからない」と答えた
                </span>
                <p>
                  {reading.johari.hidden.length > 0
                    ? `${quote(reading.johari.hidden)}。周りには、まだあまり見せていない面のようです。言葉や行動で少し見せると、周りの見え方も変わっていくかもしれません。`
                    : "今回は、周りの多くが「わからない」と答えた質問はありませんでした。"}
                </p>
              </li>
            </ul>
          </>
        ) : (
          <div className="stack">
            <p className="muted small">
              この診断には自分の答えがないため、自分と友達の見方をくらべられませんでした。
              {selfHref &&
                "自分の答えは、結果が出たあとでも入れられます。答えると、ここでも読み解けます。"}
            </p>
            {selfHref && (
              <a href={selfHref} className="btn secondary">
                自分でも答えてみる
              </a>
            )}
          </div>
        )}
      </Chapter>

      <Chapter no={2} id="yours" title="4 つの軸の読み解き">
        <h4>4 つの軸の出方</h4>
        <ul className="deep-list tinted">
          {reading.axes.map((a) => (
            <li key={a.label}>
              <b>{a.label}</b>
              <p>{a.text}</p>
            </li>
          ))}
        </ul>
        {/* 友達が 10 人以上のときだけ、1 人ずつの見え方を点で見せる */}
        {analysis.dots && (
          <>
            <h4>友達 1 人ずつの見え方</h4>
            <DotPlot dots={analysis.dots} axes={axes} spreads={spreads} n={n} />
          </>
        )}
        {reading.view.length > 0 && (
          <>
            <h4>友達の答えから</h4>
            <div className="deep-quote">
              {reading.view.map((t) => (
                <p key={t}>{t}</p>
              ))}
            </div>
          </>
        )}
      </Chapter>

      <Chapter no={3} id="data" title="友達の答えの集まり方">
        <p className="muted small">
          1 人ずつの答えは、ここでも表示しません（3
          人以上が答えた質問だけ出します。人数をふやして出し直したときは、1〜2
          人しか増えていない質問は出しません）。
        </p>
        <Legend />
        <h3 className="small">みんなの意見がそろった質問</h3>
        <ul className="stack" style={{ listStyle: "none", padding: 0 }}>
          {pick(analysis.agreed).map((s) => (
            <Row key={s.no} s={s} />
          ))}
        </ul>
        {split.length > 0 && (
          <>
            <h3 className="small">意見が分かれた質問</h3>
            <ul className="stack" style={{ listStyle: "none", padding: 0 }}>
              {pick(split).map((s) => (
                <Row key={s.no} s={s} />
              ))}
            </ul>
          </>
        )}
        <details>
          <summary>すべての質問（{analysis.questions.length} 問）</summary>
          <div className="stack">
            {AXES.map((a) => {
              const list = analysis.questions.filter((q) => q.axis === a.axis);
              if (list.length === 0) return null;
              return (
                <div key={a.axis} className="stack" style={{ marginTop: 12 }}>
                  <b className="small">{axisLabel(a.axis)}</b>
                  <ul
                    className="stack"
                    style={{ listStyle: "none", padding: 0 }}
                  >
                    {list.map((s) => (
                      <Row key={s.no} s={s} />
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </details>
      </Chapter>

      {askFeedback && hostKey !== null && (
        <FeedbackCard hostKey={hostKey} canShare={canShare} />
      )}

      <section id="deep-appendix" className="stack">
        <h3 className="deep-title">付録：{type.name}タイプに共通の読み物</h3>
        <p className="muted small">
          タイプごとに決まった読み物です。友達がこう答えたわけではありません。
        </p>
        {reading.caveat && <p className="muted small">{reading.caveat}</p>}
        {reading.chapters.map((c) => (
          <Chapter key={c.id} id={c.id} title={c.title}>
            {c.items ? (
              <ul
                className={`deep-list ${c.id === "weaknesses" ? "care" : "good"}`}
              >
                {c.items.map((it) => (
                  <li key={it.title}>
                    <b>{it.title}</b>
                    <p>{it.text}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <Paras text={c.text ?? ""} />
            )}
            {c.id === "career" && (
              <p className="muted small">
                分野や仕事の例は、遊びとして楽しむためのものです。向き不向きや進路を決めるものではありません。
              </p>
            )}
            {c.id === "stress" && (
              <p className="muted small">
                つらい気持ちが続くときは、ひとりで抱えこまず、身近な大人や信頼できる人、相談窓口に話してみてください。
              </p>
            )}
          </Chapter>
        ))}
      </section>
      <p className="muted small">
        この読み物は、友達の答えから見えた傾向をもとに、周りからの見え方をまとめた娯楽のためのもので、あなたの能力や価値を決めるものではありません。
      </p>
    </section>
  );
}

// 読んだあとに 1 問だけ聞く。答えたら、友達へのシェアにつなぐ（§4.11）
function FeedbackCard({
  hostKey,
  canShare,
}: {
  hostKey: string;
  canShare: boolean;
}) {
  const [done, setDone] = useState(false);
  if (done)
    return (
      <div className="stack-tight" role="status">
        <p>答えてくれてありがとう。</p>
        {canShare && (
          <button
            type="button"
            className="btn secondary"
            onClick={() => scrollToId("share")}
          >
            結果をシェアして「あなたも友達に聞いてみて」と伝える
          </button>
        )}
      </div>
    );
  return (
    <div className="stack-tight" role="group" aria-label="読んでよかった？">
      <b>読んでよかった？</b>
      <div className="btn-row">
        {(
          [
            ["good", "よかった"],
            ["ok", "ふつう"],
            ["bad", "いまいち"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className="btn secondary small"
            onClick={() => {
              setDone(true);
              void sendOfferEvent(hostKey, "feedback", value);
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

// 改行（\n）で段落に分ける。改行のない長い文は、読みやすいよう、文の切れ目でおよそ 120 字ごとに分ける
function paragraphs(text: string): string[] {
  const parts = text.split("\n").filter((t) => t.trim());
  if (parts.length > 1) return parts;
  const sentences = text.match(/[^。]+。?/g) ?? [text];
  const out: string[] = [];
  let cur = "";
  for (const sen of sentences) {
    cur += sen;
    if (cur.length >= 120) {
      out.push(cur);
      cur = "";
    }
  }
  if (cur) {
    // 短すぎる最後の段落は、前の段落につなげる
    if (out.length > 0 && cur.length < 40) out[out.length - 1] += cur;
    else out.push(cur);
  }
  return out;
}

function Paras({ text }: { text: string }) {
  return (
    <>
      {paragraphs(text).map((t, i) => (
        <p key={i}>{t}</p>
      ))}
    </>
  );
}

function Chapter({
  no,
  id,
  title,
  children,
}: {
  no?: number;
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={`deep-${id}`} className="deep-chapter stack">
      <h3 className="deep-title">
        {no !== undefined && (
          <span className="deep-no">{String(no).padStart(2, "0")}</span>
        )}
        {title}
      </h3>
      {children}
    </section>
  );
}
