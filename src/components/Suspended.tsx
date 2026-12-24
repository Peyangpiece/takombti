// 運営者が一時停止している診断（仕様書 §8.6）を、作った人が開いたときの案内
import { DeleteSurvey } from "./DeleteSurvey";
import { ContactLink, Header } from "./Shell";

export function SuspendedNotice() {
  return (
    <section className="notice stack" role="status">
      <p>
        <b>この診断は、運営者が一時停止しています。</b>
      </p>
      <p className="small">
        報告を受けて内容を確かめているあいだ、回答の受付と結果の公開を止めています。心当たりがないときは、
        <ContactLink />
        からご連絡ください。
      </p>
    </section>
  );
}

// 受付中に停止された診断の、作った人の画面
export function SuspendedHost({ hostKey }: { hostKey: string }) {
  return (
    <main className="page stack">
      <Header />
      <h1 style={{ marginTop: 8 }}>いまは受付を止めています</h1>
      <SuspendedNotice />
      <DeleteSurvey hostKey={hostKey} />
    </main>
  );
}
