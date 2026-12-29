import type { Metadata } from "next";
import { Header } from "@/components/Shell";
import { SELLER, sellerReady } from "@/data/seller";
import { premiumOffer } from "@/lib/stripe";
import { currentOffer, currentSupport } from "@/lib/sales";
import {
  MIN_PREMIUM_DAYS,
  PAYMENT_TERMS,
  PREMIUM_PRICE_YEN,
  PRODUCT_NAME,
} from "@/lib/premiumTerms";
import { REVISION_DAY, revisionInForce } from "@/lib/revision";

export const metadata: Metadata = { title: "特定商取引法に基づく表記" };
export const dynamic = "force-dynamic";

function LegalTable({ rows }: { rows: [string, string][] }) {
  return (
    <table>
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k}>
            <th>{k}</th>
            <td>{v || "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// 特定商取引法に基づく表記（仕様書 §4.11）。規約の改定の効力日までは「特典つきの応援」、効力日からは「くわしい分析」の表記を出す
export default async function Legal() {
  const paused =
    premiumOffer() !== null &&
    ((await currentOffer()) ?? (await currentSupport())) === null;
  const inForce = revisionInForce();
  const hidden = "請求があれば遅滞なく開示します";
  const seller: [string, string][] = [
    ["販売事業者", SELLER.name],
    ["運営責任者", SELLER.manager],
    ["所在地", SELLER.discloseOnRequest ? hidden : SELLER.address],
    ["電話番号", SELLER.discloseOnRequest ? hidden : SELLER.phone],
    ["メールアドレス", SELLER.email],
  ];
  // 改定の前の表記（効力日を過ぎたら消す）
  const before: [string, string][] = [
    [
      "販売するもの",
      "特典つきの応援：応援した診断の「くわしい分析」と「タコ占い」の合言葉を、その診断の結果の画面でお届けします。スペシャルなシェア画像に「サポーター」の印も入れられます（タコ占いは、合言葉を入れると /uranai で見られる、タイプに合わせた娯楽の占いです。スペシャルなシェア画像は、支払いの前に無料でお贈りしています）",
    ],
    [
      "価格",
      "300 円・500 円・1,000 円（税込）から、お選びいただけます。特典の内容はどの金額でも同じです",
    ],
    ["商品代金以外の必要料金", "なし（通信料はお客さまのご負担です）"],
    [
      "支払い方法",
      "クレジットカード・Apple Pay・Google Pay（Stripe の支払いのページで支払います。Apple Pay・Google Pay は対応する端末とブラウザのときに出ます）",
    ],
    [
      "支払いの時期",
      "申し込んだとき（Stripe の支払いのページで支払いを確定したとき）に、支払いが確定します",
    ],
    [
      "未成年の方のご利用",
      "18 歳未満の方は、保護者の同意を得てからお支払いください（支払いの画面にも表示しています）。保護者の同意なく申し込まれたと分かったときは、お問い合わせで確かめたうえで返金します",
    ],
    [
      "提供の時期",
      "支払いが済みしだい（通常は数秒〜数分）、その診断の結果の画面で見られます",
    ],
    [
      "返品・キャンセル",
      "内容の性質上、提供したあとの返金はできません。支払いが済んでも特典が見られないときは、お問い合わせからご連絡ください。確かめたうえで返金します",
    ],
    [
      "提供の期間",
      `特典は、その診断の保存期限（結果が出てから 180 日）まで見られます。残りの日数は、申し込みの前に表示します。保存期限まで ${MIN_PREMIUM_DAYS} 日に満たない診断では販売しません。特典を開いた診断は、結果と特典を残すため、人数をふやせません。ホストが診断を消すと、特典も見られなくなります`,
    ],
  ];
  const after: [string, string][] = [
    [
      "販売するもの",
      `${PRODUCT_NAME}：購入した診断の結果の画面で見られるデジタルの読み物です。自分と友達で見方が分かれた質問、ジョハリの窓、4 つの軸の読み解き、質問ごとの答えの数、タイプに共通の読み物が入っています（診断の人数や、自分でも答えたかによって、出ないものがあります。申し込みの前に表示します）`,
    ],
    [
      "価格",
      `${PREMIUM_PRICE_YEN.toLocaleString("ja-JP")} 円（税込）・1 回だけ。自動更新はありません`,
    ],
    ["商品代金以外の必要料金", "なし（通信料はお客さまのご負担です）"],
    [
      "支払い方法と時期",
      `${PAYMENT_TERMS}（Stripe の支払いのページで支払います。Apple Pay・Google Pay は対応する端末とブラウザのときに出ます）`,
    ],
    [
      "未成年の方のご利用",
      "18 歳未満の方は、保護者の同意を得てからお支払いください（支払いの前に、年齢の区分を選んでいただきます）。保護者の同意なく申し込まれたと分かったときは、お問い合わせで確かめたうえで返金します",
    ],
    [
      "提供の時期",
      "支払いが済みしだい（通常は数秒〜数分）、その診断の結果の画面で見られます",
    ],
    [
      "返品・キャンセル",
      "内容の性質上、提供したあとの返金はできません。支払いが済んでも見られないときは、お問い合わせからご連絡ください。確かめたうえで返金します",
    ],
    [
      "提供の期間",
      `その診断の保存期限（結果が出てから 180 日）まで見られます。残りの日数は、申し込みの前に表示します。保存期限まで ${MIN_PREMIUM_DAYS} 日に満たない診断では販売しません。購入した診断は、人数をふやせません。ホストが診断を消すと、見られなくなります`,
    ],
    [
      "以前の応援",
      `${REVISION_DAY}より前に「特典つきの応援」を申し込んだ方は、「くわしい分析」「タコ占い」の合言葉・「サポーター」の印を、その診断の保存期限まで、これまでどおり使えます。返金の扱いも変わりません`,
    ],
  ];
  const rows = [...seller, ...(inForce ? after : before)];
  return (
    <main className="page stack legal">
      <Header />
      <h1>特定商取引法に基づく表記</h1>
      {sellerReady() ? (
        <>
          {paused && (
            <p className="notice">
              いま、新しい申し込みの受け付けを止めています。すでに申し込んだ方は、期限までこれまでどおり見られます。
            </p>
          )}
          <LegalTable rows={rows} />
        </>
      ) : (
        <>
          <p className="notice">現在、有料の商品は提供していません。</p>
          {/* 提供していない間は、表をたたんでおく（提供を始めたときの表記の見本として残す） */}
          <details>
            <summary className="small">提供するときの表記を見る</summary>
            <LegalTable rows={rows} />
          </details>
        </>
      )}
    </main>
  );
}
