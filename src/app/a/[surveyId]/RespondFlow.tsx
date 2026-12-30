"use client";
// 回答者の画面（仕様書 §4.7〜4.10・§4.13）。

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AnswerFlow,
  answeredSummary,
  emptyDraft,
  extraMinutes,
  hasFollowAnswers,
  type Draft,
} from "@/components/AnswerFlow";
import { Confetti } from "@/components/Confetti";
import { Octopus } from "@/components/Octopus";
import { ResultNotifyCard } from "@/components/NotifyCard";
import { DoneTellHost } from "@/components/DoneTellHost";
import { SamplePreview } from "@/components/SamplePreview";
import { AXES, RELATIONS, getType, type TypeCode } from "@/data/framework";
import {
  ANSWER_TIME_LABEL,
  CORE_ORDER,
  QUESTIONS,
  sceneOf,
} from "@/data/questions";
import {
  markGroupAnswered,
  safeGet,
  safeRemove,
  safeSet,
  savedSurveys,
  useClientValue,
} from "@/lib/client";
import { optionalFollowUps, raterAxisScore, raterType } from "@/lib/scoring";
import { arrivalOrigin, track } from "@/lib/track";
import { answerTimeBucket, type Origin } from "@/data/funnel";

interface PublicInfo {
  nickname: string;
  status: "open" | "completed" | "expired";
  targetCount: number;
  remaining: number;
  suspended: boolean;
  isHost: boolean;
  answered: boolean;
}

type Step =
  | { kind: "loading" }
  | {
      kind: "error";
      reason:
        | "not_found"
        | "closed"
        | "expired"
        | "suspended"
        | "host"
        | "answered"
        | "network";
    }
  | { kind: "intro" }
  | { kind: "relation" }
  | { kind: "questions" }
  | { kind: "confirm" }
  | { kind: "sending" }
  // 送れなかった（通信が切れた・サーバーが一時的に失敗した）。答えは残したまま、送り直せる
  | { kind: "send_failed" }
  | {
      kind: "done";
      remaining: number;
      mine: TypeCode | null;
      // 軸ごとに、その人の答えだけでは点がちょうど 0（どちらとも言えない）だったか
      neutral: boolean[];
    }
  | { kind: "rate_limited" };

interface Saved {
  answers: Draft;
  index: number;
  // 最初に選ぶ関係。"none" は「答えない」（undefined はまだ選んでいない）
  relation?: string;
  // 回答を始めた時刻（回答の開始を同じ端末で 1 回だけ数え、かかった時間を出すため。§11.11）
  startedAt?: number;
  // この招待リンクをどの送り方で開いたか（初めて開いたときの値。§11.11）
  from?: Origin;
  // 確認の画面で「もっと答える」を選んだか（半々に近い軸の深掘りの問も出す。§3.5）
  more?: boolean;
}

// グループのページ（§4.16）から開いたときの、グループの ID（?g=）。答えたあとにグループへ戻るためと、
// この端末で答えた印を残すためだけに使う（サーバーには送らない）
function groupParam(): string | null {
  const g = new URLSearchParams(window.location.search).get("g");
  return g && /^[A-Za-z0-9_-]{16,64}$/.test(g) ? g : null;
}

export function RespondFlow({ surveyId }: { surveyId: string }) {
  const storeKey = `takoshin:answer:${surveyId}`;
  const groupId = useClientValue(groupParam, null);
  const [info, setInfo] = useState<PublicInfo | null>(null);
  const [step, setStep] = useState<Step>({ kind: "loading" });
  const [saved, setSaved] = useState<Saved>({
    answers: emptyDraft(),
    index: 0,
  });

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/surveys/${surveyId}/public`, {
          cache: "no-store",
        });
        if (!alive) return;
        if (res.status === 404)
          return setStep({ kind: "error", reason: "not_found" });
        if (!res.ok) return setStep({ kind: "error", reason: "network" });
        const data = (await res.json()) as PublicInfo;
        setInfo(data);
        const s = safeGet<Saved | null>(storeKey, null);
        if (
          s &&
          Array.isArray(s.answers) &&
          s.answers.length === QUESTIONS.length
        )
          setSaved(s);
        // この端末に管理用の鍵を覚えている診断も、自分の診断として扱う（別の端末で作った診断・グループ診断。§4.16）
        const isHost =
          data.isHost || savedSurveys().some((s) => s.surveyId === surveyId);
        // もう答えられない診断なら、答えかけを端末に残さない（共有の端末で、ほかの人に読まれないように）
        if (isHost || data.answered || data.status !== "open")
          safeRemove(storeKey);
        if (isHost) return setStep({ kind: "error", reason: "host" });
        // 運営者が一時停止している（§8.6）。戻ることもあるので、答えかけは残す
        if (data.suspended)
          return setStep({ kind: "error", reason: "suspended" });
        if (data.answered) {
          if (groupParam()) markGroupAnswered(surveyId);
          return setStep({ kind: "error", reason: "answered" });
        }
        if (data.status === "expired")
          return setStep({ kind: "error", reason: "expired" });
        if (data.status !== "open")
          return setStep({ kind: "error", reason: "closed" });
        setStep({ kind: "intro" });
      } catch {
        if (alive) setStep({ kind: "error", reason: "network" });
      }
    })();
    return () => {
      alive = false;
    };
  }, [surveyId, storeKey]);

  const onChange = useCallback(
    (answers: Draft, index: number) => {
      setSaved((prev) => {
        const next = { ...prev, answers, index };
        safeSet(storeKey, next);
        return next;
      });
    },
    [storeKey],
  );

  const relation =
    saved.relation && saved.relation !== "none" ? saved.relation : null;
  // 印のない答えかけでも、深掘りの問に答えていれば続きから答えられるようにする
  const more = saved.more ?? hasFollowAnswers(saved.answers);

  async function send(answers: number[]) {
    setStep({ kind: "sending" });
    try {
      const res = await fetch(`/api/surveys/${surveyId}/responses`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          answers,
          relation,
          // どの送り方で届いた招待リンクか（計測の内訳。§11.11）
          from: saved.from ?? arrivalOrigin(),
        }),
      });
      // Cloudflare の一時的な失敗（5xx）は、JSON ではなく HTML で返ることがある
      const data = (await res.json().catch(() => null)) as {
        status?: string;
        remaining?: number;
      } | null;
      switch (data?.status) {
        case "accepted":
        case "completed":
          if (saved.startedAt)
            track(
              "answer_time",
              answerTimeBucket((Date.now() - saved.startedAt) / 1000),
            );
          safeRemove(storeKey);
          if (groupId) markGroupAnswered(surveyId);
          return setStep({
            kind: "done",
            remaining: data.remaining ?? 0,
            mine: raterType(answers),
            neutral: AXES.map(
              ({ axis }) => raterAxisScore(answers, axis) === 0,
            ),
          });
        case "duplicate":
          safeRemove(storeKey);
          if (groupId) markGroupAnswered(surveyId);
          return setStep({ kind: "error", reason: "answered" });
        // もう送れない答えは、端末に残さない
        case "closed":
          safeRemove(storeKey);
          return setStep({ kind: "error", reason: "closed" });
        case "expired":
          safeRemove(storeKey);
          return setStep({ kind: "error", reason: "expired" });
        case "suspended":
          return setStep({ kind: "error", reason: "suspended" });
        case "host":
          safeRemove(storeKey);
          return setStep({ kind: "error", reason: "host" });
        case "rate_limited":
          return setStep({ kind: "rate_limited" });
        default:
          return setStep({ kind: "send_failed" });
      }
    } catch {
      setStep({ kind: "send_failed" });
    }
  }

  const [final, setFinal] = useState<number[] | null>(null);
  const onDone = useCallback((answers: number[]) => {
    setFinal(answers);
    setStep({ kind: "confirm" });
  }, []);

  const name = info?.nickname ?? "";

  // 画面（段階）が変わったら、読み上げとキーボードの位置を新しい画面の見出しへ移す。
  // 質問の画面は AnswerFlow が問ごとに移す。開いたときの最初の画面は、ふつうのページと同じく移さない
  const prevKind = useRef(step.kind);
  useEffect(() => {
    const prev = prevKind.current;
    prevKind.current = step.kind;
    if (prev === step.kind || prev === "loading" || step.kind === "questions")
      return;
    const h = document.querySelector<HTMLElement>("main h1");
    if (!h) return;
    h.tabIndex = -1;
    h.focus();
  }, [step.kind]);

  if (step.kind === "loading") {
    return (
      <main className="page center" aria-busy="true">
        <div className="tako-loading">
          <Octopus size={72} className="bob" />
          <p className="muted">読み込み中…</p>
        </div>
      </main>
    );
  }

  if (step.kind === "error") {
    return (
      <ErrorView
        reason={step.reason}
        name={name}
        surveyId={surveyId}
        open={info?.status === "open"}
        groupId={groupId}
      />
    );
  }

  if (step.kind === "intro") {
    const resumed = saved.answers.some((a) => a !== null);
    return (
      <main
        key="intro"
        className="page stack center enter"
        style={{ paddingTop: 24 }}
      >
        <Octopus code="ENFP" size={120} className="bob" />
        <h1>
          <span style={{ color: "var(--brand)" }}>{name}</span>のこと、
          <wbr />
          教えて！
        </h1>
        <ul className="intro-chips" aria-label="この診断について">
          <li>{ANSWER_TIME_LABEL}</li>
          <li>16 問</li>
          <li>匿名</li>
        </ul>
        {/* 「見えません」とは言い切らない（ホストが何人分も答えると推測できてしまうため。§4.7・§8.4） */}
        <p>
          <b>
            {name}には、1 人ずつの答えは
            <wbr />
            表示されません
          </b>
          。届くのは、みんなの答えをまとめた結果だけです。
        </p>
        {/* あと何人で結果が出るか（§4.7）。最後の 1 人のときだけ、少しだけ強める */}
        {info && info.remaining > 0 && (
          <p style={{ fontWeight: 800, color: "var(--brand)" }}>
            {info.remaining === 1
              ? "あと 1 人で結果発表！ あなたの答えで結果が出るかも"
              : `あと ${info.remaining} 人で結果発表！`}
          </p>
        )}
        {resumed && (
          <p className="muted small">
            前回の続き（{saved.index + 1} 問目）から再開できます。
          </p>
        )}
        <p className="muted small">
          いじめや嫌がらせに使われている診断は、
          <a href={`/contact?kind=abuse&survey=${surveyId}`}>報告</a>
          してください。
        </p>
        <div className="bottom-bar stack with-note">
          <p className="muted small">
            はじめると、<a href="/terms">利用規約</a>と
            <a href="/privacy">プライバシーポリシー</a>
            に同意したことになります。
          </p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (!saved.startedAt) {
                const from = saved.from ?? arrivalOrigin();
                const next = { ...saved, startedAt: Date.now(), from };
                setSaved(next);
                safeSet(storeKey, next);
                track("answer_start", from);
              }
              setStep({
                kind: saved.relation === undefined ? "relation" : "questions",
              });
            }}
          >
            {resumed ? "続きから答える" : "はじめる"}
          </button>
        </div>
      </main>
    );
  }

  if (step.kind === "questions") {
    return (
      <main key="questions" className="page">
        <AnswerFlow
          name={name}
          scene={sceneOf(relation)}
          initial={saved.answers}
          initialIndex={saved.index}
          allowUnknown
          more={more}
          onChange={onChange}
          onBack={() => setStep({ kind: "relation" })}
          onDone={onDone}
        />
      </main>
    );
  }

  if (step.kind === "relation") {
    // 最初に関係を聞き、その関係で見られる場面の言い方で質問する（§3.6）
    const choose = (id: string) => {
      setSaved((prev) => {
        const next = { ...prev, relation: id };
        safeSet(storeKey, next);
        return next;
      });
      setStep({ kind: "questions" });
    };
    return (
      <main key="relation" className="page stack enter">
        <div className="q-top">
          <button
            type="button"
            className="icon-btn"
            aria-label="もどる"
            onClick={() => setStep({ kind: "intro" })}
          >
            ←
          </button>
          <div className="q-count">はじめに</div>
          <span />
        </div>
        <h1 className="q-text" style={{ minHeight: 0, marginTop: 24 }}>
          <span>
            <span className="name">{name}</span>とはどんな関係？
          </span>
        </h1>
        <p className="muted small">関係に合わせて、質問の場面が変わります。</p>
        <div className="choice-list" role="group" aria-label="関係">
          {RELATIONS.map((r) => (
            <button
              key={r.id}
              type="button"
              className="choice"
              aria-pressed={saved.relation === r.id}
              onClick={() => choose(r.id)}
            >
              {r.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn ghost"
          onClick={() => choose("none")}
        >
          選ばずに進む
        </button>
        <p className="muted small">
          {name}
          の結果の「関係ごとの見え方」にも使います。同じ関係を選んだ人が 3
          人以上いるときだけ出ます。
        </p>
      </main>
    );
  }

  if (step.kind === "confirm" || step.kind === "sending") {
    const sending = step.kind === "sending";
    // 半々に近い軸があれば、もう少し答えて結果を正確にすることもできる（任意。§3.5・§4.9）
    const extra = final && !more ? optionalFollowUps(final) : 0;
    const answerMore = () => {
      setSaved((prev) => {
        const next = { ...prev, more: true, index: CORE_ORDER.length };
        safeSet(storeKey, next);
        return next;
      });
      setStep({ kind: "questions" });
    };
    return (
      <main
        key="confirm"
        className="page stack center enter"
        style={{ paddingTop: 48 }}
      >
        <Octopus code="ISFJ" size={120} />
        <h1>これで全部です</h1>
        {final && <p>{answeredSummary(final)}</p>}
        <p>送ると、答えは変えられません。</p>
        <div className="bottom-bar stack">
          <button
            type="button"
            className="btn"
            disabled={sending || !final}
            onClick={() => final && send(final)}
          >
            {sending ? "送っています…" : "送る"}
          </button>
          {!sending && extra > 0 && (
            <div className="stack-tight">
              <button
                type="button"
                className="btn secondary"
                onClick={answerMore}
              >
                もっと答える（あと {extra} 問）
              </button>
              <p className="muted small">
                答えなくても送れます。約 {extraMinutes(extra)}{" "}
                分で、結果がより正確になります。
              </p>
            </div>
          )}
          {!sending && (
            <button
              type="button"
              className="btn ghost"
              onClick={() => setStep({ kind: "questions" })}
            >
              質問にもどる
            </button>
          )}
        </div>
      </main>
    );
  }

  if (step.kind === "send_failed") {
    return (
      <main className="page stack center" style={{ paddingTop: 64 }}>
        <Octopus code="ISFP" size={120} />
        <h1>送れませんでした</h1>
        <p>電波のよいところで、もう一度送ってください。</p>
        <p className="muted small">答えはこの端末に残っています。</p>
        <div className="bottom-bar stack">
          <button
            type="button"
            className="btn"
            disabled={!final}
            onClick={() => final && send(final)}
          >
            もう一度送る
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => setStep({ kind: "questions" })}
          >
            質問にもどる
          </button>
        </div>
      </main>
    );
  }

  if (step.kind === "rate_limited") {
    return (
      <main className="page stack center" style={{ paddingTop: 64 }}>
        <h1>いまは送れません</h1>
        <p>
          同じ回線からの回答が多すぎるため、いまは受け付けられません。1
          時間ほどたってから、もう一度送ってください。
        </p>
        <p className="muted small">答えはこの端末に残っています。</p>
        <button
          type="button"
          className="btn"
          onClick={() => setStep({ kind: "confirm" })}
        >
          確認の画面にもどる
        </button>
      </main>
    );
  }

  return (
    <main
      key="done"
      className="page stack center enter"
      style={{ paddingTop: 16 }}
    >
      <div className="party">
        <Confetti />
        <Octopus code="ESFP" size={96} className="party-tako" />
      </div>
      <h1>ありがとう！</h1>
      {step.remaining === 0 ? (
        <p style={{ fontWeight: 800, color: "var(--brand)" }}>
          あなたで {info?.targetCount} 人そろって、
          <wbr />
          {name}の結果が出ました！
        </p>
      ) : (
        <p>
          答えを受け取りました。あと <b>{step.remaining} 人</b>で、{name}
          に結果が出ます。
        </p>
      )}
      {groupId && (
        <a href={`/g/${groupId}`} className="btn">
          グループにもどる
        </a>
      )}
      {/* 次の診断を作る入口は、スクロールしなくても見える位置に置く（§4.10）。回答を受け付けたあとにだけ出し、
          相手の呼び名や回答は、新しい診断に引き継がない。グループ診断（§4.16）では、自分の診断はもうあるので出さない */}
      {!groupId && (
        <div className="card stack">
          <p>次は、あなたが周りからどう見えているか聞いてみる？</p>
          <Link href="/new?entry=thanks" className="btn">
            自分の診断をつくる
          </Link>
          <p className="muted small">無料・登録なし。3 人から作れます。</p>
        </div>
      )}
      {/* 作った人には、通知を登録していなければ、そろったことが伝わらない。最後に答えた人から知らせてもらう（任意） */}
      {step.remaining === 0 && (
        <DoneTellHost surveyId={surveyId} nickname={name} />
      )}
      {/* 答えてくれたお礼に、その人の答えだけから見たタイプを見せる（端末の中だけで出し、送らない） */}
      {step.mine && (
        <div className="card stack">
          <p className="small muted">あなたの答えだけから見ると…</p>
          <Octopus code={step.mine} size={96} />
          <p>
            <b>{name}</b>は<b>{getType(step.mine).name}</b>（
            <MineCode code={step.mine} neutral={step.neutral} />
            ）寄り
          </p>
          {step.neutral.some(Boolean) && (
            <p className="small">
              4 文字のうち {step.neutral.filter(Boolean).length}{" "}
              つ（点線の文字）は、あなたの答えではどちらとも決まりませんでした。
            </p>
          )}
          <p className="muted small">
            みんなの答えをまとめた結果は、{name}に届きます。{name}
            が公開したときは、ほかの人も見られます。
          </p>
        </div>
      )}
      {/* 結果が出たことだけを、通知で知らせる（任意。§4.10）。そろったあとは、もう通知は送り終えているので出さない */}
      {step.remaining > 0 && (
        <ResultNotifyCard surveyId={surveyId} nickname={name} />
      )}
      {/* 作るとどんな結果が届くかを、架空の見本で小さく見せる（§4.10。だれの答えでもない） */}
      {!groupId && (
        <div className="card stack">
          <p className="small">
            <b>あなたが作ると</b>、こんな結果が届きます
          </p>
          <SamplePreview />
        </div>
      )}
    </main>
  );
}

// 答えた人の答えだけから見た 4 文字。どちらとも言えない軸の文字は、点線で囲んで仮の文字だと分かるようにする
function MineCode({ code, neutral }: { code: TypeCode; neutral: boolean[] }) {
  return (
    <span className="mine-code">
      {code.split("").map((c, i) => (
        <span key={i} className={neutral[i] ? "tie" : undefined}>
          {c}
        </span>
      ))}
    </span>
  );
}

function ErrorView({
  reason,
  name,
  surveyId,
  open,
  groupId,
}: {
  reason: Extract<Step, { kind: "error" }>["reason"];
  name: string;
  surveyId: string;
  open: boolean;
  groupId: string | null;
}) {
  // 作った本人なら、この端末に覚えてある管理用の鍵で、自己回答と回答状況へ直接案内する
  const hostKey =
    reason === "host"
      ? (savedSurveys().find((s) => s.surveyId === surveyId)?.hostKey ?? null)
      : null;
  const text = {
    not_found: {
      title: "この診断は見つかりませんでした",
      body: "リンクがまちがっているか、診断がもう削除されています。",
    },
    closed: {
      title: `${name}の診断は、もう人数がそろいました`,
      body: `受付は終わっています。${name}が人数をふやすと、また答えられるようになります。`,
    },
    expired: {
      title: "この診断は期限が切れました",
      body: "受付の期限を過ぎたため、回答できません。",
    },
    suspended: {
      title: "この診断は、いま受付を止めています",
      body: "運営者が内容を確かめているため、いまは回答できません。",
    },
    host: {
      title: "これはあなたの診断です",
      // 自己回答のボタンは、この端末に管理用の鍵があるときだけ出せる（§4.13）
      body: !open
        ? "自分では答えられません。"
        : hostKey
          ? "このリンクは友達が答えるためのものです。自分の見方は「自分でも答える」から答えられます。"
          : "このリンクは友達が答えるためのものです。自分の見方は、管理用リンクから開いた画面の「自分でも答える」から答えられます。",
    },
    answered: {
      title: "もう答えてくれています",
      body: "ありがとう！ 同じ診断には 1 回だけ答えられます。",
    },
    network: {
      title: "うまく読み込めませんでした",
      body: "通信の状態を確かめて、もう一度開いてください。",
    },
  }[reason];
  return (
    <main className="page stack center" style={{ paddingTop: 64 }}>
      <Octopus code="ISFP" size={120} />
      <h1>{text.title}</h1>
      <p>{text.body}</p>
      {groupId && reason !== "network" ? (
        <a href={`/g/${groupId}`} className="btn">
          グループにもどる
        </a>
      ) : reason === "host" && hostKey ? (
        <>
          {open && (
            <a href={`/h/self#${hostKey}`} className="btn">
              自分でも答える
            </a>
          )}
          <a href={`/h#${hostKey}`} className={open ? "btn secondary" : "btn"}>
            {open ? "回答状況を見る" : "つくった診断を見る"}
          </a>
        </>
      ) : reason === "host" ? (
        <Link href="/" className="btn">
          つくった診断を見る
        </Link>
      ) : reason === "network" ? (
        <button
          type="button"
          className="btn"
          onClick={() => window.location.reload()}
        >
          もう一度読み込む
        </button>
      ) : (
        <Link href="/new" className="btn">
          あなたも診断をつくる
        </Link>
      )}
    </main>
  );
}
