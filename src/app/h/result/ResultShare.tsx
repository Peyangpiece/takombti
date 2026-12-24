"use client";
// シェア（仕様書 §4.12）
import { useState } from "react";
import { getType, type TypeCode } from "@/data/framework";
import {
  copyText,
  copyTextLater,
  hostApi,
  lineShareUrl,
  openXCompose,
  shareOrigin,
  useIsMobile,
  withFrom,
  xShareUrl,
} from "@/lib/client";
import { SharePreviews } from "@/components/SharePreviews";
import { track } from "@/lib/track";

// friends：答えてくれた友達に見せる（LINE で送る。文だけがちがう）
type Kind = "x" | "line" | "copy" | "friends";

interface Props {
  hostKey: string;
  code: TypeCode;
  n: number;
  shareId: string | null;
  // 自分で答えていれば、画像に「自分で思うタイプ」を並べられる（null なら出さない）
  selfType?: TypeCode | null;
  // サポーターのシールを入れられるか（前に「特典つきの応援」を申し込んだ診断だけ）
  supporter?: boolean;
  onShareChange: () => void;
}

export function ResultShare({
  hostKey,
  code,
  n,
  shareId,
  selfType = null,
  supporter = false,
  onShareChange,
}: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [withSelf, setWithSelf] = useState(true);
  // 金の枠の画像（だれでも無料）と、サポーターのシール
  const [gold, setGold] = useState(false);
  const [seal, setSeal] = useState(true);
  const showSelf = selfType !== null && withSelf;
  const [msg, setMsg] = useState<string | null>(null);
  const origin = typeof window === "undefined" ? "" : shareOrigin();
  const publicUrl = shareId ? `${origin}/r/${shareId}` : null;
  const text = `友達 ${n} 人から見たわたしは「${getType(code).name}」（${code}）でした #たこ診`;
  // 答えてくれた友達への文。だれが答えたかは作った人にも分からないので、招待を送った相手みんなに送れる言い方にする
  const thanks = `答えてくれてありがとう！ 友達 ${n} 人から見たわたしは「${getType(code).name}」（${code}）でした。`;
  const textOf = (kind: Kind) => (kind === "friends" ? thanks : text);
  const mobile = useIsMobile();
  // 公開リンクがないまま「X に投稿」「LINE で送る」「リンクをコピー」を押したときに、
  // どちらのリンクを付けるかを聞いている送り先（§4.12）
  const [pending, setPending] = useState<Kind | null>(null);

  // 送る。win は、パソコンで X を開くために押した時点で開いておいた窓
  function send(kind: Kind, url: string, win: Window | null = null) {
    setPending(null);
    const via = kind === "friends" ? "line" : kind;
    track("result_share", via);
    const u = withFrom(url, via);
    if (kind === "copy") {
      copyText(u).then((ok) =>
        setMsg(ok ? "リンクをコピーしました。" : "コピーできませんでした。"),
      );
      return;
    }
    if (kind === "x") {
      if (mobile) return openXCompose(text, u);
      const href = xShareUrl(text, u);
      if (win) win.location.href = href;
      else window.open(href, "_blank", "noopener");
      return;
    }
    if (mobile) {
      window.location.href = lineShareUrl(textOf(kind), u, true);
      return;
    }
    // パソコン版 LINE は文つきで開く方法がないので、文とリンクをコピーして貼ってもらう
    copyText(`${textOf(kind)} ${u}`).then((ok) =>
      setMsg(
        ok
          ? "コピーしました。PC 版 LINE のトークに貼り付けて送ってください。"
          : "コピーできませんでした。",
      ),
    );
  }

  function press(kind: Kind) {
    setMsg(null);
    if (publicUrl) send(kind, publicUrl);
    else setPending(kind);
  }

  async function sendWithLink(kind: Kind) {
    // パソコンの X は、押した時点で窓を開いておく（待ったあとに開くと、ブラウザに止められるため）
    const win = kind === "x" && !mobile ? window.open("", "_blank") : null;
    setBusy("link");
    const made: Promise<string | null> = hostApi<{ shareId?: string }>(
      "/share",
      hostKey,
      { method: "POST" },
    )
      .then((r) =>
        r.ok && r.data.shareId ? `${origin}/r/${r.data.shareId}` : null,
      )
      .catch(() => null);
    // コピーで終わる送り方（リンクのコピー・パソコンの LINE）は、押したその場でコピーを始めておく
    // （iPhone の Safari は、公開リンクができるのを待ったあとのコピーを止めるため。copyTextLater）
    const copying =
      kind === "copy"
        ? copyTextLater(made.then((u) => u && withFrom(u, "copy")))
        : (kind === "line" || kind === "friends") && !mobile
          ? copyTextLater(
              made.then((u) => u && `${textOf(kind)} ${withFrom(u, "line")}`),
            )
          : null;
    const url = await made;
    setBusy(null);
    if (!url) {
      win?.close();
      setMsg(
        "公開リンクを作れませんでした。時間をおいて、もう一度お試しください。",
      );
      return;
    }
    onShareChange();
    if (copying) {
      setPending(null);
      track("result_share", kind === "friends" ? "line" : kind);
      const ok = await copying;
      setMsg(
        !ok
          ? "公開リンクはできましたが、コピーできませんでした。もう一度ボタンを押してください。"
          : kind === "copy"
            ? "リンクをコピーしました。"
            : "コピーしました。PC 版 LINE のトークに貼り付けて送ってください。",
      );
      return;
    }
    send(kind, url, win);
  }

  async function stopPublic() {
    setBusy("link");
    await hostApi("/share", hostKey, { method: "DELETE" }).catch(() => null);
    onShareChange();
    setBusy(null);
    setMsg("公開をやめました。リンクを開いても、カードは見られなくなります。");
  }

  return (
    <div className="stack">
      {/* 画像の見本を見せ、長押しで保存・共有する。金の枠は、だれでも選べる */}
      <SharePreviews
        hostKey={hostKey}
        withSelf={showSelf}
        special={gold}
        supporter={supporter && seal}
      />
      <label className="check small">
        <input
          type="checkbox"
          checked={gold}
          onChange={(e) => setGold(e.target.checked)}
        />
        金の枠にする
      </label>
      {supporter && gold && (
        <label className="check small">
          <input
            type="checkbox"
            checked={seal}
            onChange={(e) => setSeal(e.target.checked)}
          />
          「サポーター」のシールを入れる（金額は入りません）
        </label>
      )}
      {selfType !== null && (
        <label className="small" style={{ display: "flex", gap: 8 }}>
          <input
            type="checkbox"
            checked={withSelf}
            onChange={(e) => setWithSelf(e.target.checked)}
          />
          自分で思うタイプ（{selfType}）も画像に入れる
        </label>
      )}
      <p className="muted small">
        画像に入るのは、呼び名・タイプ・4 つの軸の割合・人数
        {showSelf ? "・自分で思うタイプ" : ""}
        だけ。分析の文や、質問ごとの答えは入りません。
      </p>
      {/* 答えた友達には結果が届かないので、作った人から見せてもらう（§4.12） */}
      <button
        type="button"
        className="btn"
        onClick={() => press("friends")}
        disabled={busy !== null}
      >
        答えてくれた友達に見せる
      </button>
      <p className="muted small">
        招待を送った相手やグループに、LINE でお礼と結果を送れます。
      </p>
      {/* 送るボタン。公開リンクがあればそれを付け、なければ押したときにどちらを付けるか聞く（§4.12） */}
      <div className="btn-row narrow-stack">
        <button
          type="button"
          className="btn x"
          onClick={() => press("x")}
          disabled={busy !== null}
        >
          X に投稿
        </button>
        <button
          type="button"
          className="btn line"
          onClick={() => press("line")}
          disabled={busy !== null}
        >
          LINE で送る
        </button>
      </div>
      <button
        type="button"
        className="btn secondary"
        onClick={() => press("copy")}
        disabled={busy !== null}
      >
        リンクをコピー
      </button>
      {pending && (
        <div className="card stack" role="dialog" aria-label="付けるリンク">
          <p>結果のカードを見られるページ（公開リンク）を付けますか？</p>
          <p className="muted small">
            見られるのは、呼び名・タイプ・4
            つの軸の割合・人数だけです。公開はいつでもやめられます。
          </p>
          <button
            type="button"
            className="btn"
            onClick={() => sendWithLink(pending)}
            disabled={busy !== null}
          >
            {pending === "copy" ? "公開リンクをコピー" : "公開リンクで送る"}
          </button>
          <button
            type="button"
            className="btn secondary"
            onClick={() => send(pending, origin)}
          >
            {pending === "copy"
              ? "トップのリンクをコピー"
              : "トップのリンクで送る"}
          </button>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => setPending(null)}
          >
            やめる
          </button>
        </div>
      )}
      {msg && (
        <p className="small" role="status">
          {msg}
        </p>
      )}
      {/* 公開中のときだけ、リンクと取り消しの入口を小さく出す */}
      {publicUrl && (
        <p className="muted small" style={{ overflowWrap: "anywhere" }}>
          公開中：{publicUrl}
          <br />
          <button
            type="button"
            className="link-btn"
            style={{ textDecoration: "underline", font: "inherit" }}
            onClick={stopPublic}
            disabled={busy !== null}
          >
            公開をやめる
          </button>
        </p>
      )}
    </div>
  );
}
