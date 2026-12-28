"use client";
// 最後に答えた人が、作った人に「そろったよ」と知らせる（仕様書 §4.10）。
// 送ると、送った人が答えたことは相手に伝わるので、押す前に必ずそう書く。押すかどうかは本人が決める。
// リンクは、作った人の端末でだけ結果につながる（管理用の鍵は入っていないので、ほかの人が開いてもトップが出るだけ）
import { useState } from "react";
import { copyText, useShareOrigin } from "@/lib/client";
import { CopyLabel } from "./CopyLabel";
import { LineShare } from "./LineShare";

export function doneMessage(nickname: string): string {
  return `${nickname}の診断、みんなの答えがそろったよ！ たこ診を開くと結果が見られるよ。`;
}

export function DoneTellHost({
  surveyId,
  nickname,
}: {
  surveyId: string;
  nickname: string;
}) {
  const origin = useShareOrigin();
  const url = origin ? `${origin}/?open=${surveyId}` : "";
  const text = doneMessage(nickname);
  const [copied, setCopied] = useState(false);
  return (
    <section className="card stack">
      <p>
        <b>{nickname}に「そろったよ」と知らせる</b>
      </p>
      <p className="muted small">
        送ると、あなたが答えたことは相手に伝わります。
      </p>
      <LineShare text={text} url={url} className="btn secondary">
        LINE で知らせる
      </LineShare>
      <button
        type="button"
        className="btn ghost small"
        onClick={async () => {
          setCopied(await copyText(`${text}\n${url}`));
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        <CopyLabel copied={copied}>文とリンクをコピー</CopyLabel>
      </button>
    </section>
  );
}
