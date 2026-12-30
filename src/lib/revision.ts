// 利用規約とプライバシーポリシーの改定（利用規約 第7条・プライバシーポリシー 10.）。
// 改定後の内容と効力日を、その日より前に同じページで知らせ、効力日（日本時間の 0 時）から本文を切りかえる。
// 公開が遅れて予告の期間が短くなるときは、効力日を後ろにずらす
export const REVISION_AT = "2027-01-12T00:00:00+09:00";
export const REVISION_DAY = "2027年1月12日";

export function revisionInForce(now = new Date()): boolean {
  return now.getTime() >= new Date(REVISION_AT).getTime();
}

// くわしい結果のページの公開（仕様書 §4.12）を始めた日。はじめは上の改定と同じ日の予定で予告したが、早めた
export const SHARING_AT = "2026-12-31T00:00:00+09:00";
export const SHARING_DAY = "2026年12月31日";
