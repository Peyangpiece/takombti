import type { Metadata } from "next";
import { cache } from "react";
import { getPublic } from "@/lib/surveys";
import { VisitCounter } from "@/components/VisitCounter";
import { RespondFlow } from "./RespondFlow";
import { ANSWER_TIME_LABEL } from "@/data/questions";

type Props = { params: Promise<{ surveyId: string }> };

export const dynamic = "force-dynamic";

const INVITE_IMAGE = {
  url: "/og-invite.png",
  width: 1200,
  height: 630,
  alt: "友達のこと、教えて！ 16問・約3分・匿名で答える、たこ診",
};

// 1 回の表示につき 1 回だけデータベースに問い合わせる（同じ表示の中で何度呼んでも、結果を使い回す）
const loadPublic = cache((surveyId: string) => getPublic(surveyId));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { surveyId } = await params;
  let view: Awaited<ReturnType<typeof getPublic>>;
  try {
    view = await loadPublic(surveyId);
  } catch {
    // データベースにつながらなくても、ページ（答える画面）は出す。見出しは決まりの文にする
    return { title: "友達について答えて", robots: { index: false } };
  }
  if (!view) return { title: "診断が見つかりません", robots: { index: false } };
  if (view.suspended)
    return { title: "受付を止めている診断", robots: { index: false } };
  const title = `${view.nickname}について答えて`;
  return {
    title,
    description: `友達から見た ${view.nickname} の 16 タイプがわかる。${ANSWER_TIME_LABEL}・16 問・匿名。`,
    robots: { index: false },
    openGraph: {
      title: `${title}｜たこ診`,
      description: `友達から見た 16 タイプがわかる診断。${ANSWER_TIME_LABEL}・16 問・匿名・登録なしで答えられます`,
      // openGraph を書くと、上の階層（src/app/opengraph-image.tsx）の画像は引き継がれないので、ここで指定する。
      // どの診断でも同じ画像で、呼び名は入れない。毎回描かず、置いてあるファイルを返す
      images: [INVITE_IMAGE],
    },
    twitter: { card: "summary_large_image", images: [INVITE_IMAGE] },
  };
}

export default async function Page({ params }: Props) {
  const { surveyId } = await params;
  return (
    <>
      <VisitCounter page="invite" />
      <RespondFlow surveyId={surveyId} />
    </>
  );
}
