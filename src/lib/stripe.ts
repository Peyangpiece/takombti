// くわしい分析の支払い（Stripe）。仕様書 §4.11。
// - 支払いのページ（Checkout）は Stripe が出す。カードの番号などは、たこ診を通らない
// - Stripe に渡すのは、金額・商品・どの診断のものかを示す診断の ID だけ（管理用の鍵・年齢の区分は渡さない）
// - 支払いが済んだことは、Stripe からの知らせ（Webhook）の署名を確かめてから信じる
// 使うには STRIPE_SECRET_KEY・STRIPE_WEBHOOK_SECRET と、販売者の表示（src/data/seller.ts）がいる

import { createHmac, timingSafeEqual } from "node:crypto";
import { recordOffer } from "./offerStats";
import { recordSupport } from "./supportStats";
import { getDb } from "./db";
import { SELLER, sellerReady } from "../data/seller";
import { newFortuneCode } from "./fortune";
import {
  PAYMENT_TERMS,
  PREMIUM_PRICE_YEN,
  PRODUCT_ID,
  PRODUCT_NAME,
  TERMS_VERSION,
  type AgeGroup,
} from "./premiumTerms";

export interface PremiumOffer {
  price: number;
}

const validYen = (n: number) => Number.isInteger(n) && n >= 50 && n <= 10000;

// くわしい分析を売る用意（鍵と販売者の表示）があるか
export function premiumOffer(
  env: Record<string, string | undefined> = process.env,
  seller = SELLER,
): PremiumOffer | null {
  return env.STRIPE_SECRET_KEY &&
    env.STRIPE_WEBHOOK_SECRET &&
    sellerReady(seller)
    ? { price: PREMIUM_PRICE_YEN }
    : null;
}

// Stripe への問い合わせは 10 秒で打ち切る（応えないまま、診断の行の鍵を持ち続けないように）
export const STRIPE_TIMEOUT_MS = 10_000;

function stripeFetch(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<Response | null> {
  return fetchImpl(url, {
    ...init,
    signal: AbortSignal.timeout(STRIPE_TIMEOUT_MS),
  }).catch(() => null);
}

// Stripe に断られたときの理由を記録に残す（Workers Logs）。鍵や利用者の情報は入れず、Stripe の返す種類・コード・項目名・文だけ
async function logStripeFailure(
  what: string,
  res: Response | null,
): Promise<void> {
  if (!res) {
    console.error(`stripe: ${what} failed: no response (timeout or network)`);
    return;
  }
  const body = (await res.json().catch(() => null)) as {
    error?: {
      type?: unknown;
      code?: unknown;
      param?: unknown;
      message?: unknown;
    };
  } | null;
  const e = body?.error;
  console.error(
    `stripe: ${what} failed: ${res.status} ${String(e?.type ?? "")} ${String(e?.code ?? "")} ${String(e?.param ?? "")} ${String(e?.message ?? "").slice(0, 300)}`,
  );
}

// 売るもの：analysis（くわしい分析）か、改定の効力日より前の support（特典つきの応援。§4.11）
export type SaleKind = "analysis" | "support";
const SALE_TEXT: Record<SaleKind, { name: string; terms: string }> = {
  analysis: {
    name: `たこ診 ${PRODUCT_NAME}`,
    terms: `支払い：${PAYMENT_TERMS}。デジタルの読み物のため、提供したあとの返金・取り消しはできません（見られないときは返金します）。結果が出てから 180 日まで見られ、診断を消すと見られなくなります。支払うと、この診断の人数はふやせません。`,
  },
  support: {
    name: "たこ診 特典つきの応援（くわしい分析・タコ占いの合言葉）",
    terms: `支払い：${PAYMENT_TERMS}。デジタルの特典のため、提供したあとの返金・取り消しはできません（特典が見られないときは返金します）。特典は結果が出てから 180 日まで見られ、診断を消すと見られなくなります。支払うと、この診断の人数はふやせません。`,
  },
};

// Stripe の支払いのページを作り、そのアドレスと ID を返す
export async function createCheckoutSession(
  surveyId: string,
  origin: string,
  price: number,
  secretKey = process.env.STRIPE_SECRET_KEY ?? "",
  fetchImpl: typeof fetch = fetch,
  kind: SaleKind = "analysis",
): Promise<{ url: string; id: string } | null> {
  const body = new URLSearchParams({
    mode: "payment",
    // 支払いの方法は送らない（API の版 2026-09-30 から payment_method_types は受け付けられない）。
    // カードだけにするのは、Stripe の管理画面の「支払い方法」の設定で行う（README）
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "jpy",
    "line_items[0][price_data][unit_amount]": String(price),
    "line_items[0][price_data][product_data][name]": SALE_TEXT[kind].name,
    // 支払いのボタンのそばに、大事な条件をもう一度出す（特定商取引法の最終確認の表示）
    "custom_text[submit][message]": SALE_TEXT[kind].terms,
    client_reference_id: surveyId,
    "metadata[survey_id]": surveyId,
    // 特典つきの応援には商品の印を付けない（知らせを受けたとき、印がなければタコ占いの合言葉も作る）
    ...(kind === "analysis" ? { "metadata[product]": PRODUCT_ID } : {}),
    // 選んだ金額を覚えておく。知らせを受けたとき、いまの設定ではなく、この金額と払われた金額をくらべる
    // （あとで金額の設定を変えても、払われた支払いを見落とさないため）
    "metadata[amount_yen]": String(price),
    // 戻り先には管理用の鍵を入れない。戻ったあと、端末に覚えた行き先へ移る
    success_url: `${origin}/h/thanks`,
    cancel_url: `${origin}/h/thanks?canceled=1`,
  });
  const res = await stripeFetch(
    fetchImpl,
    "https://api.stripe.com/v1/checkout/sessions",
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${secretKey}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body,
    },
  );
  if (!res?.ok) {
    await logStripeFailure("create checkout", res);
    return null;
  }
  const data = (await res.json().catch(() => null)) as {
    url?: unknown;
    id?: unknown;
  } | null;
  return typeof data?.url === "string" &&
    data.url.startsWith("https://") &&
    typeof data.id === "string"
    ? { url: data.url, id: data.id }
    : null;
}

export async function createCheckout(
  surveyId: string,
  origin: string,
  price: number,
  secretKey = process.env.STRIPE_SECRET_KEY ?? "",
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  return (
    (await createCheckoutSession(surveyId, origin, price, secretKey, fetchImpl))
      ?.url ?? null
  );
}

// 前に作った支払いのページを閉じる（2 つのタブで開いた支払いのページの両方で払われないように）。
// closed：閉じた（もう閉じていた・Stripe にない）／paid：もう払われている（知らせが届く前のことがある）／
// unknown：確かめられなかった（Stripe が応えないなど）
export async function closeCheckout(
  id: string,
  secretKey = process.env.STRIPE_SECRET_KEY ?? "",
  fetchImpl: typeof fetch = fetch,
): Promise<"closed" | "paid" | "unknown"> {
  if (!/^cs_[A-Za-z0-9_]+$/.test(id)) return "closed";
  const base = `https://api.stripe.com/v1/checkout/sessions/${id}`;
  const headers = { authorization: `Bearer ${secretKey}` };
  const expired = await stripeFetch(fetchImpl, `${base}/expire`, {
    method: "POST",
    headers,
  });
  if (expired?.ok) return "closed";
  // 閉じられなかった：もう払われたか、もう閉じていたか。ページの状態を確かめる
  const got = await stripeFetch(fetchImpl, base, { method: "GET", headers });
  // 鍵を替えたなどで、Stripe にそのページがない
  if (got?.status === 404) return "closed";
  if (!got?.ok) {
    await logStripeFailure("retrieve checkout", got);
    return "unknown";
  }
  const s = (await got.json().catch(() => null)) as {
    status?: unknown;
    payment_status?: unknown;
  } | null;
  if (s?.status === "complete" || s?.payment_status === "paid") return "paid";
  if (s?.status === "expired") return "closed";
  console.error(
    `stripe: previous checkout still open after expire: ${String(s?.status)} ${String(s?.payment_status)}`,
  );
  return "unknown";
}

// 支払いのページを開いた結果。processing：前のページで払われていて、知らせを待っている
export type CheckoutStart = { url: string } | { processing: true } | null;

// 支払いのページを開く。age が null なら「特典つきの応援」（年齢の区分は、いまのプライバシーポリシーにないので残さない）。
// 同じ診断で前に作ったページがあれば先に閉じ、新しいページの ID を覚える
export async function startCheckout(
  surveyId: string,
  origin: string,
  price: number,
  age: AgeGroup | null,
  fetchImpl: typeof fetch = fetch,
  now = new Date(),
): Promise<CheckoutStart> {
  const db = await getDb();
  // 2 つのタブでほぼ同時に押されても、前のページを閉じてから作る順に並ぶよう、診断の行を押さえて進める。
  // Stripe への問い合わせは 1 つ 10 秒で打ち切るので、鍵を長く持ち続けることはない
  return db.transaction(async (tx): Promise<CheckoutStart> => {
    const { rows } = await tx.query<{ checkout_session_id: string | null }>(
      `select checkout_session_id from surveys where id = $1 for update`,
      [surveyId],
    );
    const prev = rows[0]?.checkout_session_id;
    if (prev) {
      const closed = await closeCheckout(prev, undefined, fetchImpl);
      // 前のページで払われていたら、新しいページは作らない（二重に払われないように）
      if (closed === "paid") return { processing: true };
      // 前のページを閉じられたか分からないうちは、新しいページを作らない
      if (closed === "unknown") return null;
    }
    const s = await createCheckoutSession(
      surveyId,
      origin,
      price,
      undefined,
      fetchImpl,
      age === null ? "support" : "analysis",
    );
    if (!s) return null;
    await tx.query(
      `update surveys set checkout_session_id = $2, checkout_age = $3,
              checkout_agreed_at = $4, checkout_terms = $5 where id = $1`,
      [surveyId, s.id, age, age && now, age && TERMS_VERSION],
    );
    return { url: s.url };
  });
}

// Stripe-Signature 見出し（t=時刻,v1=署名）を確かめる。5 分より古い知らせは受け付けない
export function verifyStripeSignature(
  payload: string,
  header: string | null,
  secret: string | undefined,
  now = Date.now(),
): boolean {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.split("="));
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!Number.isFinite(t) || sigs.length === 0) return false;
  if (Math.abs(now / 1000 - t) > 300) return false;
  const expected = createHmac("sha256", secret)
    .update(`${t}.${payload}`)
    .digest();
  return sigs.some((s) => {
    const got = Buffer.from(s ?? "", "hex");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

interface CheckoutSession {
  id?: unknown;
  payment_intent?: unknown;
  currency?: unknown;
  // 返金（charge）・支払いの取り消し（dispute）の知らせで使う
  refunded?: unknown;
  payment_status?: unknown;
  amount_total?: unknown;
  client_reference_id?: unknown;
  metadata?: { survey_id?: unknown; amount_yen?: unknown; product?: unknown };
}

// 本番の鍵（sk_live_。権限をしぼった鍵 rk_live_ も）か
export function isLiveKey(secretKey: string): boolean {
  return /^(sk|rk)_live_/.test(secretKey);
}

// 払われた金額が、たこ診が作った支払いのページの金額と合うか。
// 支払いのページを作るときに入れた metadata.amount_yen（たこ診のサーバーが入れたもの）とくらべ、いまの値段にはよらない
export function amountMatches(s: CheckoutSession): boolean {
  const amount = s.amount_total;
  if (s.currency !== "jpy" || typeof amount !== "number" || !validYen(amount))
    return false;
  return s.metadata?.amount_yen === String(amount);
}

// 支払いが済んだ知らせを受けて、その診断の特典を開く。同じ知らせが何度来ても 1 回だけ数える。
// 署名の正しい知らせで払われていれば、金額が合わなくても支払いは payments に残す（お金の記録をなくさないため）。
// そのときは特典を開かず、運営者が確かめて返金する。返金した支払いの知らせが送り直されても、特典は開かない。
// 全額の返金（charge.refunded）と、カード会社による支払いの取り消し（charge.dispute.created）の知らせでは、
// その支払いに返金の印を付け、ほかに有効な支払いがなければ特典を閉じる
export async function handleStripeEvent(
  event: {
    type?: unknown;
    livemode?: unknown;
    data?: { object?: CheckoutSession };
  },
  secretKey = process.env.STRIPE_SECRET_KEY ?? "",
): Promise<"opened" | "revoked" | "ignored"> {
  // 本番の鍵のときはテストの知らせを、テストの鍵のときは本番の知らせを信じない
  if (
    typeof event.livemode === "boolean" &&
    event.livemode !== isLiveKey(secretKey)
  )
    return "ignored";
  if (
    event.type === "charge.refunded" ||
    event.type === "charge.dispute.created"
  )
    return revokeByIntent(event.type, event.data?.object);
  if (
    event.type !== "checkout.session.completed" &&
    event.type !== "checkout.session.async_payment_succeeded"
  )
    return "ignored";
  const s = event.data?.object;
  // 診断の ID は、たこ診が支払いのページを作るときに入れた metadata だけを信じる。
  // client_reference_id は Payment Link などで訪問者が URL に付けられるため使わない
  const surveyId = s?.metadata?.survey_id;
  if (
    !s ||
    s.payment_status !== "paid" ||
    typeof s.id !== "string" ||
    typeof surveyId !== "string"
  )
    return "ignored";
  const sessionId = s.id;
  const amount = Number.isInteger(s.amount_total) ? Number(s.amount_total) : 0;
  const intent = typeof s.payment_intent === "string" ? s.payment_intent : null;
  const product = s.metadata?.product === PRODUCT_ID ? PRODUCT_ID : null;
  const matches = amountMatches(s);
  const db = await getDb();
  return db.transaction(async (tx) => {
    const exists = await tx.query<{
      checkout_session_id: string | null;
      checkout_age: string | null;
      checkout_agreed_at: Date | string | null;
      checkout_terms: string | null;
    }>(
      `select checkout_session_id, checkout_age, checkout_agreed_at, checkout_terms
         from surveys where id = $1`,
      [surveyId],
    );
    // 年齢の区分などは、この支払いのページを開いたときのものだけを写す
    const agreed =
      exists.rows[0]?.checkout_session_id === sessionId ? exists.rows[0] : null;
    const saved = await tx.query<{ refunded_at: Date | string | null }>(
      `insert into payments (session_id, survey_id, amount, payment_intent, product, age_group, agreed_at, terms_version)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (session_id) do update set payment_intent = coalesce(payments.payment_intent, excluded.payment_intent)
       returning refunded_at`,
      [
        sessionId,
        exists.rows.length > 0 ? surveyId : null,
        amount,
        intent,
        product,
        agreed?.checkout_age ?? null,
        agreed?.checkout_agreed_at ?? null,
        agreed?.checkout_terms ?? null,
      ],
    );
    if (exists.rows.length === 0) return "ignored" as const;
    if (!matches) {
      // 金額か通貨が合わない：特典は開かず、運営者が確かめられるよう決済の ID だけを記録に出す
      console.error(`stripe: amount mismatch, not opened: ${sessionId}`);
      return "ignored" as const;
    }
    // 返金・取り消しの済んだ支払いの知らせが送り直されたときは、特典を開き直さない
    const refunded =
      saved.rows[0]?.refunded_at != null ||
      (intent !== null &&
        (
          await tx.query(
            `select 1 from payments where payment_intent = $1 and refunded_at is not null`,
            [intent],
          )
        ).rows.length > 0);
    if (refunded) return "ignored" as const;
    // くわしい分析を開く。改定の前に作った支払いのページ（特典つきの応援）なら、約束どおりタコ占いの合言葉も作る
    await tx.query(
      `update surveys set premium_at = coalesce(premium_at, now()),
              fortune_code = coalesce(fortune_code, $2::text)
        where id = $1`,
      [surveyId, product ? null : newFortuneCode()],
    );
    await (product
      ? recordOffer(tx, surveyId, "paid")
      : recordSupport(tx, surveyId, "paid"));
    return "opened" as const;
  });
}

async function revokeByIntent(
  type: string,
  obj: CheckoutSession | undefined,
): Promise<"revoked" | "ignored"> {
  const intent = obj?.payment_intent;
  if (typeof intent !== "string") return "ignored";
  // 一部だけの返金では特典を閉じない
  if (type === "charge.refunded" && obj?.refunded !== true) return "ignored";
  const db = await getDb();
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<{ survey_id: string | null }>(
      `update payments set refunded_at = coalesce(refunded_at, now())
        where payment_intent = $1 returning survey_id`,
      [intent],
    );
    const surveyId = rows[0]?.survey_id;
    if (!surveyId) return "ignored" as const;
    await tx.query(
      `update surveys set premium_at = null, fortune_code = null
        where id = $1 and not exists (
          select 1 from payments where survey_id = $1 and refunded_at is null)`,
      [surveyId],
    );
    return "revoked" as const;
  });
}
