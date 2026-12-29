"use client";
// くわしい分析「友達との答え合わせ」の案内と、中身の説明・申し込み（仕様書 §4.11）。
// 友達の答えを読んだ直後（「友達の多くがうなずいた行動」のすぐ下）に置く。
// 押しつけないための決まり：値段と「1 回だけ」を入口に書く・これまでの結果は無料のままと書く・
// 急がせる言い方や本当でない表示はしない・「今回は閉じる」で 30 日すすめない（探した人のための文字 1 行だけ残す）。
// 「ちがった質問が何問」とは出さない（数の変わり方から、友達の答えをしぼり込めるため）
import { useEffect, useRef, useState } from "react";
import { hostApi, safeGet, safeSet, useClientValue } from "@/lib/client";
import type { PremiumOffer } from "@/lib/stripe";
import {
  AGE_LABEL,
  PAYMENT_TERMS,
  PRODUCT_NAME,
  jstMonthDay,
  premiumSellable,
  type AgeGroup,
} from "@/lib/premiumTerms";

export const DISMISS_KEY = "takoshin:support-dismissed";
// Stripe から戻ったときに、どの結果の画面へ戻るか（管理用の鍵を Stripe に渡さないため、端末に覚えておく）
export const RETURN_KEY = "takoshin:premium-return";
// 支払いのあと、はじめて結果の画面へ戻ったときに「開きました」と知らせるための印
export const OPENED_KEY = "takoshin:premium-opened";
export const HIDE_DAYS = 30;

export function sendOfferEvent(
  hostKey: string,
  event: string,
  value?: string,
): Promise<unknown> {
  return hostApi("/offer", hostKey, {
    method: "POST",
    body: JSON.stringify(value === undefined ? { event } : { event, value }),
    // 支払いのページから戻った直後に画面を移っても届くように
    keepalive: true,
  }).catch(() => null);
}

export interface OfferCardProps {
  hostKey: string;
  typeName: string;
  n: number;
  offer: PremiumOffer | null;
  premium: boolean;
  hasSelf: boolean;
  // 自己回答の画面へのリンク（自己回答ができる診断だけ）
  selfHref: string | null;
  splitMark: boolean | null;
  // 友達 1 人ずつの見え方の図を出せるか
  hasDots: boolean;
  // 人数をふやせるか（ふやせるなら、少ない人数の診断で先にすすめる）
  canRaise: boolean;
  daysLeft: number | null;
  deleteAt: string | null;
  // 結果発表の演出が終わっているか（演出の裏で「画面に入った」と数えない）
  ready: boolean;
  onChange: () => void;
}

export function OfferCard(props: OfferCardProps) {
  const { hostKey, offer, premium, hasSelf, selfHref, splitMark, ready } =
    props;
  const recentlyClosed = useClientValue(
    () =>
      Date.now() - (Number(safeGet<number>(DISMISS_KEY, 0)) || 0) <
      HIDE_DAYS * 24 * 60 * 60 * 1000,
    true,
  );
  const [closed, setClosed] = useState(false);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLElement | null>(null);

  const shown = !premium && offer !== null && premiumSellable(props.daysLeft);
  const quiet = closed || recentlyClosed;
  // すすめるのは、見方の向きが分かれた質問がある診断と、まだ自分で答えていない診断（無料の自己回答を先に）だけ
  const pitch = hasSelf
    ? splitMark === true
      ? "diff"
      : "none"
    : selfHref
      ? "self"
      : "line";
  const card = shown && !quiet && (pitch === "diff" || pitch === "self");

  // 案内が半分以上、画面に入ったことを 1 回だけ数える
  useEffect(() => {
    const el = boxRef.current;
    if (!card || !ready || !el || typeof IntersectionObserver === "undefined")
      return;
    const io = new IntersectionObserver(
      (es) => {
        if (!es.some((e) => e.isIntersecting)) return;
        io.disconnect();
        void sendOfferEvent(hostKey, "viewed");
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [card, ready, hostKey]);

  if (!shown || !offer) return null;
  const yen = `${offer.price.toLocaleString("ja-JP")} 円`;

  // 案内のカードで何かを押したなら、見てはいる（半分見える前に押されると、上の数え方ではもれるため）
  function markViewed() {
    if (card) void sendOfferEvent(hostKey, "viewed");
  }

  function show() {
    setOpen(true);
    markViewed();
    void sendOfferEvent(hostKey, "detail");
  }

  if (open)
    return (
      <OfferDetail {...props} offer={offer} onClose={() => setOpen(false)} />
    );

  // 文字 1 行の入口（すすめない診断・閉じたあと）
  const line = (
    <button type="button" className="link-btn offer-line" onClick={show}>
      くわしい分析（有料・{yen}）の中身を見る
    </button>
  );
  if (!card)
    return (
      <section className="stack-tight">
        {!quiet && pitch === "none" && splitMark === false && (
          <p className="muted small">
            自分と友達で、見方がはっきり分かれた質問は、今回は見つかりませんでした。
          </p>
        )}
        <p className="small">{line}</p>
      </section>
    );

  return (
    <section className="card stack offer-card" ref={boxRef}>
      {pitch === "diff" ? (
        <>
          <h2 className="section-title">
            自分の見方と、友達の見方。どの行動でちがった？
          </h2>
          <p>
            4
            つの軸のちがいは、「周りと自分の比較」で見られます。くわしい分析では、質問ごとのちがいを読めます。
          </p>
          <button type="button" className="btn" onClick={show}>
            中身を見る（{yen}）
          </button>
          <p className="muted small">
            1 回払い・自動更新なし。ここまでの結果は、これからも無料です。1
            人ずつの答えは、買っても出ません。
          </p>
        </>
      ) : (
        <>
          <h2 className="section-title">自分の予想とは、合ってた？</h2>
          <p>
            同じ質問に自分でも答えると、4
            つの軸ごとに、友達の見方とくらべられます。
          </p>
          <a href={selfHref!} className="btn">
            自分でも答えてくらべる（無料）
          </a>
          <p className="small">{line}</p>
        </>
      )}
      <button
        type="button"
        className="btn ghost small"
        onClick={() => {
          safeSet(DISMISS_KEY, Date.now());
          setClosed(true);
          markViewed();
          void sendOfferEvent(hostKey, "closed");
        }}
      >
        今回は閉じる
      </button>
    </section>
  );
}

// 中身の説明と申し込み。見本 → 開くもの・開かないもの → 条件 → 支払い の順
function OfferDetail({
  hostKey,
  typeName,
  n,
  offer,
  hasSelf,
  selfHref,
  splitMark,
  hasDots,
  canRaise,
  daysLeft,
  deleteAt,
  onChange,
  onClose,
}: OfferCardProps & { offer: PremiumOffer; onClose: () => void }) {
  const [age, setAge] = useState<AgeGroup | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  // 開いたら見出しへ移る（読み上げの人にも、切りかわったことが分かるように）
  useEffect(() => titleRef.current?.focus({ preventScroll: true }), []);
  const yen = `${offer.price.toLocaleString("ja-JP")} 円`;

  async function checkout() {
    setBusy(true);
    setError(null);
    const r = await hostApi<{ url?: string; status?: string }>(
      "/premium",
      hostKey,
      { method: "POST", body: JSON.stringify({ age }) },
    ).catch(() => null);
    if (r?.ok && r.data.url) {
      try {
        window.sessionStorage.setItem(RETURN_KEY, window.location.href);
      } catch {
        // 覚えられなくても、支払いのあとで結果の画面を開き直せば開いている
      }
      window.location.href = r.data.url;
      return;
    }
    setBusy(false);
    const status = r?.data.status;
    // 前に開いた支払いのページで払われていて、知らせを待っている（新しいページは作らない）
    if (status === "processing")
      return setError(
        "支払いを確かめています。少し待ってから、このページを読み込み直してください",
      );
    if (status === "too_late" || status === "unavailable") {
      setError(
        status === "too_late"
          ? "保存期限が近いため、この診断では申し込めません"
          : "いま、新しい申し込みを止めています",
      );
      return onChange();
    }
    // 問い合わせのときに原因を調べられるよう、返事の番号を添える（中身は運営者の記録に残る）
    setError(
      `支払いのページを開けませんでした。もう一度試してください（${r ? `${r.status} ${status ?? ""}`.trim() : "通信できませんでした"}）`,
    );
  }

  return (
    <section className="card stack offer-card">
      <h2 className="section-title" ref={titleRef} tabIndex={-1}>
        {PRODUCT_NAME}
      </h2>
      <p>
        自分の答えと友達の答えを、質問ごとにくらべて読めます。{yen}
        ・1 回だけの支払いです。
      </p>

      <figure className="offer-sample">
        <figcaption className="muted small">
          見本（架空の人の例です。あなたの結果ではありません）
        </figcaption>
        <p>『決めたことは、最後までやりきる』</p>
        <div className="analysis-bar" aria-hidden="true">
          <span style={{ width: "80%", background: "var(--gc)" }} />
          <span style={{ width: "20%", background: "var(--line)" }} />
        </div>
        <p className="small">
          自分の答え：ちがう ／ 友達 5 人のうち 4 人が「そう思う」
        </p>
      </figure>

      <h3 className="purchase-terms-title">あなたの診断で開くもの</h3>
      <ul className="small offer-list">
        <li>
          <b>自分と友達で、見方が分かれた質問</b>
          {hasSelf ? (
            splitMark === false ? (
              "：今回は、はっきり分かれた質問は見つかりませんでした"
            ) : (
              ""
            )
          ) : selfHref ? (
            <>
              ：自分の答えがまだないので、いまは開きません。
              <a href={selfHref}>自分でも答える（無料）</a>
              と開きます。買ったあとでも答えられます
            </>
          ) : (
            "：この診断には自分の答えがないので、開きません"
          )}
        </li>
        <li>
          <b>ジョハリの窓</b>
          ：自分も友達もそう思うところ・自分では気づいていないところ
          {hasSelf ? "" : "（自分の答えが要ります）"}
        </li>
        <li>
          <b>4 つの軸の読み解き</b>：友達の見方が、どうそろい、どう分かれたか
        </li>
        <li>
          <b>質問ごとの答えの数</b>：意見がそろった質問・分かれた質問など（3
          人以上が答えた質問だけ）
        </li>
        {hasDots && (
          <li>
            <b>友達の見え方の図</b>：4
            つの軸で、友達の見方がどう散らばったか（名前は出ません）
          </li>
        )}
        <li>
          付録：{typeName}タイプに共通の読み物（約 5,000
          字。あなたの友達の答えから作ったものではありません）
        </li>
      </ul>

      <h3 className="purchase-terms-title">開かないもの</h3>
      <ul className="small offer-list">
        <li>
          だれが何と答えたか・質問への 1
          人ずつの答え（有料でも見せません。友達との約束です）
        </li>
        {!hasDots && (
          <li>友達の見え方の図（友達が 10 人以上の診断だけの図です）</li>
        )}
      </ul>

      {n <= 4 && canRaise && (
        <p className="notice small">
          人数をふやすなら、買う前に。友達が {n}{" "}
          人だと、出せる質問が少ないことがあります。買ったあとは、この診断の人数をふやせません。
        </p>
      )}

      {/* 申し込みの前に、大事な条件をまとめて見せる（特定商取引法の最終確認の表示） */}
      <h3 className="purchase-terms-title">お申し込みの前に</h3>
      <dl className="purchase-terms small">
        <dt>代金</dt>
        <dd>{yen}（税込）・1 回だけ（自動更新はありません）</dd>
        <dt>支払いの時期と方法</dt>
        <dd>{PAYMENT_TERMS}</dd>
        <dt>見られる時期</dt>
        <dd>支払いが済みしだい、この結果の画面で</dd>
        <dt>見られる期間</dt>
        <dd>
          {daysLeft !== null && deleteAt
            ? `${jstMonthDay(deleteAt)}まで（あと ${daysLeft} 日）`
            : "結果が出てから 180 日まで"}
          。この診断を消すと、見られなくなります
        </dd>
        <dt>人数</dt>
        <dd>支払うと、この診断の人数はふやせません</dd>
        <dt>返金</dt>
        <dd>
          内容の性質上、提供したあとの返金・取り消しはできません（見られないときは返金します）
        </dd>
      </dl>

      <fieldset className="offer-age small">
        <legend>年齢を選んでください</legend>
        {(Object.keys(AGE_LABEL) as AgeGroup[]).map((k) => (
          <label className="check" key={k}>
            <input
              type="radio"
              name="offer-age"
              checked={age === k}
              onChange={() => setAge(k)}
            />
            {AGE_LABEL[k]}
          </label>
        ))}
      </fieldset>
      <button
        type="button"
        className="btn"
        onClick={() => void checkout()}
        disabled={busy || age === null}
      >
        {busy
          ? "支払いのページを開いています…"
          : `${yen}で、くわしい分析を読む`}
      </button>
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
      <p className="muted small">
        支払いは Stripe
        のページで行います（カードの情報はたこ診に届きません）。選んだ年齢の区分と日時は、支払いの記録として残します。
        <a href="/legal">特定商取引法に基づく表記</a>・
        <a href="/terms">利用規約</a>・<a href="/privacy">プライバシー</a>
      </p>
      <button type="button" className="btn ghost small" onClick={onClose}>
        説明を閉じる
      </button>
    </section>
  );
}
