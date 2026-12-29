"use client";
// 応援のお願いと、有料の「特典つきの応援」の申し込み（仕様書 §4.11）。規約の改定の効力日（src/lib/revision.ts）より前だけ出し、
// 効力日からは OfferCard（くわしい分析）に入れかわる。効力日を過ぎたら、このファイルごと消す。
// 「応援する」を押すと、同じ場所に、値段・内容・見られる期間・返金できないことを出してから、支払いのページへ進む。
// 押しつけないための決まり：受け取ったものと使い道を正直に書く・これまでの結果は応援しなくても見られると書く・
// 罪悪感をあおる言い方や急がせる言い方はしない・「今回は閉じる」で 30 日出さない
import { useEffect, useRef, useState } from "react";
import { getType, type TypeCode } from "@/data/framework";
import { hostApi, safeGet, safeSet, useClientValue } from "@/lib/client";
import {
  MIN_PREMIUM_DAYS,
  PAYMENT_TERMS,
  SUPPORT_INITIAL_YEN,
  jstMonthDay,
  premiumSellable,
} from "@/lib/premiumTerms";
import { DISMISS_KEY, HIDE_DAYS, RETURN_KEY } from "./OfferCard";
import { Octopus } from "./Octopus";

// 金額の呼び名（安い順）
function tierName(i: number, count: number): string {
  if (count === 1) return "応援";
  if (i === 0) return "ちょっと応援";
  if (i === count - 1) return "たっぷり応援";
  return "しっかり応援";
}

// 金額を選ぶ。はじめは真ん中の金額を選んでおく（運営者が決めた初期値）。選んでいる金額を少し大きく見せる（特定の金額を大きくするのではない）。「おすすめ」などの言葉は使わない。
// どの金額でも特典は同じと、すぐ下に書く（高い金額のほうが特典がよいと誤解させない）
function AmountPicker({
  tiers,
  value,
  onChange,
  pickerRef,
}: {
  tiers: number[];
  value: number;
  onChange: (n: number) => void;
  pickerRef: React.RefObject<HTMLDivElement | null>;
}) {
  return (
    <div
      ref={pickerRef}
      className="amount-picker"
      role="radiogroup"
      aria-label="応援する金額"
      tabIndex={-1}
    >
      {tiers.map((n, i) => {
        // WAI-ARIA のラジオのまとまり：Tab で入るのは選んでいる 1 つだけ（選んでいなければ先頭）。
        // 中では ←→↑↓ で隣を選び（端から反対の端へ回る）、Home・End で先頭・最後を選ぶ
        const selected = tiers.includes(value) ? value === n : i === 0;
        const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
          const last = tiers.length - 1;
          const next =
            e.key === "ArrowRight" || e.key === "ArrowDown"
              ? i === last
                ? 0
                : i + 1
              : e.key === "ArrowLeft" || e.key === "ArrowUp"
                ? i === 0
                  ? last
                  : i - 1
                : e.key === "Home"
                  ? 0
                  : e.key === "End"
                    ? last
                    : null;
          if (next === null) return;
          e.preventDefault();
          onChange(tiers[next]);
          pickerRef.current
            ?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
            [next]?.focus();
        };
        return (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            tabIndex={selected ? 0 : -1}
            className={`amount-option${value === n ? " selected" : ""}`}
            onClick={() => onChange(n)}
            onKeyDown={onKeyDown}
          >
            <span className="amount-yen">
              {n.toLocaleString("ja-JP")}
              <small> 円</small>
            </span>
            <span className="amount-name">{tierName(i, tiers.length)}</span>
          </button>
        );
      })}
    </div>
  );
}

function sendSupport(hostKey: string, event: "seen" | "gift" | "closed") {
  void hostApi("/support", hostKey, {
    method: "POST",
    body: JSON.stringify({ event }),
  }).catch(() => null);
}

export function SupportCard({
  code,
  n,
  hostKey,
  tiers,
  daysLeft,
  deleteAt,
  onChange,
}: {
  code: TypeCode;
  n: number;
  hostKey: string;
  // 選べる金額（安い順）
  tiers: number[];
  // 保存期限までの残り日数（切り上げ）と、その日時。特典を見られる期間として出す
  daysLeft: number | null;
  deleteAt: string | null;
  onChange: () => void;
}) {
  const recentlyClosed = useClientValue(
    () =>
      Date.now() - (Number(safeGet<number>(DISMISS_KEY, 0)) || 0) <
      HIDE_DAYS * 24 * 60 * 60 * 1000,
    true,
  );
  const [closed, setClosed] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [amount, setAmount] = useState(SUPPORT_INITIAL_YEN);
  // 18 歳以上か、保護者の同意を得ているか（未成年の支払いの取り消しを防ぐため、支払いの前に確かめる）
  const [adult, setAdult] = useState(false);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  // 特典を見られる期間が短い診断では、はじめからお願いしない
  const hidden = closed || recentlyClosed || !premiumSellable(daysLeft);
  // 応援のお願いを見たことを記録する（/admin の集計用。同じ診断は 1 回だけ数える）
  useEffect(() => {
    if (!hidden) sendSupport(hostKey, "seen");
  }, [hidden, hostKey]);
  // 開いた中身の見出しへ、読み上げとキーボードの位置を移す
  useEffect(() => {
    if (open) titleRef.current?.focus();
  }, [open]);
  if (hidden) return null;

  const typeName = getType(code).name;
  const period =
    daysLeft !== null && deleteAt
      ? `${jstMonthDay(deleteAt)}まで（あと ${daysLeft} 日）`
      : "結果が出てから 180 日まで";

  async function checkout() {
    setBusy(true);
    setError(null);
    const r = await hostApi<{ url?: string; status?: string }>(
      "/premium",
      hostKey,
      { method: "POST", body: JSON.stringify({ amount }) },
    ).catch(() => null);
    if (r?.ok && r.data.url) {
      try {
        window.sessionStorage.setItem(RETURN_KEY, window.location.href);
      } catch {
        // 覚えられなくても、支払いのあとで結果の画面を開き直せば特典は開いている
      }
      window.location.href = r.data.url;
      return;
    }
    setBusy(false);
    // 前に開いた支払いのページで払われていて、知らせを待っている（新しいページは作らない）
    if (r?.data.status === "processing")
      return setError(
        "支払いを確かめています。少し待ってから、このページを読み込み直してください",
      );
    if (r?.data.status === "too_late") {
      onChange();
      return setError(
        `保存期限まで ${MIN_PREMIUM_DAYS} 日に満たないため、この診断では受け付けていません`,
      );
    }
    // 開いているあいだに、販売が止まった・新しい商品に切りかわった
    if (r?.data.status === "unavailable" || r?.data.status === "invalid")
      return setError(
        "いまは申し込めません。このページを読み込み直してください（支払いはされていません）",
      );
    // 問い合わせのときに原因を調べられるよう、返事の番号を添える（中身は運営者の記録に残る）
    setError(
      `支払いのページを開けませんでした。もう一度試してください（${r ? `${r.status} ${r.data.status ?? ""}`.trim() : "通信できませんでした"}）`,
    );
  }

  const header = (title: string) => (
    <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
      <Octopus code={code} size={64} />
      <h2 className="support-title" ref={titleRef} tabIndex={-1}>
        {title}
      </h2>
    </div>
  );

  if (!open)
    return (
      <section className="card stack support-card">
        {header("結果、楽しんでもらえた？")}
        <p>
          友達 {n}{" "}
          人の答えをまとめたこの結果は、無料・広告なし・登録なしでお届けしています。もし楽しんでもらえたら、
          <b>特典つきの応援（有料）</b>
          をしてもらえるとうれしいです。いただいた応援は、サーバー代と新しい機能づくりに使います。
        </p>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setOpen(true);
            sendSupport(hostKey, "gift");
          }}
        >
          応援する（{tiers[0].toLocaleString("ja-JP")} 円から）
        </button>
        <p className="muted small">
          押すと、特典の中身と金額を見られます（まだ支払いはありません）。この結果は、応援しなくてもすべて見られます。
        </p>
        <button
          type="button"
          className="btn ghost small"
          onClick={() => {
            safeSet(DISMISS_KEY, Date.now());
            setClosed(true);
            sendSupport(hostKey, "closed");
          }}
        >
          今回は閉じる
        </button>
      </section>
    );

  return (
    <section className="card stack support-card enter">
      {header("特典つきの応援（有料）")}
      <p>応援してくれたら、お礼にこの 3 つを届けます。</p>
      <ul className="small offer-list">
        <li>
          <b>くわしい分析</b>
          ：あなたの友達の答えから組み立てた読み解き・くわしいデータと、
          {typeName}
          タイプに共通の読み物
        </li>
        <li>
          <b>タコ占いの合言葉</b>：<a href="/uranai">タコ占い</a>
          の裏面を開けます（娯楽の占いで、内容に根拠はありません）
        </li>
        <li>
          <b>サポーターのシール</b>：金の枠のシェア画像に入れられます
        </li>
      </ul>
      <AmountPicker
        tiers={tiers}
        value={amount}
        onChange={setAmount}
        pickerRef={pickerRef}
      />
      <p className="muted small center">特典はどの金額でも同じです。</p>
      {/* 申し込みの前に、大事な条件をまとめて見せる（特定商取引法の最終確認の表示）。
          くだけた文から条件に切りかわるところに見出しを置く */}
      <h3 className="purchase-terms-title">お申し込みの前に</h3>
      <dl className="purchase-terms small">
        <dt>代金</dt>
        <dd>{amount.toLocaleString("ja-JP")} 円（税込）・1 回だけ</dd>
        <dt>支払いの時期と方法</dt>
        <dd>{PAYMENT_TERMS}</dd>
        <dt>見られる時期</dt>
        <dd>支払いが済みしだい、この結果の画面で</dd>
        <dt>見られる期間</dt>
        <dd>{period}。この診断を消すと、特典も見られなくなります</dd>
        <dt>人数</dt>
        <dd>支払うと、この診断の人数はふやせません</dd>
        <dt>返金</dt>
        <dd>
          内容の性質上、提供したあとの返金・取り消しはできません（特典が見られないときは返金します）
        </dd>
      </dl>
      <label className="check small">
        <input
          type="checkbox"
          checked={adult}
          onChange={(e) => setAdult(e.target.checked)}
        />
        18 歳以上です（18 歳未満の方は、保護者の同意を得ています）
      </label>
      <button
        type="button"
        className="btn"
        onClick={() => void checkout()}
        disabled={busy || !adult}
      >
        {busy
          ? "支払いのページを開いています…"
          : `${amount.toLocaleString("ja-JP")} 円で特典つきの応援をする`}
      </button>
      <p className="muted small">
        支払いは Stripe のページで行います（カードの情報はたこ診に届きません）。
        <a href="/legal">特定商取引法に基づく表記</a>・
        <a href="/terms">利用規約</a>
      </p>
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        className="btn ghost small"
        onClick={() => setOpen(false)}
      >
        説明を閉じる
      </button>
    </section>
  );
}
