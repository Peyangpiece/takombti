"use client";
// 運営者のページ。問い合わせを読み、報告された診断を消せる。
// 招待リンク・公開リンクがどの送り方で開かれたかの件数と、くわしい分析の売り場の集計も見られる。
// 入り方は 2 つ：パスキー（指紋・顔認証）か、合言葉（ADMIN_TOKEN）。
// どちらで入っても、サーバーが 12 時間使える鍵を httpOnly の cookie で渡す。
// 合言葉は cookie に替えるときに一度送るだけで、ブラウザのどこにも残さない（§8.6）。
// パスキーの登録と取り外しは、そのたびに合言葉を打ってもらう

import { useCallback, useEffect, useState } from "react";
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from "@simplewebauthn/browser";
import { Header } from "@/components/Shell";
import { AlertsCard, CreationCard, SalesCard } from "./SafetyCards";
import { FunnelCard } from "./FunnelCard";
import { ItemsCard } from "./ItemsCard";
import type { ItemSummary } from "@/lib/itemStats";
import type { FunnelSummary } from "@/lib/funnel";
import { useClientValue } from "@/lib/client";
import { INQUIRY_KINDS } from "@/data/inquiry";
import { VISIT_PAGES, VISIT_SOURCES } from "@/data/sources";
import type { Inquiry } from "@/lib/inquiries";
import type { Passkey } from "@/lib/passkeys";
import type { VisitSummary } from "@/lib/visits";
import type { OfferSummary } from "@/lib/offerStats";
import { OffersCard } from "./OffersCard";
import type { SupportSummary } from "@/lib/supportStats";

// 前の版は、合言葉をタブの記憶（sessionStorage）に入れていた。残っていれば消す
const OLD_TOKEN_KEY = "takoshin:admin";

function forgetOldToken(): void {
  try {
    window.sessionStorage.removeItem(OLD_TOKEN_KEY);
  } catch {
    // 何もしない
  }
}

function dateJa(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// 入ったときの cookie で呼ぶ。adminToken は、パスキーの登録・取り外しで合言葉を確かめるときだけ送る
async function api<T>(
  path: string,
  init: RequestInit = {},
  adminToken?: string,
) {
  const res = await fetch(`/api/admin${path}`, {
    ...init,
    headers: {
      ...(adminToken ? { "x-admin-token": adminToken } : {}),
      ...(init.body ? { "content-type": "application/json" } : {}),
    },
    cache: "no-store",
  });
  return {
    status: res.status,
    data: (await res.json().catch(() => ({}))) as T,
  };
}

// パスキーの名前（どの端末で登録したか分かるように）
function deviceName(): string {
  const ua = navigator.userAgent;
  const kind = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Macintosh/.test(ua)
          ? "Mac"
          : /Windows/.test(ua)
            ? "Windows"
            : "この端末";
  return kind;
}

function passkeyError(e: unknown, login = false): string {
  const name = e instanceof Error ? e.name : "";
  if (name === "NotAllowedError")
    return login
      ? "入れませんでした。取りやめたか、この端末に使えるパスキーがありません。はじめての端末は、合言葉で入ってから登録してください"
      : "取りやめました（または時間切れです）。もう一度試してください";
  if (name === "InvalidStateError")
    return "この端末のパスキーは、もう登録してあります";
  return "うまくいきませんでした。もう一度試してください";
}

// 合言葉を確かめる API の断りを、画面の言葉にする
function tokenError(status: number): string {
  return status === 429
    ? "まちがいが多すぎます。1 時間ほど待ってください"
    : status === 401
      ? "合言葉がちがいます（登録・取り外しには、そのたびに合言葉がいります）"
      : "うまくいきませんでした。もう一度試してください";
}

function PasskeysCard({ onSignedOut }: { onSignedOut: (msg: string) => void }) {
  const [list, setList] = useState<Passkey[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 登録・取り外しのときに確かめる合言葉。使ったらすぐ消す（ブラウザには残さない）
  const [adminToken, setAdminToken] = useState("");
  const supported = useClientValue(browserSupportsWebAuthn, false);

  const reload = useCallback(async () => {
    const r = await api<{ passkeys?: Passkey[] }>("/passkeys");
    if (r.status === 200) setList(r.data.passkeys ?? []);
  }, []);

  useEffect(() => {
    // 通信のあとで状態を変える
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, [reload]);

  async function register() {
    if (!adminToken) return setMsg("登録するには、合言葉を入れてください");
    const t = adminToken;
    setAdminToken("");
    setBusy(true);
    setMsg(null);
    try {
      const o = await api<
        Parameters<typeof startRegistration>[0]["optionsJSON"]
      >("/passkeys/register/options", { method: "POST" }, t);
      if (o.status !== 200) return setMsg(tokenError(o.status));
      const response = await startRegistration({ optionsJSON: o.data });
      const r = await api(
        "/passkeys/register",
        {
          method: "POST",
          body: JSON.stringify({ response, name: deviceName() }),
        },
        t,
      );
      if (r.status === 401 || r.status === 429)
        return setMsg(tokenError(r.status));
      if (r.status !== 201) throw new Error("verify");
      setMsg("登録しました。次からは指紋・顔認証で入れます");
      await reload();
    } catch (e) {
      setMsg(passkeyError(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(p: Passkey) {
    if (!adminToken) return setMsg("外すには、合言葉を入れてください");
    if (
      !window.confirm(
        `「${p.name}」のパスキーを外します。この端末では指紋・顔認証で入れなくなります。外すと、すべての端末から出ます（この端末も入り直します）。よろしいですか？`,
      )
    )
      return;
    const t = adminToken;
    setAdminToken("");
    const r = await api(
      `/passkeys/${encodeURIComponent(p.id)}`,
      { method: "DELETE" },
      t,
    );
    if (r.status === 200)
      return onSignedOut("パスキーを外し、すべての端末から出ました");
    setMsg(r.status === 404 ? "もう外してあります" : tokenError(r.status));
    await reload();
  }

  async function signOutEverywhere() {
    if (
      !window.confirm(
        "すべての端末から出ます（この端末も入り直します）。よろしいですか？",
      )
    )
      return;
    const r = await api("/logout/all", { method: "POST" });
    if (r.status === 200) onSignedOut("すべての端末から出ました");
    else setMsg("うまくいきませんでした。もう一度試してください");
  }

  return (
    <section className="card stack">
      <b>指紋・顔認証（パスキー）</b>
      <p className="muted small">
        この端末を登録すると、次からは合言葉なしで、指紋や顔認証で入れます。指紋や顔のデータは端末の外に出ません。合言葉は、端末をなくしたときの予備として残ります。
      </p>
      {list && list.length > 0 && (
        <ul className="stack" style={{ listStyle: "none", padding: 0 }}>
          {list.map((p) => (
            <li
              key={p.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
              }}
            >
              <span className="small">
                <b>{p.name}</b>
                <br />
                <span className="muted">
                  登録 {dateJa(p.createdAt)}
                  {p.lastUsedAt
                    ? `・最後に使った日 ${dateJa(p.lastUsedAt)}`
                    : ""}
                </span>
              </span>
              <button
                type="button"
                className="btn danger small"
                style={{ width: "auto" }}
                onClick={() => void remove(p)}
              >
                外す
              </button>
            </li>
          ))}
        </ul>
      )}
      <label
        className="label"
        htmlFor="passkey-token"
        style={{ marginBottom: 0 }}
      >
        合言葉（登録・取り外しのときに、そのたびに確かめます）
      </label>
      <input
        id="passkey-token"
        className="input"
        type="password"
        value={adminToken}
        onChange={(e) => setAdminToken(e.target.value)}
        autoComplete="current-password"
      />
      {supported ? (
        <button
          type="button"
          className="btn secondary"
          onClick={() => void register()}
          disabled={busy}
        >
          {busy ? "登録中…" : "この端末を登録する"}
        </button>
      ) : (
        <p className="small">このブラウザはパスキーに対応していません。</p>
      )}
      {msg && (
        <p className="small" role="status">
          {msg}
        </p>
      )}
      <button
        type="button"
        className="btn ghost small"
        onClick={() => void signOutEverywhere()}
      >
        すべての端末から出る
      </button>
    </section>
  );
}

interface SurveyInfo {
  nickname: string;
  status: string;
  targetCount: number;
  remaining: number;
  suspended: boolean;
}

// どの送り方で開かれたかの表（行：送り方、列：ページ）
function VisitTable({ summary }: { summary: VisitSummary }) {
  const total = (page: (typeof VISIT_PAGES)[number]["id"]) =>
    VISIT_SOURCES.reduce((n, s) => n + summary.counts[page][s.id], 0);
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="visit-table">
        <thead>
          <tr>
            <th>送り方</th>
            {VISIT_PAGES.map((p) => (
              <th key={p.id}>{p.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {VISIT_SOURCES.map((s) => (
            <tr key={s.id}>
              <th>{s.label}</th>
              {VISIT_PAGES.map((p) => (
                <td key={p.id}>
                  {p.id === "top" && s.id === "none"
                    ? "—"
                    : summary.counts[p.id][s.id]}
                </td>
              ))}
            </tr>
          ))}
          <tr>
            <th>合計</th>
            {VISIT_PAGES.map((p) => (
              <td key={p.id}>
                <b>{total(p.id)}</b>
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function VisitsCard({
  visits,
}: {
  visits: { week: VisitSummary; month: VisitSummary } | null;
}) {
  const [range, setRange] = useState<"week" | "month">("week");
  if (!visits) return null;
  return (
    <section className="card stack">
      <b>どこから開かれたか</b>
      <div className="btn-row">
        {(["week", "month"] as const).map((r) => (
          <button
            key={r}
            type="button"
            className={`btn ${range === r ? "" : "secondary"} small`}
            onClick={() => setRange(r)}
            aria-pressed={range === r}
          >
            最近 {visits[r].days} 日
          </button>
        ))}
      </div>
      <VisitTable summary={visits[range]} />
      <p className="muted small">
        {VISIT_PAGES.map((p) => `${p.label}＝${p.note}`).join("、")}。
        リンクが開かれた回数（日本時間で今日まで）で、同じ人が開き直した分も入ります。だれが開いたか・どの診断かは記録していません。
      </p>
    </section>
  );
}

type SupportRange = "week" | "month" | "all";
const SUPPORT_RANGES: { id: SupportRange; label: string }[] = [
  { id: "week", label: "最近 7 日" },
  { id: "month", label: "最近 30 日" },
  { id: "all", label: "すべて" },
];

// 割合（見た診断のうち）。0 件のときは —
function pct(n: number, of: number): string {
  return of > 0 ? `${Math.round((n / of) * 100)}%` : "—";
}

function SupportCard({
  support,
}: {
  support: Record<SupportRange, SupportSummary> | null;
}) {
  const [range, setRange] = useState<SupportRange>("week");
  if (!support) return null;
  const s = support[range];
  const cell = (n: number) => (
    <td>
      {n}
      <span className="muted small">（{pct(n, s.seen)}）</span>
    </td>
  );
  return (
    <section className="card stack">
      <b>「応援のお願い」（特典つきの応援。2027年1月11日まで）</b>
      <div className="btn-row">
        {SUPPORT_RANGES.map((r) => (
          <button
            key={r.id}
            type="button"
            className={`btn ${range === r.id ? "" : "secondary"} small`}
            onClick={() => setRange(r.id)}
            aria-pressed={range === r.id}
          >
            {r.label}
          </button>
        ))}
      </div>
      <p className="small">応援のお願いを見た診断：{s.seen} 件</p>
      <div style={{ overflowX: "auto" }}>
        <table className="visit-table">
          <thead>
            <tr>
              <th></th>
              <th>支払った</th>
              <th>支払っていない</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>応援するを押した</th>
              {cell(s.giftPaid)}
              {cell(s.giftUnpaid)}
            </tr>
            <tr>
              <th>押していない</th>
              {cell(s.noGiftPaid)}
              {cell(s.noGiftUnpaid)}
            </tr>
          </tbody>
        </table>
      </div>
      <ul className="muted small" style={{ margin: 0, paddingLeft: 20 }}>
        <li>
          押していない・支払っていないのうち「今回は閉じる」を押した：{s.closed}{" "}
          件（残りは何もしなかった）
        </li>
        <li>支払いのページを開いたが、支払っていない：{s.checkoutUnpaid} 件</li>
        <li>
          支払いの金額（支払った日で分けます）：
          {s.amounts.length > 0
            ? s.amounts
                .map(
                  (a) => `${a.amount.toLocaleString("ja-JP")} 円 ${a.count} 件`,
                )
                .join("・")
            : "まだありません"}
          （合計 {s.total.toLocaleString("ja-JP")} 円）
        </li>
      </ul>
      <p className="muted small">
        1 行が 1
        つの診断です。期間は、その診断が最初に応援のお願いを見た日（日本時間）で分けます。
        支払いのボタンは「応援する」を押したあとにだけ出るので、「押していない・支払った」はふつう
        0 件です。割合は、見た診断に対するものです。記録は 400 日で消えます。
      </p>
    </section>
  );
}

export function AdminPage() {
  const [signedIn, setSignedIn] = useState(false);
  const passkeySupported = useClientValue(browserSupportsWebAuthn, false);
  const [input, setInput] = useState("");
  const [list, setList] = useState<Inquiry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [visits, setVisits] = useState<{
    week: VisitSummary;
    month: VisitSummary;
  } | null>(null);
  const [support, setSupport] = useState<Record<
    SupportRange,
    SupportSummary
  > | null>(null);
  const [offers, setOffers] = useState<Record<
    SupportRange,
    OfferSummary
  > | null>(null);
  const [surveys, setSurveys] = useState<
    Record<string, SurveyInfo | "missing">
  >({});

  // 入ったときの cookie で読む。quiet なら、入れなくても何も言わない
  const load = useCallback(async (quiet = false) => {
    const r = await api<{ inquiries?: Inquiry[] }>("/inquiries");
    if (r.status === 200) {
      setList(r.data.inquiries ?? []);
      setError(null);
      setSignedIn(true);
      const v = await api<{ week?: VisitSummary; month?: VisitSummary }>(
        "/visits",
      );
      if (v.status === 200 && v.data.week && v.data.month)
        setVisits({ week: v.data.week, month: v.data.month });
      const sp = await api<
        Partial<Record<SupportRange, SupportSummary>> & {
          offers?: Record<SupportRange, OfferSummary>;
        }
      >("/support");
      if (sp.status === 200 && sp.data.offers) setOffers(sp.data.offers);
      if (sp.status === 200 && sp.data.week && sp.data.month && sp.data.all)
        setSupport({
          week: sp.data.week,
          month: sp.data.month,
          all: sp.data.all,
        });
    } else {
      setList(null);
      setSignedIn(false);
      if (!quiet)
        setError(
          r.status === 429
            ? "まちがいが多すぎます。1 時間ほど待ってください"
            : "入れませんでした。もう一度試してください",
        );
    }
  }, []);

  // 合言葉を一度だけ送って cookie に替える。合言葉はどこにも覚えない
  async function tokenLogin(t: string) {
    setError(null);
    setInput("");
    const r = await api("/login/token", {
      method: "POST",
      body: JSON.stringify({ token: t }),
    });
    if (r.status !== 200)
      return setError(
        r.status === 429
          ? "まちがいが多すぎます。1 時間ほど待ってください"
          : "合言葉がちがいます",
      );
    await load();
  }

  function signedOut(message: string | null = null) {
    setSignedIn(false);
    setList(null);
    setInput("");
    setError(message);
  }

  async function passkeyLogin() {
    setError(null);
    try {
      const o = await fetch("/api/admin/login/options", { method: "POST" });
      if (o.status === 429)
        return setError("まちがいが多すぎます。1 時間ほど待ってください");
      const response = await startAuthentication({
        optionsJSON: await o.json(),
      });
      const r = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ response }),
      });
      if (r.status !== 200)
        return setError(
          r.status === 429
            ? "まちがいが多すぎます。1 時間ほど待ってください"
            : "このパスキーは登録されていません。合言葉で入ってから登録してください",
        );
      await load();
    } catch (e) {
      setError(passkeyError(e, true));
    }
  }

  useEffect(() => {
    // 入ったときの cookie が残っていれば、それで入ってみる
    forgetOldToken();
    // 通信のあとで状態を変える
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(true);
  }, [load]);

  if (!signedIn || !list) {
    return (
      <main className="page stack">
        <Header />
        <h1 style={{ marginTop: 8 }}>運営者のページ</h1>
        {passkeySupported && (
          <button
            type="button"
            className="btn"
            onClick={() => void passkeyLogin()}
          >
            指紋・顔認証で入る
          </button>
        )}
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (input) void tokenLogin(input);
          }}
        >
          <label className="label" htmlFor="token" style={{ marginBottom: 0 }}>
            合言葉
          </label>
          <input
            id="token"
            className="input"
            type="password"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            autoComplete="current-password"
          />
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="btn secondary">
            合言葉で入る
          </button>
        </form>
      </main>
    );
  }

  const open = list.filter((i) => !i.handled).length;
  return (
    <main className="page stack">
      <Header
        right={
          <button
            type="button"
            className="btn ghost small"
            style={{ width: "auto" }}
            onClick={() => {
              void fetch("/api/admin/logout", { method: "POST" });
              signedOut();
            }}
          >
            出る
          </button>
        }
      />
      <AlertsCard api={api} />
      <CreationCard api={api} />
      <SalesCard api={api} />
      <FunnelCard
        load={async (includeTests) => {
          const r = await api<FunnelSummary>(
            `/funnel${includeTests ? "?tests=1" : ""}`,
          );
          return r.status === 200 ? r.data : null;
        }}
        markTest={async (id, test) => {
          const r = await api(`/surveys/${id}`, {
            method: "PATCH",
            body: JSON.stringify({ test }),
          });
          return r.status === 200;
        }}
      />
      <ItemsCard
        load={async () => {
          const r = await api<ItemSummary>("/items");
          return r.status === 200 ? r.data : null;
        }}
      />
      <VisitsCard visits={visits} />
      <OffersCard offers={offers} />
      <SupportCard support={support} />
      <PasskeysCard onSignedOut={signedOut} />
      <h1 style={{ marginTop: 8 }}>問い合わせ</h1>
      <p className="muted small">
        未対応 {open} 件 ／ 全 {list.length} 件（受け付けてから 180
        日で自動的に消えます）
      </p>
      <button
        type="button"
        className="btn secondary"
        onClick={() => void load()}
      >
        読み直す
      </button>
      {list.length === 0 && (
        <p className="muted center">まだ問い合わせはありません。</p>
      )}
      {list.map((q) => {
        const info = q.surveyId ? surveys[q.surveyId] : undefined;
        return (
          <article
            key={q.id}
            className="card stack"
            style={q.handled ? { opacity: 0.6 } : undefined}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <b>
                {INQUIRY_KINDS.find((k) => k.id === q.kind)?.label ?? q.kind}
              </b>
              <span className="muted small">
                {dateJa(q.createdAt)}
                {q.handled ? "・対応済み" : ""}
              </span>
            </div>
            <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {q.body}
            </p>
            {q.replyTo && (
              <p className="small" style={{ overflowWrap: "anywhere" }}>
                連絡先：{q.replyTo}
              </p>
            )}
            {q.surveyRef && (
              <div className="notice stack">
                <p className="small" style={{ overflowWrap: "anywhere" }}>
                  対象の診断：{q.surveyRef}
                </p>
                {q.surveyId ? (
                  info === undefined ? (
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={async () => {
                        const r = await api<SurveyInfo>(
                          `/surveys/${q.surveyId}`,
                        );
                        setSurveys((s) => ({
                          ...s,
                          [q.surveyId!]: r.status === 200 ? r.data : "missing",
                        }));
                      }}
                    >
                      診断を確かめる
                    </button>
                  ) : info === "missing" ? (
                    <p className="small">この診断はもうありません。</p>
                  ) : (
                    <>
                      <p className="small">
                        呼び名「{info.nickname}」・状態 {info.status}・
                        {info.targetCount} 人中あと {info.remaining} 人
                        {info.suspended && (
                          <>
                            ・<b>一時停止中</b>
                          </>
                        )}
                      </p>
                      <button
                        type="button"
                        className="btn secondary"
                        onClick={async () => {
                          const on = !info.suspended;
                          const r = await api(`/surveys/${q.surveyId}`, {
                            method: "PATCH",
                            body: JSON.stringify({ suspended: on }),
                          });
                          if (r.status !== 200)
                            return window.alert(
                              "切りかえられませんでした。もう一度試してください",
                            );
                          setSurveys((s) => ({
                            ...s,
                            [q.surveyId!]: { ...info, suspended: on },
                          }));
                        }}
                      >
                        {info.suspended
                          ? "一時停止をやめて、元に戻す"
                          : "一時停止する（受付と公開を止める）"}
                      </button>
                      <button
                        type="button"
                        className="btn danger"
                        onClick={async () => {
                          if (
                            !window.confirm(
                              `「${info.nickname}」の診断を消します。元に戻せません。よろしいですか？`,
                            )
                          )
                            return;
                          const r = await api(`/surveys/${q.surveyId}`, {
                            method: "DELETE",
                          });
                          setSurveys((s) => ({
                            ...s,
                            [q.surveyId!]: "missing",
                          }));
                          if (r.status !== 200)
                            window.alert(
                              "消せませんでした（もう消えている可能性があります）",
                            );
                        }}
                      >
                        この診断を消す
                      </button>
                    </>
                  )
                ) : (
                  <p className="small">
                    診断を特定できません（リンクの形がちがうか、受け付けたときにはもう公開されていませんでした）。
                  </p>
                )}
              </div>
            )}
            <div className="btn-row">
              <button
                type="button"
                className="btn secondary"
                onClick={async () => {
                  await api(`/inquiries/${q.id}`, {
                    method: "PATCH",
                    body: JSON.stringify({ handled: !q.handled }),
                  });
                  await load();
                }}
              >
                {q.handled ? "未対応に戻す" : "対応済みにする"}
              </button>
              <button
                type="button"
                className="btn danger"
                onClick={async () => {
                  if (
                    !window.confirm(
                      "この問い合わせを消します。よろしいですか？",
                    )
                  )
                    return;
                  await api(`/inquiries/${q.id}`, { method: "DELETE" });
                  await load();
                }}
              >
                消す
              </button>
            </div>
          </article>
        );
      })}
    </main>
  );
}
