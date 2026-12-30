// くわしい結果のページの公開（仕様書 §4.12）
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { closeShop, openShop } from "./openShop";
import { createPgliteDb, migrate, setDbForTest, type Db } from "../src/lib/db";
import { QUESTIONS } from "../src/data/questions";
import { REVISION_AT, SHARING_AT } from "../src/lib/revision";
import { createInquiry, listInquiries } from "../src/lib/inquiries";
import {
  createSurvey,
  getHost,
  getShared,
  getSharedCard,
  getSharedDetail,
  raiseTarget,
  saveSelf,
  setDetailShare,
  setShare,
  setSuspended,
  submitResponse,
} from "../src/lib/surveys";
import DetailPage from "../src/app/r/[shareId]/detail/page";
import Privacy from "../src/app/privacy/page";

let db: Db;
beforeAll(async () => {
  if (process.env.DATABASE_URL) {
    const { getDb } = await import("../src/lib/db");
    db = await getDb();
  } else {
    db = await createPgliteDb();
    await migrate(db);
    setDbForTest(db);
  }
});
const REVISION = new Date(REVISION_AT).getTime();
const SHARING = new Date(SHARING_AT).getTime();
beforeEach(async () => {
  openShop();
  await db.exec("delete from inquiries; delete from surveys;");
});
afterEach(closeShop);
afterAll(async () => {
  await db.close();
});

async function completed() {
  const s = await createSurvey({ nickname: "はなこ", targetCount: 3 });
  if (!s.ok) throw new Error();
  for (const [i, v] of [7, 6, 2].entries())
    await submitResponse(
      s.surveyId,
      { answers: Array(QUESTIONS.length).fill(v) },
      `r${i}`,
    );
  return s;
}
const buy = (surveyId: string) =>
  db.query(
    `update surveys set premium_at = now(), fortune_code = 'TAKO-SECRET' where id = $1`,
    [surveyId],
  );

describe("くわしい結果のページの公開", () => {
  it("知らせた日（1 月 1 日）の 0 時から公開できる。それより前に作った診断でも使える", async () => {
    vi.setSystemTime(SHARING - 1);
    const s = await completed();
    expect((await getHost(s.hostKey))!.canShareDetail).toBe(false);
    expect((await setDetailShare(s.hostKey, true)).status).toBe("not_open");
    vi.setSystemTime(SHARING);
    expect((await getHost(s.hostKey))!.canShareDetail).toBe(true);
    expect((await setDetailShare(s.hostKey, true)).status).toBe("ok");
  });

  it("買った診断では、本人の画面と同じ中身を見せる。合言葉・診断の ID は渡さない", async () => {
    const s = await completed();
    await saveSelf(s.hostKey, Array(QUESTIONS.length).fill(2));
    await buy(s.surveyId);
    const { detailId } = await setDetailShare(s.hostKey, true);
    const view = (await getSharedDetail(detailId!))!;
    const host = (await getHost(s.hostKey))!;
    expect(view.analysis).not.toBeNull();
    for (const k of [
      "result",
      "spreads",
      "topBehaviors",
      "analysis",
      "reading",
      "selfAfterResult",
    ] as const)
      expect(view[k]).toEqual(host[k]);
    expect(Object.keys(view).sort()).toEqual([
      "analysis",
      "nickname",
      "reading",
      "result",
      "selfAfterResult",
      "spreads",
      "topBehaviors",
    ]);
    const text = JSON.stringify(view);
    expect(text).not.toContain("TAKO-SECRET");
    expect(text).not.toContain(s.surveyId);
  });

  it("買っていない診断では、くわしい分析を渡さない", async () => {
    const s = await completed();
    const { detailId } = await setDetailShare(s.hostKey, true);
    const view = (await getSharedDetail(detailId!))!;
    expect([view.analysis, view.reading]).toEqual([null, null]);
  });

  it("ページには本人向けの操作を出さず、だれのことかと報告の入口を出す", async () => {
    const s = await completed();
    const { detailId } = await setDetailShare(s.hostKey, true);
    const html = renderToStaticMarkup(
      await DetailPage({ params: Promise.resolve({ shareId: detailId! }) }),
    );
    expect(html).toContain("はなこのことです");
    expect(html).toContain(`/contact?kind=abuse&amp;share=${detailId}`);
    for (const t of ["自分でも答える", "この診断を消す", "/h/", s.hostKey])
      expect(html).not.toContain(t);
  });

  it("カードの公開とは別のリンクで、片方からもう片方は開けない。やめるのも別々", async () => {
    const s = await completed();
    const { shareId } = await setShare(s.hostKey, true);
    const { detailId } = await setDetailShare(s.hostKey, true);
    expect(detailId).not.toBe(shareId);
    // もう一度押しても、同じリンクのまま
    expect((await setDetailShare(s.hostKey, true)).detailId).toBe(detailId);
    expect(await getSharedDetail(shareId!)).toBeNull();
    expect(await getShared(detailId!)).toBeNull();
    // 見出しの画像は、どちらもタイプのカードだけ
    expect(await getSharedCard(detailId!)).toEqual(await getShared(shareId!));
    await setDetailShare(s.hostKey, false);
    expect(await getSharedDetail(detailId!)).toBeNull();
    expect(await getSharedCard(detailId!)).toBeNull();
    expect(await getShared(shareId!)).not.toBeNull();
  });

  it("一時停止中は見られず、新しく公開もできないが、やめることはできる", async () => {
    const s = await completed();
    const { detailId } = await setDetailShare(s.hostKey, true);
    await setSuspended(s.surveyId, true);
    expect(await getSharedDetail(detailId!)).toBeNull();
    expect((await setDetailShare(s.hostKey, true)).status).toBe("not_open");
    expect((await setDetailShare(s.hostKey, false)).status).toBe("ok");
  });

  it("人数をふやして結果を出し直すときは、公開を取り消す", async () => {
    const s = await completed();
    const { detailId } = await setDetailShare(s.hostKey, true);
    expect(await raiseTarget(s.hostKey, 6)).toBe("ok");
    expect((await getHost(s.hostKey))!.detailId).toBeNull();
    expect(await getSharedDetail(detailId!)).toBeNull();
  });

  it("ページからの報告で、診断を特定できる", async () => {
    const s = await completed();
    const { detailId } = await setDetailShare(s.hostKey, true);
    await createInquiry({
      kind: "abuse",
      body: "報告",
      surveyRef: `https://x.test/r/${detailId}/detail`,
    });
    expect((await listInquiries())[0].surveyId).toBe(s.surveyId);
  });

  it("プライバシーポリシー：公開の範囲は 1 月 1 日に、有料の部分は 1 月 12 日に切りかわる", () => {
    const old = "ことを選んだときだけ、タイプのカード";
    const next = "くわしい結果：ホストの結果の画面と同じ中身";
    const at = (t: number) => {
      vi.setSystemTime(t);
      return renderToStaticMarkup(Privacy());
    };
    const before = at(SHARING - 1);
    expect(before).toContain("2027年1月1日から、公開できる範囲が変わります");
    expect(before).toContain(next);
    expect(before).toContain(old);
    const shared = at(SHARING);
    expect(shared).not.toContain("公開できる範囲が変わります");
    expect(shared).toContain("2027年1月12日から、次のとおり変わります");
    expect(shared).toContain(next);
    expect(shared).not.toContain(old);
    const after = at(REVISION);
    expect(after).not.toContain("改定のお知らせ");
    expect(after).toContain(next);
  });
});
