import type { Metadata } from "next";
import { INQUIRY_KINDS } from "@/data/inquiry";
import { SITE_URL } from "@/lib/site";
import { ContactForm } from "./ContactForm";

export const metadata: Metadata = { title: "お問い合わせ" };

// 回答の画面・公開カード・くわしい結果のページの「報告」から来たときは、種類と対象の診断を選んだ状態で開く
//（?kind=abuse&survey=<招待リンクの ID> または &share=<公開リンクの ID>）
const isRef = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(v);

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const q = await searchParams;
  const kind = INQUIRY_KINDS.find((k) => k.id === q.kind)?.id ?? null;
  const ref = isRef(q.survey)
    ? `${SITE_URL}/a/${q.survey}`
    : isRef(q.share)
      ? `${SITE_URL}/r/${q.share}`
      : "";
  return <ContactForm initialKind={kind} initialSurveyRef={ref} />;
}
