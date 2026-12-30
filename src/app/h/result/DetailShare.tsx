"use client";
// くわしい結果のページを見せる（仕様書 §4.12）。タイプのカードの公開とは別に、中身と注意を読んでから公開する
import { useState } from "react";
import { GuideTitle } from "@/components/ResultView";
import { getType, type TypeCode } from "@/data/framework";
import {
  copyText,
  hostApi,
  lineShareUrl,
  openXCompose,
  shareOrigin,
  useIsMobile,
  withFrom,
  xShareUrl,
} from "@/lib/client";
import { REVISION_AT } from "@/lib/revision";

export function DetailShare({
  hostKey,
  code,
  n,
  detailId,
  hasSelf,
  premium,
  completedAt,
  onChange,
}: {
  hostKey: string;
  code: TypeCode;
  n: number;
  detailId: string | null;
  hasSelf: boolean;
  premium: boolean;
  completedAt: string | null;
  onChange: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const mobile = useIsMobile();
  const origin = typeof window === "undefined" ? "" : shareOrigin();
  const url = detailId ? `${origin}/r/${detailId}/detail` : null;
  const text = `友達 ${n} 人から見たわたしは「${getType(code).name}」（${code}）でした。くわしい結果はこちら #たこ診`;

  async function change(on: boolean) {
    setBusy(true);
    setMsg(null);
    const r = await hostApi("/share/detail", hostKey, {
      method: on ? "POST" : "DELETE",
    }).catch(() => null);
    setBusy(false);
    if (!r?.ok) {
      setMsg(
        on
          ? "公開できませんでした。時間をおいて、もう一度お試しください。"
          : "公開をやめられませんでした。まだ見られる状態です。もう一度お試しください。",
      );
      return;
    }
    setOpen(false);
    onChange();
    setMsg(
      on
        ? "公開しました。上のボタンで送れます。"
        : "公開をやめました。リンクを開いても、見られなくなります。",
    );
  }

  async function copy(value: string, done: string) {
    setMsg((await copyText(value)) ? done : "コピーできませんでした。");
  }

  function sendX(to: string) {
    const u = withFrom(to, "x");
    if (mobile) openXCompose(text, u);
    else window.open(xShareUrl(text, u), "_blank", "noopener");
  }

  function sendLine(to: string) {
    const u = withFrom(to, "line");
    if (mobile) window.location.href = lineShareUrl(text, u, true);
    // パソコン版 LINE は文つきで開く方法がないので、文とリンクをコピーして貼ってもらう
    else
      void copy(
        `${text} ${u}`,
        "コピーしました。PC 版 LINE のトークに貼り付けて送ってください。",
      );
  }

  return (
    <section id="share-detail" className="card stack detail-share">
      <GuideTitle tako="INTP" as="h2">
        くわしい結果を共有
      </GuideTitle>
      {url ? (
        <>
          <p className="small">
            <b>公開中</b>
            ：リンクを知っている人は、この画面と同じくわしい結果を見られます。
          </p>
          <div className="btn-row narrow-stack">
            <button type="button" className="btn x" onClick={() => sendX(url)}>
              X に投稿
            </button>
            <button
              type="button"
              className="btn line"
              onClick={() => sendLine(url)}
            >
              LINE で送る
            </button>
          </div>
          <button
            type="button"
            className="btn secondary"
            onClick={() =>
              void copy(withFrom(url, "copy"), "リンクをコピーしました。")
            }
          >
            リンクをコピー
          </button>
          <a href={url} target="_blank" rel="noopener" className="small">
            公開しているページを確かめる
          </a>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => void change(false)}
            disabled={busy}
          >
            くわしい結果の公開をやめる
          </button>
        </>
      ) : open ? (
        <>
          <p className="small">
            公開すると、リンクを知っている人が次の中身を見られます。
          </p>
          <ul className="small offer-list">
            <li>
              この画面と同じ結果（友達の答えのまとめ・関係ごとの見え方など）
            </li>
            <li>
              {hasSelf
                ? "自分の答えと、友達の見方との比較"
                : "あとから自分でも答えると、その比較"}
            </li>
            <li>
              {premium
                ? "くわしい分析のすべて（質問ごとの人数・自分の答えも）"
                : "あとからくわしい分析を開くと、そのすべて（質問ごとの人数も）"}
            </li>
          </ul>
          <p className="small">
            <b>公開する前に：</b>
            答えてくれた友達が見ると、人数から自分の答えを引いて、ほかの人の答えを推測できることがあります（人数が少ないほど、推測しやすくなります）。
            {completedAt !== null &&
              new Date(completedAt) < new Date(REVISION_AT) &&
              "また、この診断に答えた友達には「結果は作った人だけが見られる」と伝えていました。公開してよいか、友達に確かめてください。"}
          </p>
          <button
            type="button"
            className="btn"
            onClick={() => void change(true)}
            disabled={busy}
          >
            {busy ? "公開しています…" : "くわしい結果を公開する"}
          </button>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => setOpen(false)}
          >
            やめる
          </button>
        </>
      ) : (
        <>
          <p className="muted small">
            上のシェアで見せるのはタイプのカードだけです。ここからは、この画面と同じくわしい結果のページを、別のリンクで共有できます。
          </p>
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              setMsg(null);
              setOpen(true);
            }}
          >
            くわしい結果を共有する
          </button>
        </>
      )}
      {msg && (
        <p className="small" role="status">
          {msg}
        </p>
      )}
    </section>
  );
}
