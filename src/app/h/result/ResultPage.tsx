"use client";
// 結果発表（仕様書 §4.11・§7）

import { useCallback, useEffect, useState } from "react";
import {
  Disclaimer,
  Header,
  LoadError,
  Loading,
  MissingHost,
} from "@/components/Shell";
import { DeleteSurvey } from "@/components/DeleteSurvey";
import { GuideTitle, ResultView } from "@/components/ResultView";
import { OfferCard } from "@/components/OfferCard";
import { SupportCard } from "@/components/SupportCard";
import { FortuneCode } from "@/components/FortuneCode";
import { Reveal } from "@/components/Reveal";
import { useHost } from "@/components/useHost";
import { GROUPS, getType, groupOf } from "@/data/framework";
import { hostApi, safeSet, scrollToId, useStoredRaw } from "@/lib/client";
import { shareableSelfType } from "@/lib/scoring";
import { SuspendedNotice } from "@/components/Suspended";
import { AskAgain, PreviousCompare } from "./AskAgain";
import { DetailShare } from "./DetailShare";
import { ResultShare } from "./ResultShare";

export function ResultPage() {
  const { state, reload } = useHost();
  const hostKey = state.kind === "ready" ? state.hostKey : null;
  const result = state.kind === "ready" ? state.view.result : null;

  // 演出は結果ごとに最初の 1 回だけ（人数をふやして出し直した結果でも、もう一度出す）。あとから「もう一度」で見られる。
  // 見た結果の人数を覚える（前の版は true を覚えていたので、それは見たものとして扱う）
  const seenRaw = useStoredRaw(`takoshin:revealed:${hostKey ?? ""}`);
  const [override, setOverride] = useState<boolean | null>(null);
  const reveal =
    override ??
    (hostKey !== null &&
      result !== null &&
      (seenRaw === null ||
        (seenRaw !== "true" && seenRaw !== JSON.stringify(result.n))));
  const shownN = result?.n ?? null;
  const endReveal = useCallback(() => {
    if (hostKey) safeSet(`takoshin:revealed:${hostKey}`, shownN ?? true);
    setOverride(false);
    window.scrollTo(0, 0);
  }, [hostKey, shownN]);

  // 結果を表示したことを数える。診断ごとに最初の 1 回だけ、サーバーで数える（§11.11）
  const resultReady = hostKey !== null && result !== null;
  useEffect(() => {
    if (!resultReady || !hostKey) return;
    void hostApi("/event", hostKey, {
      method: "POST",
      body: JSON.stringify({ event: "result_view" }),
    }).catch(() => null);
  }, [resultReady, hostKey]);

  if (state.kind === "loading") return <Loading />;
  if (state.kind === "error") return <LoadError onRetry={reload} />;
  if (state.kind !== "ready") return <MissingHost />;
  const { view } = state;
  if (!result) {
    return (
      <main className="page stack center" style={{ paddingTop: 48 }}>
        <Header />
        <h1>まだ結果は出ていません</h1>
        <p>
          {view.targetCount} 人そろったら結果が出ます（いま {view.responseCount}{" "}
          人）。
        </p>
        <a href={`/h#${state.hostKey}`} className="btn">
          回答状況を見る
        </a>
      </main>
    );
  }

  const type = getType(result.type);
  const group = GROUPS[groupOf(result.type)];
  const selfHref = view.selfOpen ? `/h/self#${state.hostKey}` : null;
  const daysLeft = view.daysLeft;
  const vars = {
    ["--gc" as string]: group.ink,
    ["--gg" as string]: group.glow,
  };

  return (
    <main className="page wide stack" style={vars}>
      {reveal && <Reveal code={result.type} n={result.n} onEnd={endReveal} />}
      {/* 画面の見出しはタイプのカードが担うので、読み上げ用にだけページの見出しを置く */}
      <h1 className="visually-hidden">{view.nickname}の結果</h1>
      <Header
        right={
          <button
            type="button"
            className="btn ghost small"
            style={{ width: "auto", whiteSpace: "nowrap" }}
            onClick={() => setOverride(true)}
          >
            もう一度発表
          </button>
        }
      />

      {view.suspended && <SuspendedNotice />}

      <ResultView
        view={{ ...view, result }}
        hostKey={state.hostKey}
        selfHref={selfHref}
        askFeedback={view.askFeedback}
        canShare={!view.suspended}
        // 気分が高いうちにシェアできるよう、カードのすぐ下からシェアの欄へ飛べるようにする
        underCard={
          !view.suspended && (
            <button
              type="button"
              className="btn secondary"
              onClick={() => scrollToId("share")}
            >
              結果をシェアする
            </button>
          )
        }
        // 「もう一度、友達に聞く」で作った診断なら、この端末に覚えた前回の結果と比べる（§4.11）
        sideEnd={
          <PreviousCompare
            surveyId={view.surveyId}
            type={result.type}
            axes={result.axes}
          />
        }
        raiseLink={
          view.raiseMin !== null && (
            <p className="small">
              <button
                type="button"
                className="link-btn"
                style={{ textDecoration: "underline" }}
                onClick={() => scrollToId("ask-more")}
              >
                人数をふやすには（ページの下へ）
              </button>
            </p>
          )
        }
        // くわしい分析の案内。友達の答えを読んだ直後に置く（§4.11）。買った診断では、同じ場所に中身を出す
        offer={
          <OfferCard
            hostKey={state.hostKey}
            typeName={type.name}
            n={result.n}
            offer={view.offer}
            premium={view.premium}
            hasSelf={view.hasSelf}
            selfHref={selfHref}
            splitMark={view.splitMark}
            hasDots={result.n >= 10 && view.spreads !== null}
            canRaise={view.raiseMin !== null}
            daysLeft={view.daysLeft}
            deleteAt={view.deleteAt}
            ready={!reveal}
            onChange={() => void reload()}
          />
        }
      >
        {view.fortuneCode && <FortuneCode code={view.fortuneCode} />}
        {!view.suspended && (
          <section id="share" className="card stack">
            <GuideTitle tako="ESFP" as="h2">
              シェア
            </GuideTitle>
            <ResultShare
              hostKey={state.hostKey}
              code={result.type}
              selfType={shareableSelfType(result.self)}
              n={result.n}
              shareId={view.shareId}
              supporter={view.fortuneCode !== null}
              onShareChange={() => void reload()}
            />
          </section>
        )}

        {/* くわしい結果の共有は、カードのシェアとは別の枠に置く（§4.12）。止められている診断でも、公開中ならやめられる */}
        {(view.canShareDetail || view.detailId) && (
          <DetailShare
            hostKey={state.hostKey}
            code={result.type}
            n={result.n}
            detailId={view.detailId}
            hasSelf={result.self !== null}
            premium={view.premium}
            completedAt={view.completedAt}
            onChange={() => void reload()}
          />
        )}

        {/* 特典つきの応援（規約の改定の効力日より前だけ。§4.11）。前と同じく、シェアのあとに置く */}
        {view.support && (
          <SupportCard
            code={result.type}
            n={result.n}
            hostKey={state.hostKey}
            tiers={view.support}
            daysLeft={view.daysLeft}
            deleteAt={view.deleteAt}
            onChange={() => void reload()}
          />
        )}

        <section id="ask-more" className="stack">
          {/* 同じ呼び名・同じ人数で、新しく聞き直す（§4.11） */}
          <AskAgain
            surveyId={view.surveyId}
            nickname={view.nickname}
            targetCount={view.targetCount}
            type={result.type}
            axes={result.axes}
            completedAt={view.completedAt}
          />
          {view.raiseMin !== null && (
            <div className="stack-tight">
              <a href={`/h/more#${state.hostKey}`} className="btn secondary">
                人数をふやして、もっと聞く
              </a>
              <p className="muted small">
                この診断に答える人を足します。いまの結果は、ふやした人数がそろって新しい結果が出るまで見られなくなります。
              </p>
            </div>
          )}
          {daysLeft !== null && (
            <p className="muted small center">
              この結果は、あと {daysLeft} 日で自動的に消えます。
            </p>
          )}
          <DeleteSurvey hostKey={state.hostKey} premium={view.premium} />
          <Disclaimer />
        </section>
      </ResultView>
    </main>
  );
}
