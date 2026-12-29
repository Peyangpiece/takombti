"use client";
// 運営者のページの、安全のための 2 つの欄（仕様書 §8.4・§8.6）：報告の通知と、新しい作成を止めるスイッチ
import { useEffect, useState } from "react";
import { useClientValue } from "@/lib/client";
import {
  PUSH_DENIED_MESSAGE,
  PUSH_FAILED_MESSAGE,
  detectPush,
  subscribeThisDevice,
  type PushSupport,
} from "@/lib/pushClient";

type Api = <T>(
  path: string,
  init?: RequestInit,
) => Promise<{ status: number; data: T }>;

// この端末にもうある購読の送り先（なければ null）。許可は求めない
async function currentEndpoint(): Promise<string | null> {
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  return (await reg?.pushManager.getSubscription())?.endpoint ?? null;
}

export function AlertsCard({ api }: { api: Api }) {
  const support = useClientValue<PushSupport | null>(detectPush, null);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (support !== "ready") return;
    let alive = true;
    void (async () => {
      const e = await currentEndpoint();
      if (!e) return;
      const r = await api<{ registered?: boolean }>("/push/status", {
        method: "POST",
        body: JSON.stringify({ endpoint: e }),
      });
      if (alive && r.data.registered) setEndpoint(e);
    })().catch(() => {});
    return () => {
      alive = false;
    };
  }, [support, api]);

  async function run(task: () => Promise<string | null>) {
    setBusy(true);
    setMsg(null);
    try {
      setMsg(await task());
    } catch {
      setMsg(PUSH_FAILED_MESSAGE);
    } finally {
      setBusy(false);
    }
  }

  const enable = () =>
    run(async () => {
      const sub = await subscribeThisDevice();
      if (sub === "denied") return PUSH_DENIED_MESSAGE;
      const r = await api<{ status?: string }>("/push", {
        method: "POST",
        body: JSON.stringify({ subscription: sub.toJSON() }),
      });
      if (r.status !== 200)
        return r.data.status === "full"
          ? "登録できる端末の数を超えています"
          : PUSH_FAILED_MESSAGE;
      setEndpoint(sub.endpoint);
      return "登録しました。「試しに送る」で届くか確かめてください";
    });

  const disable = () =>
    run(async () => {
      const r = await api("/push", {
        method: "DELETE",
        body: JSON.stringify({ endpoint }),
      });
      if (r.status !== 200) return PUSH_FAILED_MESSAGE;
      setEndpoint(null);
      return "この端末への通知をやめました";
    });

  const test = () =>
    run(async () => {
      const r = await api<{ sent?: number }>("/push/test", { method: "POST" });
      return r.status === 200 && r.data.sent
        ? `${r.data.sent} 台に送りました`
        : "送れませんでした。いちど通知をやめて、登録し直してください";
    });

  return (
    <section className="card stack">
      <b>報告の通知</b>
      <p className="muted small">
        いじめ・嫌がらせの報告と、データの削除などの依頼が届いたら、登録した端末にすぐ知らせます。通知に本文や連絡先は入りません。
      </p>
      {support === "ios-browser" ? (
        <p className="small">
          iPhone・iPad
          では、このページを共有ボタンから「ホーム画面に追加」し、そこから開くと登録できます。
        </p>
      ) : support === "denied" ? (
        <p className="small">
          この端末では、たこ診の通知が止められています。端末やブラウザの設定で許可してください。
        </p>
      ) : support === "unsupported" ? (
        <p className="small">このブラウザは通知に対応していません。</p>
      ) : endpoint ? (
        <div className="btn-row">
          <button
            type="button"
            className="btn secondary small"
            disabled={busy}
            onClick={() => void test()}
          >
            試しに送る
          </button>
          <button
            type="button"
            className="btn ghost small"
            disabled={busy}
            onClick={() => void disable()}
          >
            通知をやめる
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="btn secondary"
          disabled={busy || support === null}
          onClick={() => void enable()}
        >
          この端末で通知を受け取る
        </button>
      )}
      {msg && (
        <p className="small" role="status">
          {msg}
        </p>
      )}
    </section>
  );
}

// 止める・再開するを切りかえる欄（作成・販売で使う）
function PauseCard({
  api,
  path,
  confirmText,
  title,
  note,
  stopLabel,
  resumeLabel,
}: {
  api: Api;
  path: "/creation" | "/sales";
  confirmText: string;
  title: string;
  note: string;
  stopLabel: string;
  resumeLabel: string;
}) {
  const [paused, setPaused] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void api<{ paused?: boolean }>(path)
      .then((r) => {
        if (alive && r.status === 200) setPaused(r.data.paused === true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [api, path]);

  if (paused === null) return null;

  async function toggle() {
    if (!paused && !window.confirm(confirmText)) return;
    setBusy(true);
    const r = await api<{ paused?: boolean }>(path, {
      method: "PATCH",
      body: JSON.stringify({ paused: !paused }),
    }).catch(() => null);
    setBusy(false);
    if (r?.status === 200) setPaused(r.data.paused === true);
    else window.alert("切りかえられませんでした。もう一度試してください");
  }

  return (
    <section className="card stack">
      <b>
        {title}：{paused ? "止めています" : "受付中"}
      </b>
      <p className="muted small">{note}</p>
      <button
        type="button"
        className={paused ? "btn" : "btn danger"}
        disabled={busy}
        onClick={() => void toggle()}
      >
        {paused ? resumeLabel : stopLabel}
      </button>
    </section>
  );
}

export function CreationCard({ api }: { api: Api }) {
  return (
    <PauseCard
      api={api}
      path="/creation"
      title="新しい診断の作成"
      note="大量に作られているときなどに使います。すでにある診断への回答と結果は止まりません。"
      confirmText="新しい診断の作成を止めます。すでにある診断への回答と結果は、そのまま使えます。よろしいですか？"
      stopLabel="新しい作成を止める"
      resumeLabel="作成を再開する"
    />
  );
}

// くわしい分析の新しい販売（§4.11）
export function SalesCard({ api }: { api: Api }) {
  return (
    <PauseCard
      api={api}
      path="/sales"
      title="有料の新しい販売（特典つきの応援・くわしい分析）"
      note="止めているあいだ、結果の画面に案内と支払いのボタンを出しません。すでに買った人は、期限まで見られます。再開すると、2027年1月11日までは「特典つきの応援」（300・500・1,000 円）、12日 0 時からは「くわしい分析」（500 円）を、自動で切りかえて売ります。"
      confirmText="有料の新しい販売を止めます。すでに買った人は、そのまま見られます。よろしいですか？"
      stopLabel="新しい販売を止める"
      resumeLabel="販売を再開する"
    />
  );
}
