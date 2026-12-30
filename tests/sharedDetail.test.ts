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
import { REVISION_AT } from "../src/lib/revision";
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
  it("改定の効力日の 0 時から公開できる。それより前に作った診断でも使える", async () => {
    vi.setSystemTime(REVISION - 1);
    const s = await completed();
    expect((await getHost(s.hostKey))!.canShareDetail).toBe(false);
    expect((await setDetailShare(s.hostKey, true)).status).toBe("not_open");
    vi.setSystemTime(REVISION);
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

  it("プライバシーポリシー：効力日より前は予告、効力日からは本文に出す", () => {
    vi.setSystemTime(REVISION - 1);
    const before = renderToStaticMarkup(Privacy());
    expect(before).toContain("くわしい結果のページも公開できる");
    expect(before).toContain("ことを選んだときだけ、タイプのカード");
    vi.setSystemTime(REVISION);
    const after = renderToStaticMarkup(Privacy());
    expect(after).not.toContain("改定のお知らせ");
    expect(after).toContain("くわしい結果：ホストの結果の画面と同じ中身");
    expect(after).not.toContain("ことを選んだときだけ、タイプのカード");
  });
});
