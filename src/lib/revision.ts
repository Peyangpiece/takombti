// 利用規約とプライバシーポリシーの改定（利用規約 第7条・プライバシーポリシー 10.）。
// 改定後の内容と効力日を、その日より前に同じページで知らせ、効力日（日本時間の 0 時）から本文を切りかえる。
// 公開が遅れて予告の期間が短くなるときは、効力日を後ろにずらす
export const REVISION_AT = "2027-01-12T00:00:00+09:00";
export const REVISION_DAY = "2027年1月12日";

export function revisionInForce(now = new Date()): boolean {
  return now.getTime() >= new Date(REVISION_AT).getTime();
}

// くわしい結果のページの公開（仕様書 §4.12）は、上の改定より先に始める。プライバシーポリシーの「3. 匿名性」「4. 公開」だけが、
// この日の 0 時に切りかわる。公開（デプロイ）がこの日より後になるときは、予告が先になるよう、日を後ろにずらす
export const SHARING_AT = "2027-01-01T00:00:00+09:00";
export const SHARING_DAY = "2027年1月1日";

export function sharingInForce(now = new Date()): boolean {
  return now.getTime() >= new Date(SHARING_AT).getTime();
}
