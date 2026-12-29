// くわしい分析（特典）の新しい販売を止めているか（仕様書 §4.11）。運営者が /admin で切りかえる。
// 止めるのは新しい申し込みだけ。すでに買った人の特典と、開いてある支払いのページの支払いは、そのまま受け付ける
import { getDb } from "./db";
import { revisionInForce } from "./revision";
import { SUPPORT_TIERS_YEN } from "./premiumTerms";
import { premiumOffer, type PremiumOffer } from "./stripe";

export async function isSalesPaused(): Promise<boolean> {
  const db = await getDb();
  const { rows } = await db.query(
    `select 1 from schema_meta where id = 1 and sales_paused_at is not null`,
  );
  return rows.length > 0;
}

export async function setSalesPaused(
  on: boolean,
  now = new Date(),
): Promise<void> {
  const db = await getDb();
  await db.query(
    on
      ? `update schema_meta set sales_paused_at = coalesce(sales_paused_at, $1::timestamptz) where id = 1`
      : `update schema_meta set sales_paused_at = null where id = 1 and $1::timestamptz is not null`,
    [now],
  );
}

// いま新しく売れるもの。設定がないとき・販売を止めているときは null。
// 規約の改定の効力日より前は売らない（新しい商品の決まりが、まだ効いていないため。それまでは currentSupport）
export async function currentOffer(
  now = new Date(),
): Promise<PremiumOffer | null> {
  const offer = premiumOffer();
  return offer && revisionInForce(now) && !(await isSalesPaused())
    ? offer
    : null;
}

// 効力日より前に売る「特典つきの応援」の、選べる金額。効力日からは null で、currentOffer に入れかわる
// （同じスイッチで止まる。2 つが同時に売られることはない）
export async function currentSupport(
  now = new Date(),
): Promise<number[] | null> {
  return premiumOffer() && !revisionInForce(now) && !(await isSalesPaused())
    ? SUPPORT_TIERS_YEN
    : null;
}
