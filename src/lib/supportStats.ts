// 前の「応援のお願い」の記録の集計（仕様書 §4.11）。2027-01-12 からの売り場の記録は offerStats.ts。
// 新しくは記録しない。残っている記録（400 日）を /admin で見るためだけにある
import { getDb } from "./db";
import { jstDay } from "./visits";

export const KEEP_SUPPORT_DAYS = 400;
const DAY = 24 * 60 * 60 * 1000;

export interface SupportSummary {
  days: number | null; // null はすべて（残っている 400 日分）
  seen: number; // 応援のお願いを見た診断
  giftPaid: number; // 1. 応援する → 支払った
  giftUnpaid: number; // 2. 応援する → 支払っていない
  noGiftPaid: number; // 3. 応援しない → 支払った
  noGiftUnpaid: number; // 4. 応援しない → 支払っていない
  closed: number; // 4 のうち「今回は閉じる」を押した
  checkoutUnpaid: number; // 支払いのページを開いたが、支払っていない
  amounts: { amount: number; count: number }[]; // 支払いの金額ごとの件数（支払った日で分ける）
  total: number; // 支払いの合計金額（円）
}

// 最初に応援のお願いを見た日（日本時間）が、今日を含む最近 days 日に入る診断の数
export async function summarizeSupport(
  days: number | null,
  now = new Date(),
): Promise<SupportSummary> {
  const db = await getDb();
  const from = days ? jstDay(new Date(now.getTime() - (days - 1) * DAY)) : null;
  const { rows } = await db.query<Record<string, string | number>>(
    `select
       count(*) as seen,
       count(*) filter (where gift_at is not null and paid_at is not null) as gift_paid,
       count(*) filter (where gift_at is not null and paid_at is null) as gift_unpaid,
       count(*) filter (where gift_at is null and paid_at is not null) as no_gift_paid,
       count(*) filter (where gift_at is null and paid_at is null) as no_gift_unpaid,
       count(*) filter (where gift_at is null and paid_at is null and closed_at is not null) as closed,
       count(*) filter (where checkout_at is not null and paid_at is null) as checkout_unpaid
     from support_records where ($1::date is null or day >= $1::date)`,
    [from],
  );
  const r = rows[0] ?? {};
  const n = (k: string) => Number(r[k] ?? 0);
  // 支払いは payments（診断を消しても残る）から、支払った日時で数える。全額を返金した・取り消された支払いは数えない
  const since = from ? new Date(`${from}T00:00:00+09:00`) : null;
  const paid = await db.query<{ amount: number; count: string | number }>(
    `select amount, count(*) as count from payments
      where refunded_at is null and product is null
        and ($1::timestamptz is null or created_at >= $1::timestamptz)
      group by amount order by amount`,
    [since],
  );
  const amounts = paid.rows.map((p) => ({
    amount: Number(p.amount),
    count: Number(p.count),
  }));
  return {
    days,
    seen: n("seen"),
    giftPaid: n("gift_paid"),
    giftUnpaid: n("gift_unpaid"),
    noGiftPaid: n("no_gift_paid"),
    noGiftUnpaid: n("no_gift_unpaid"),
    closed: n("closed"),
    checkoutUnpaid: n("checkout_unpaid"),
    amounts,
    total: amounts.reduce((sum, a) => sum + a.amount * a.count, 0),
  };
}

export async function cleanupSupport(now = new Date()): Promise<number> {
  const db = await getDb();
  const { rows } = await db.query(
    `delete from support_records where day < $1 returning id`,
    [jstDay(new Date(now.getTime() - KEEP_SUPPORT_DAYS * DAY))],
  );
  return rows.length;
}
