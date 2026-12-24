"use client";
import { Header, LoadError, Loading, MissingHost } from "@/components/Shell";
import { InviteShare, KeepHostLink, sendGoal } from "@/components/InviteShare";
import { SuspendedHost } from "@/components/Suspended";
import { useHost } from "@/components/useHost";
import { SelfPrompt } from "@/components/SelfPrompt";

export function SharePage() {
  const { state } = useHost();
  if (state.kind === "loading") return <Loading />;
  if (state.kind === "error") return <LoadError />;
  if (state.kind !== "ready") return <MissingHost />;
  const { view, hostKey } = state;
  if (view.suspended) return <SuspendedHost hostKey={hostKey} />;
  return (
    <main className="page stack">
      <Header />
      <h1 style={{ marginTop: 8 }}>友達にリンクを送ろう</h1>
      <p>
        先に答えた <b>{view.targetCount} 人</b>で結果が出ます。
        {view.responseCount >= view.targetCount
          ? "もう全員そろっています。"
          : view.responseCount > 0 &&
            `いま ${view.responseCount} 人が答え終わりました（あと ${view.targetCount - view.responseCount} 人）。`}
      </p>
      {view.status === "open" && view.responseCount === 0 && (
        <p>
          <b>{sendGoal(view.targetCount)}</b>か、グループ LINE
          に送っておくと、そろいやすくなります。
        </p>
      )}
      <div className="card">
        <InviteShare
          surveyId={view.surveyId}
          targetCount={view.targetCount}
          answered={view.responseCount}
        />
      </div>
      {/* 自己回答は、リンクを送ったあと待っている間に（結果が出たあとでも答えられる。§4.4）。
          見落とされないよう、招待の欄のすぐ下に置く */}
      {view.status === "open" && view.selfOpen && !view.hasSelf && (
        <SelfPrompt hostKey={hostKey} />
      )}
      <KeepHostLink hostKey={hostKey} />
      {/* 画面の下に固定しない。管理用リンクの保存のボタンが隠れないように */}
      <div>
        <a href={`/h#${hostKey}`} className="btn">
          回答状況を見る
        </a>
      </div>
    </main>
  );
}
