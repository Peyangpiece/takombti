// 公開した「くわしい結果」のページ（仕様書 §4.12）。作った人の結果の画面と同じ中身を見せる。
// リンクの ID は、タイプのカードの公開リンクとは別の乱数（カードのリンクからはたどれない）
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ResultView } from "@/components/ResultView";
import { Disclaimer, Header } from "@/components/Shell";
import { VisitCounter } from "@/components/VisitCounter";
import { GROUPS, getType, groupOf } from "@/data/framework";
import { getSharedDetail } from "@/lib/surveys";

type Props = { params: Promise<{ shareId: string }> };

export const dynamic = "force-dynamic";

const load = cache(getSharedDetail);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { shareId } = await params;
  const robots = { index: false, follow: false };
  // 見出しだけのために失敗にしない（ページのほうで失敗の画面を出す）
  const view = await load(shareId).catch(() => undefined);
  if (view === undefined) return { title: "くわしい結果", robots };
  if (!view) return { title: "見つかりません", robots };
  const { result, nickname } = view;
  const title = `${nickname}のくわしい結果「${getType(result.type).name}」`;
  const image = `/api/og/${shareId}?size=wide`;
  return {
    title,
    description: `友達 ${result.n} 人から見た ${nickname} は ${result.type}。友達の答えのまとめも見られます。`,
    robots,
    openGraph: {
      title: `${title}｜たこ診`,
      images: [{ url: image, width: 1200, height: 630 }],
    },
    twitter: { card: "summary_large_image", images: [image] },
  };
}

export default async function Page({ params }: Props) {
  const { shareId } = await params;
  const view = await load(shareId);
  if (!view) notFound();
  const { result, nickname } = view;
  const group = GROUPS[groupOf(result.type)];
  return (
    <main
      className="page wide stack"
      style={{ ["--gc" as string]: group.ink, ["--gg" as string]: group.glow }}
    >
      <Header />
      <VisitCounter page="public" />
      <h1 className="visually-hidden">{nickname}のくわしい結果</h1>
      <p className="notice small">
        {nickname}が公開した、くわしい結果です。文の中の「あなた」「自分」は、
        {nickname}のことです。
      </p>
      <ResultView view={view}>
        <section className="card stack center">
          <p>
            たこ診は、自分ではなく<b>友達が答える</b> 16
            タイプ診断です。あなたは周りからどう見えてる？
          </p>
          <Link href="/new?entry=public" className="btn">
            自分も友達に聞いてみる
          </Link>
        </section>
        <p className="muted small center">
          いじめや嫌がらせに使われているページは、
          <a href={`/contact?kind=abuse&share=${shareId}`}>報告</a>
          してください。
        </p>
        <Disclaimer />
      </ResultView>
    </main>
  );
}
