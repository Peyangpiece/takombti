// くわしい分析の売り場の記録と集計（仕様書 §4.11）。診断ごとに 1 行。
// 行の ID は診断の ID とは別の乱数。診断を消すと、どの診断の記録かは分からなくなる。
// プライバシーポリシーの改定の効力日（src/lib/revision.ts）より前は、何も記録しない
import { randomBytes } from "node:crypto";
import { getDb, type Queryable } from "./db";
import { revisionInForce } from "./revision";
import { KEEP_SUPPORT_DAYS } from "./supportStats";
import { jstDay } from "./visits";

const DAY = 24 * 60 * 60 * 1000;

const COLUMN = {
  viewed: "viewed_at",
  detail: "detail_at",
  closed: "closed_at",
  checkout: "checkout_at",
  canceled: "canceled_at",
  paid: "paid_at",
} as const;
export type OfferEvent = keyof typeof COLUMN;

export const FEEDBACKS = ["good", "ok", "bad"] as const;
export type Feedback = (typeof FEEDBACKS)[number];

export function nBand(n: number): string {
  return n <= 4 ? "3-4" : n <= 9 ? "5-9" : "10+";
}

// その診断の記録の行の ID。なければ作る（同時に 2 つ届いても 1 行になるよう、先に結びついた行を使う）
async function recordId(
  q: Queryable,
  surveyId: string,
  now: Date,
): Promise<string | null> {
  const { rows } = await q.query<{
    offer_record_id: string | null;
    response_count: number;
    has_self: boolean;
  }>(
    `select offer_record_id, response_count, self_answers is not null as has_self
       from surveys where id = $1`,
    [surveyId],
  );
  const s = rows[0];
  if (!s) return null;
  if (s.offer_record_id) return s.offer_record_id;
  const fresh = randomBytes(12).toString("base64url");
  await q.query(
    `insert into offer_records (id, day, n_band, has_self) values ($1, $2, $3, $4)`,
    [fresh, jstDay(now), nBand(Number(s.response_count)), s.has_self],
  );
  const linked = await q.query<{ offer_record_id: string }>(
    `update surveys set offer_record_id = coalesce(offer_record_id, $2)
      where id = $1 returning offer_record_id`,
    [surveyId, fresh],
  );
  const id = linked.rows[0]?.offer_record_id ?? fresh;
  if (id !== fresh)
    await q.query(`delete from offer_records where id = $1`, [fresh]);
  return id;
}

// 出来事の日時を付ける（最初の 1 回だけ）
export async function recordOffer(
  q: Queryable,
  surveyId: string,
  event: OfferEvent,
  now = new Date(),
): Promise<void> {
  if (!revisionInForce(now)) return;
  const id = await recordId(q, surveyId, now);
  if (!id) return;
  const col = COLUMN[event];
  await q.query(
    `update offer_records set ${col} = coalesce(${col}, $2) where id = $1`,
    [id, now],
  );
}

// 「読んでよかった？」の答え（最初の 1 回だけ）
export async function recordFeedback(
  q: Queryable,
  surveyId: string,
  feedback: Feedback,
  now = new Date(),
): Promise<void> {
  if (!revisionInForce(now)) return;
  const id = await recordId(q, surveyId, now);
  await q.query(
    `update offer_records set feedback = $2, feedback_at = $3
      where id = $1 and feedback is null`,
    [id, feedback, now],
  );
}

export async function hasFeedback(
  q: Queryable,
  recordId: string | null | undefined,
): Promise<boolean> {
  if (!recordId) return false;
  const { rows } = await q.query(
    `select 1 from offer_records where id = $1 and feedback is not null`,
    [recordId],
  );
  return rows.length > 0;
}

export interface OfferCounts {
  viewed: number;
  detail: number;
  closed: number;
  checkout: number;
  canceled: number;
  paid: number;
}
export interface OfferSummary {
  days: number | null; // null はすべて（残っている 400 日分）
  all: OfferCounts;
  withSelf: OfferCounts; // 自分でも答えた診断だけ
  bands: Record<string, OfferCounts>; // 友達の人数の区切りごと
  feedback: Record<Feedback, number>;
  sales: { count: number; total: number; refunded: number; minors: number };
}

// 最初に記録した日（日本時間）が、今日を含む最近 days 日に入る診断の数
export async function summarizeOffers(
  days: number | null,
  now = new Date(),
): Promise<OfferSummary> {
  const db = await getDb();
  const from = days ? jstDay(new Date(now.getTime() - (days - 1) * DAY)) : null;
  const events = Object.keys(COLUMN) as OfferEvent[];
  const { rows } = await db.query<Record<string, string | number | boolean>>(
    `select n_band, has_self,
       ${events.map((e) => `count(${COLUMN[e]}) as ${e}`).join(", ")},
       ${FEEDBACKS.map((f) => `count(*) filter (where feedback = '${f}') as fb_${f}`).join(", ")}
     from offer_records where ($1::date is null or day >= $1::date)
     group by n_band, has_self`,
    [from],
  );
  const sum = (list: typeof rows) =>
    Object.fromEntries(
      events.map((e) => [e, list.reduce((n, r) => n + Number(r[e]), 0)]),
    ) as unknown as OfferCounts;
  // 支払いは payments（診断を消しても残る）から、支払った日時で数える
  const since = from ? new Date(`${from}T00:00:00+09:00`) : null;
  const pay = await db.query<Record<string, string | number>>(
    `select count(*) filter (where refunded_at is null) as count,
            coalesce(sum(amount) filter (where refunded_at is null), 0) as total,
            count(refunded_at) as refunded,
            count(*) filter (where refunded_at is null and age_group = 'minor') as minors
       from payments
      where product is not null
        and ($1::timestamptz is null or created_at >= $1::timestamptz)`,
    [since],
  );
  const p = pay.rows[0];
  return {
    days,
    all: sum(rows),
    withSelf: sum(rows.filter((r) => r.has_self)),
    bands: Object.fromEntries(
      ["3-4", "5-9", "10+"].map((b) => [
        b,
        sum(rows.filter((r) => r.n_band === b)),
      ]),
    ),
    feedback: Object.fromEntries(
      FEEDBACKS.map((f) => [
        f,
        rows.reduce((n, r) => n + Number(r[`fb_${f}`]), 0),
      ]),
    ) as Record<Feedback, number>,
    sales: {
      count: Number(p.count),
      total: Number(p.total),
      refunded: Number(p.refunded),
      minors: Number(p.minors),
    },
  };
}

export async function cleanupOffers(now = new Date()): Promise<number> {
  const db = await getDb();
  const { rows } = await db.query(
    `delete from offer_records where day < $1 returning id`,
    [jstDay(new Date(now.getTime() - KEEP_SUPPORT_DAYS * DAY))],
  );
  return rows.length;
}
