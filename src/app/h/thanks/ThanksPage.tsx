"use client";
// Stripe の支払いのページから戻る先（仕様書 §4.11）。
// 戻り先には管理用の鍵を入れていないので、支払いの前に端末に覚えた結果の画面へもどる。
// 支払いの知らせ（Webhook）が届いてくわしい分析が開くまで、少し待つ
import Link from "next/link";
import { useEffect, useState } from "react";
import { Header } from "@/components/Shell";
import { Octopus } from "@/components/Octopus";
import { OPENED_KEY, RETURN_KEY, sendOfferEvent } from "@/components/OfferCard";
import { hostApi } from "@/lib/client";

type State = "waiting" | "canceled" | "late" | "lost";

function returnUrl(): string | null {
  try {
    const v = window.sessionStorage.getItem(RETURN_KEY);
    return v && new URL(v).origin === window.location.origin ? v : null;
  } catch {
    return null;
  }
}

export function ThanksPage() {
  const [state, setState] = useState<State>("waiting");
  const [back, setBack] = useState<string | null>(null);

  useEffect(() => {
    const url = returnUrl();
    const canceled = new URLSearchParams(window.location.search).has(
      "canceled",
    );
    // 状態は、端末に覚えた行き先と支払いの結果を読んでから決める
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBack(url);
    const hostKey = url ? new URL(url).hash.slice(1) : "";
    if (canceled) {
      if (hostKey) void sendOfferEvent(hostKey, "canceled");
      return setState("canceled");
    }
    if (!hostKey) return setState("lost");
    let tries = 0;
    let stop = false;
    const tick = async () => {
      if (stop) return;
      tries += 1;
      const r = await hostApi<{ premium?: boolean }>("", hostKey).catch(
        () => null,
      );
      if (r?.data.premium) {
        try {
          window.sessionStorage.removeItem(RETURN_KEY);
          window.sessionStorage.setItem(OPENED_KEY, "1");
        } catch {
          // 何もしない
        }
        window.location.replace(url!);
        return;
      }
      if (tries >= 15) return setState("late");
      setTimeout(tick, 2000);
    };
    void tick();
    return () => {
      stop = true;
    };
  }, []);

  return (
    <main className="page stack center" style={{ paddingTop: 24 }}>
      <Header />
      <Octopus code="ESFJ" size={120} />
      {state === "waiting" && (
        <>
          {/* だれでもこのページを開けるので、支払いを確かめるまでは済んだと言い切らない */}
          <h1>支払いを確かめています</h1>
          <p>
            確かめられたら、結果の画面へ移ります（くわしい分析が開きます）。少しだけお待ちください…
          </p>
        </>
      )}
      {state === "canceled" && (
        <>
          <h1>支払いを取りやめました</h1>
          <p>お金はかかっていません。</p>
        </>
      )}
      {state === "late" && (
        <>
          <h1>確かめるのに時間がかかっています</h1>
          <p>
            支払いが済んでいれば、少しあとで結果の画面にくわしい分析が出ます。しばらくしても出ないときは、お問い合わせからご連絡ください。
          </p>
        </>
      )}
      {state === "lost" && (
        <>
          <h1>結果の画面を開いてね</h1>
          <p>
            支払いが済んでいれば、くわしい分析は、申し込んだ診断の結果の画面に出ます。トップの「つくった診断」か、保存した管理用リンクから結果の画面を開いてください。
          </p>
        </>
      )}
      {state !== "waiting" &&
        (back ? (
          <a href={back} className="btn">
            結果の画面へもどる
          </a>
        ) : (
          <Link href="/" className="btn">
            トップへ
          </Link>
        ))}
    </main>
  );
}
