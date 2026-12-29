// くわしい分析の、申し込みの条件（仕様書 §4.11）。画面（OfferCard）・Stripe の支払いのページ・
// サーバーの確かめで同じ値を使う。画面の JS からも読むので、サーバーだけの部品（データベースなど）は入れない

// 見られる日（保存期限までの残り日数。切り上げ）が、これより少ない診断では売らない
// （支払ってすぐ見られなくなるのを防ぐ）
export const MIN_PREMIUM_DAYS = 7;

// 支払いの時期と方法（特定商取引法 第12条の6 の最終確認の表示）
export const PAYMENT_TERMS =
  "クレジットカード・Apple Pay・Google Pay。申し込んだときに支払いが確定します";

// 残り日数（HostView.daysLeft）から、くわしい分析を売れるか
export function premiumSellable(daysLeft: number | null): boolean {
  return daysLeft !== null && daysLeft >= MIN_PREMIUM_DAYS;
}

// 保存期限の日付（日本時間の「M月D日」）
export function jstMonthDay(at: string | Date): string {
  const jst = new Date(new Date(at).getTime() + 9 * 60 * 60 * 1000);
  return `${jst.getUTCMonth() + 1}月${jst.getUTCDate()}日`;
}

// 商品の名前と値段（税込・1 回だけ）
export const PRODUCT_NAME = "くわしい分析「友達との答え合わせ」";
export const PREMIUM_PRICE_YEN = 500;
// payments.product と、支払いのページの metadata に入れる商品の印
export const PRODUCT_ID = "analysis";
// 支払いの前に見せる条件の文の版。条件の表・年齢の選択の文を変えたら、日付を変える
export const TERMS_VERSION = "2027-01-12";

// 規約の改定の効力日（src/lib/revision.ts）より前に売る「特典つきの応援」（§4.11）。金額は /legal の表記と同じ。
// 特典はどの金額でも同じ。効力日を過ぎたら、これを使うところと一緒に消す
export const SUPPORT_TIERS_YEN = [300, 500, 1000];
export const SUPPORT_INITIAL_YEN = 500;

// 支払いの前に選ぶ年齢の区分
export type AgeGroup = "adult" | "minor";
export const AGE_LABEL: Record<AgeGroup, string> = {
  adult: "18 歳以上です",
  minor: "18 歳未満で、保護者の同意を得ています",
};
export function isAgeGroup(v: unknown): v is AgeGroup {
  return v === "adult" || v === "minor";
}
