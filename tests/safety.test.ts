// 報告への対応と、作成の制限（仕様書 §8.4・§8.6）：公開カードからの報告・一時停止・運営者への通知・作成の停止
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { createPgliteDb, migrate, setDbForTest, type Db } from "../src/lib/db";
import { CREATE_BURST_LIMIT, CREATE_LIMIT, allowCreate } from "../src/lib/http";
import { createInquiry, listInquiries } from "../src/lib/inquiries";
import {
  addAdminSubscription,
  b64url,
  hasAdminSubscription,
  notifyAdmins,
  type Sender,
} from "../src/lib/push";
import { setCreationPaused } from "../src/lib/creation";
import {
  createSurvey,
  extendSurvey,
  getHost,
  getPublic,
  getReported,
  getShared,
  raiseTarget,
  setShare,
  setSuspended,
  submitResponse,
} from "../src/lib/surveys";
import { QUESTIONS } from "../src/data/questions";
import { sendGoal } from "../src/components/InviteShare";
import { generateMetadata } from "../src/app/a/[surveyId]/page";
import { POST as createRoute } from "../src/app/api/surveys/route";
import {
  GET as adminGet,
  PATCH as adminPatch,
} from "../src/app/api/admin/surveys/[surveyId]/route";
import { PATCH as creationPatch } from "../src/app/api/admin/creation/route";
import { POST as pushAdd } from "../src/app/api/admin/push/route";
import { POST as pushStatus } from "../src/app/api/admin/push/status/route";
import { POST as pushTest } from "../src/app/api/admin/push/test/route";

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
beforeEach(async () => {
  await setCreationPaused(false);
  await db.exec(
    "delete from admin_push; delete from inquiries; delete from rate_limits; delete from surveys;",
  );
});
afterAll(async () => {
  await db.close();
});

const DAY = 24 * 60 * 60 * 1000;
const answers = Array(QUESTIONS.length).fill(6);

async function make(done: boolean) {
  const s = await createSurvey({ nickname: "たろう", targetCount: 3 });
  if (!s.ok) throw new Error("create");
  if (done)
    for (const k of ["a", "b", "c"])
      await submitResponse(s.surveyId, { answers }, `${k}-${s.surveyId}`);
  return s;
}

const req = (body: unknown, method = "POST", ip = "192.0.2.1") =>
  new NextRequest("https://x.test/api", {
    method,
    headers: { "cf-connecting-ip": ip, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const ctx = (surveyId: string) => ({ params: Promise.resolve({ surveyId }) });

describe("公開カードからの報告", () => {
  it("受けたときに診断を特定し、あとで公開をやめられてもたどれる", async () => {
    const s = await make(true);
    const { shareId } = await setShare(s.hostKey, true);
    await createInquiry({
      kind: "abuse",
      body: "いやがらせです",
      surveyRef: `https://x.test/r/${shareId}?from=line`,
    });
    await setShare(s.hostKey, false);
    expect((await listInquiries())[0].surveyId).toBe(s.surveyId);
  });
  it("知らない公開リンクなら、特定できないまま受け付ける", async () => {
    await createInquiry({
      kind: "abuse",
      body: "x",
      surveyRef: "https://x.test/r/AAAAAAAAAAAAAAAAAAAAAA",
    });
    expect((await listInquiries())[0].surveyId).toBeNull();
  });
});

describe("一時停止", () => {
  it("受付中：回答を受け付けず、呼び名を出さない。戻すと、止めた時間だけ期限がのびる", async () => {
    const s = await make(false);
    const before = new Date((await getHost(s.hostKey))!.expiresAt).getTime();
    const t = Date.now();
    expect(await setSuspended(s.surveyId, true, new Date(t))).toBe(true);
    // 2 回押しても、停止した日時は変わらない
    await setSuspended(s.surveyId, true, new Date(t + DAY));
    expect(await getPublic(s.surveyId)).toMatchObject({
      suspended: true,
      nickname: "",
    });
    expect((await getReported(s.surveyId))!.nickname).toBe("たろう");
    expect(await submitResponse(s.surveyId, { answers }, "k")).toEqual({
      status: "suspended",
    });
    expect(await extendSurvey(s.hostKey)).toBe("not_open");
    expect(await raiseTarget(s.hostKey, 5)).toBe("not_open");
    const meta = await generateMetadata(ctx(s.surveyId));
    expect(JSON.stringify(meta)).not.toContain("たろう");

    await setSuspended(s.surveyId, false, new Date(t + 3 * DAY));
    const host = (await getHost(s.hostKey))!;
    expect(host.suspended).toBe(false);
    expect(new Date(host.expiresAt).getTime() - before).toBe(3 * DAY);
    // 止めていない診断を戻しても、期限はのびない
    await setSuspended(s.surveyId, false, new Date(t + 9 * DAY));
    expect((await getHost(s.hostKey))!.expiresAt).toBe(host.expiresAt);
    expect((await submitResponse(s.surveyId, { answers }, "k")).status).toBe(
      "accepted",
    );
  });

  it("結果が出たあと：公開カードが見えなくなり、戻すと同じリンクで見える", async () => {
    const s = await make(true);
    const { shareId } = await setShare(s.hostKey, true);
    await setSuspended(s.surveyId, true);
    expect(await getShared(shareId!)).toBeNull();
    const host = (await getHost(s.hostKey))!;
    expect(host).toMatchObject({
      suspended: true,
      raiseMin: null,
      offer: null,
    });
    expect(host.result).not.toBeNull();
    // 公開をやめて新しいリンクで公開し直す抜け道もふさぐ
    expect((await setShare(s.hostKey, true)).status).toBe("not_open");
    expect(await raiseTarget(s.hostKey, 6)).toBe("not_open");
    await setSuspended(s.surveyId, false);
    expect((await getShared(shareId!))?.nickname).toBe("たろう");
  });

  it("運営者の API から切りかえられ、入っていなければ断る", async () => {
    const s = await make(false);
    const denied = await adminPatch(
      req({ suspended: true }, "PATCH"),
      ctx(s.surveyId),
    );
    expect(denied.status).toBe(401);
    process.env.ADMIN_TOKEN = "test-admin-token-0123456789";
    try {
      const r = req({ suspended: true }, "PATCH");
      r.headers.set("x-admin-token", process.env.ADMIN_TOKEN);
      expect((await adminPatch(r, ctx(s.surveyId))).status).toBe(200);
      const g = new NextRequest("https://x.test/api", {
        headers: { "x-admin-token": process.env.ADMIN_TOKEN },
      });
      expect(await (await adminGet(g, ctx(s.surveyId))).json()).toMatchObject({
        nickname: "たろう",
        suspended: true,
      });
    } finally {
      delete process.env.ADMIN_TOKEN;
    }
  });
});

async function device(n: number) {
  const pair = (await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  )) as CryptoKeyPair;
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/admin-${n}`,
    keys: {
      p256dh: b64url(
        new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
      ),
      auth: b64url(crypto.getRandomValues(new Uint8Array(16))),
    },
  };
}

describe("運営者への通知", () => {
  it("すべての端末に送り、使えない送り先だけを消す。一時的な失敗では消さない", async () => {
    const subs = [await device(1), await device(2), await device(3)];
    for (const s of subs) expect(await addAdminSubscription(s)).toBe("ok");
    const status = [201, 410, 500];
    const seen: string[] = [];
    const send: Sender = async (url, init) => {
      seen.push(init.headers.urgency);
      return { status: status[subs.findIndex((s) => s.endpoint === url)] };
    };
    expect(await notifyAdmins("abuse", send)).toBe(1);
    expect(seen).toEqual(["high", "high", "high"]);
    expect(await hasAdminSubscription(subs[0].endpoint)).toBe(true);
    expect(await hasAdminSubscription(subs[1].endpoint)).toBe(false);
    expect(await hasAdminSubscription(subs[2].endpoint)).toBe(true);
    // 診断の通知とちがい、何度でも届く
    expect(await notifyAdmins("data", send)).toBe(1);
  });
  it("登録・確かめ・試し送りは、運営者だけ", async () => {
    const s = await device(4);
    expect((await pushAdd(req({ subscription: s }))).status).toBe(401);
    expect((await pushStatus(req({ endpoint: s.endpoint }))).status).toBe(401);
    expect((await pushTest(req({}))).status).toBe(401);
    expect(await hasAdminSubscription(s.endpoint)).toBe(false);
  });
});

describe("作成の制限と停止", () => {
  it("1 分に 30 件・1 時間に 100 件まで。短い時間の制限に当たった分は、1 時間の数に入れない", async () => {
    let t = 1_800_000_000_000;
    const go = () => allowCreate("192.0.2.77", t);
    let ok = 0;
    for (let i = 0; i < CREATE_BURST_LIMIT; i++)
      if ((await go()) === "ok") ok++;
    expect(ok).toBe(CREATE_BURST_LIMIT);
    for (let i = 0; i < 20; i++) expect(await go()).toBe("busy");
    while (ok < CREATE_LIMIT) {
      t += 61_000;
      for (let i = 0; i < CREATE_BURST_LIMIT && ok < CREATE_LIMIT; i++) {
        expect(await go()).toBe("ok");
        ok++;
      }
    }
    t += 61_000;
    expect(await go()).toBe("rate_limited");
  });
  it("止めているあいだは新しく作れず、すでにある診断には答えられる", async () => {
    const s = await make(false);
    const input = { nickname: "はな", targetCount: 3 };
    expect((await creationPatch(req({ paused: true }, "PATCH"))).status).toBe(
      401,
    );
    await setCreationPaused(true);
    const res = await createRoute(req(input));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "paused" });
    expect((await submitResponse(s.surveyId, { answers }, "k")).status).toBe(
      "accepted",
    );
    await setCreationPaused(false);
    expect((await createRoute(req(input))).status).toBe(201);
  });
});

describe("招待リンク", () => {
  it("見出しに、呼び名の入らない共通の画像が付く", async () => {
    const s = await make(false);
    const meta = await generateMetadata(ctx(s.surveyId));
    const image = (meta.openGraph?.images as { url: string }[])[0];
    expect(image.url).toBe("/og-invite.png");
  });
  it("必要な人数の 2 倍ほどに送るようすすめる", () => {
    expect(sendGoal(3)).toBe("6〜8 人");
    expect(sendGoal(5)).toBe("10 人くらい");
  });
});
