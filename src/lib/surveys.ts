// 診断の作成・回答の受付・結果の確定など（仕様書 §5・§11.2・§11.3）。
// 受付中の診断について、結果・途中の集計・個々の回答を返す関数は作らない。

import { createHash, randomBytes } from "node:crypto";
import { getDb, type Queryable } from "./db";
import {
  axisSpreads,
  buildSelf,
  computeResult,
  topBehaviors,
  validateAnswers,
  type Result,
  type Spread,
  type TopBehavior,
} from "./scoring";
import { checkNickname, type NicknameError } from "./text";
import { isShareId } from "./compare";
import { RELATIONS } from "../data/framework";
import { QUESTION_VERSION } from "../data/questions";
import { analyze, type DetailedAnalysis } from "./premium";
import { hasFeedback } from "./offerStats";
import { revisionInForce, sharingInForce } from "./revision";
import { deepReading, type DeepReading } from "./deepAnalysis";
import { closeCheckout, type PremiumOffer } from "./stripe";
import { currentOffer, currentSupport } from "./sales";
import {
  markFirst,
  recordCreated,
  recordResponse,
  type CreateContext,
} from "./funnel";
import type { Origin } from "../data/funnel";

export const MIN_TARGET = 3;
export const MAX_TARGET = 30;
// はじめの人数（§4.3）。回答が集まらずに結果まで届かない診断を減らすため、いちばん少ない 3 人にする
export const DEFAULT_TARGET = 3;
const DAY = 24 * 60 * 60 * 1000;
export const OPEN_DAYS = 30;
export const EXTEND_DAYS = 30;
// 結果が出たあとに人数をふやすときは、3 人以上ふやす（§5.4）。
// 1〜2 人だけだと、前の結果と新しい結果の差から、その人の答えの傾向が分かってしまうため
export const MIN_RAISE_AFTER_RESULT = 3;
export const KEEP_COMPLETED_DAYS = 180;
export const KEEP_EXPIRED_DAYS = 30;

export type Status = "open" | "completed" | "expired";

export function newId(): string {
  return randomBytes(16).toString("base64url");
}

export function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

interface SurveyRow {
  id: string;
  nickname: string;
  target_count: number;
  response_count: number;
  status: Status;
  self_answers: number[] | null;
  // 自己回答を、結果を一度でも見たあとに保存したか（§4.4）
  self_after_result?: boolean | null;
  extended: boolean;
  expires_at: Date;
  completed_at: Date | null;
  delete_at: Date | null;
  result: Result | string | null;
  share_id: string | null;
  detail_id?: string | null;
  question_version: number;
  shown_counts?: number[] | null;
  premium_at?: Date | string | null;
  offer_record_id?: string | null;
  split_mark?: boolean | null;
  fortune_code?: string | null;
  group_id?: string | null;
  suspended_at?: Date | string | null;
}

function toDate(v: Date | string | null): Date | null {
  if (v === null) return null;
  return v instanceof Date ? v : new Date(v);
}

// 前に保存した結果には、軸の合計点（sum）が入っていることがある。1 人分の点の計算に使えるので、外して返す（§8.5）
function parseResult(v: Result | string | null): Result | null {
  if (v === null) return null;
  const r = typeof v === "string" ? (JSON.parse(v) as Result) : v;
  return {
    ...r,
    axes: r.axes.map(({ axis, pole, percent, strength, agreement, tie }) => ({
      axis,
      pole,
      percent,
      strength,
      agreement,
      tie,
    })),
  };
}

const shownCounts = (row: Pick<SurveyRow, "shown_counts">): number[] =>
  (row.shown_counts ?? []).map(Number);

// 自己回答ができるか（§4.4）。受付中でも、結果が出たあとでも（人数をふやして受付に戻したときも）答えられる。
// 期限切れ・消した診断はできない。古い版の問で作った診断は、いまの問で答えた自己回答と問の番号が合わないのでできない
function selfOpenOf(
  row: Pick<SurveyRow, "question_version">,
  status: Status,
): boolean {
  return (
    (status === "open" || status === "completed") &&
    row.question_version === QUESTION_VERSION
  );
}

// 受付中でも期限を過ぎていれば期限切れとして扱う（定時処理を待たない）。
// 古い版の問で作った診断は、今の問と混ぜられないので、受付中なら期限切れとして扱う
export function effectiveStatus(
  row: Pick<SurveyRow, "status" | "expires_at" | "question_version">,
  now: Date,
): Status {
  if (
    row.status === "open" &&
    (toDate(row.expires_at)!.getTime() <= now.getTime() ||
      row.question_version !== QUESTION_VERSION)
  ) {
    return "expired";
  }
  return row.status;
}

export type CreateResult =
  | { ok: true; surveyId: string; hostKey: string }
  | { ok: false; error: NicknameError | "bad_target" };

const NO_CONTEXT: CreateContext = {
  origin: "none",
  campaign: null,
  entry: "none",
  test: false,
};

export async function createSurvey(
  input: { nickname: unknown; targetCount: unknown },
  now = new Date(),
  ctx: CreateContext = NO_CONTEXT,
): Promise<CreateResult> {
  const { value, error } = checkNickname(String(input.nickname ?? ""));
  if (error) return { ok: false, error };
  const n = Number(input.targetCount);
  if (!Number.isInteger(n) || n < MIN_TARGET || n > MAX_TARGET) {
    return { ok: false, error: "bad_target" };
  }
  const hostKey = newId();
  const db = await getDb();
  const surveyId = await db.transaction((tx) =>
    insertSurvey(
      tx,
      { nickname: value, targetCount: n, hostKeyHash: hashKey(hostKey) },
      ctx,
      now,
    ),
  );
  return { ok: true, surveyId, hostKey };
}

// 診断の行を 1 つ作る（トランザクションの中で呼ぶ）。呼び名と人数は確かめ済みのものを渡す。
// グループ診断（§4.16）は、始めるときにメンバーごとにこれを呼ぶ（管理用の鍵は参加したときに渡したもの）
export async function insertSurvey(
  tx: Queryable,
  input: {
    nickname: string;
    targetCount: number;
    hostKeyHash: string;
    groupId?: string | null;
  },
  ctx: CreateContext,
  now: Date,
): Promise<string> {
  const surveyId = newId();
  await tx.query(
    `insert into surveys (id, host_key_hash, nickname, target_count, expires_at, question_version, group_id)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [
      surveyId,
      input.hostKeyHash,
      input.nickname,
      input.targetCount,
      new Date(now.getTime() + OPEN_DAYS * DAY),
      QUESTION_VERSION,
      input.groupId ?? null,
    ],
  );
  // 作れたときだけ数える（§11.11）
  await recordCreated(tx, surveyId, input.targetCount, ctx, now);
  return surveyId;
}

export interface PublicView {
  nickname: string;
  status: Status;
  targetCount: number;
  remaining: number;
  // 運営者が一時停止しているか（§8.6）。停止中は、呼び名を返さない
  suspended: boolean;
}

// 招待リンクを開いた人に見せるもの。運営者が一時停止している診断は、呼び名を空にする
//（いやがらせの呼び名が、招待のページや見出しに出続けないように）
export async function getPublic(
  surveyId: string,
  now = new Date(),
): Promise<PublicView | null> {
  const view = await getReported(surveyId, now);
  return view?.suspended ? { ...view, nickname: "" } : view;
}

// 運営者が、報告された診断を確かめるとき用（停止中でも呼び名を返す）
export async function getReported(
  surveyId: string,
  now = new Date(),
): Promise<PublicView | null> {
  const db = await getDb();
  const { rows } = await db.query<SurveyRow>(
    `select * from surveys where id = $1`,
    [surveyId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    nickname: row.nickname,
    status: effectiveStatus(row, now),
    targetCount: row.target_count,
    remaining: Math.max(0, row.target_count - row.response_count),
    suspended: Boolean(row.suspended_at),
  };
}

export async function hasResponded(
  surveyId: string,
  respondentKey: string,
): Promise<boolean> {
  const db = await getDb();
  const { rows } = await db.query(
    `select 1 from responses where survey_id = $1 and respondent_key = $2`,
    [surveyId, respondentKey],
  );
  return rows.length > 0;
}

export type SubmitStatus =
  | "accepted"
  | "completed"
  | "closed"
  | "duplicate"
  | "invalid"
  | "expired"
  | "suspended"
  | "not_found";

export async function submitResponse(
  surveyId: string,
  input: { answers: unknown; relation?: unknown },
  respondentKey: string,
  now = new Date(),
  from: Origin = "none",
): Promise<{ status: SubmitStatus; remaining?: number }> {
  if (validateAnswers(input.answers, { allowUnknown: true }) !== null) {
    return { status: "invalid" };
  }
  const answers = input.answers as number[];
  const relation =
    typeof input.relation === "string" &&
    RELATIONS.some((r) => r.id === input.relation)
      ? input.relation
      : null;
  const db = await getDb();
  return db.transaction(async (tx) => {
    // この診断の行を止め、同時に来た回答を 1 件ずつ順に処理する（§11.2）
    const { rows } = await tx.query<SurveyRow>(
      `select * from surveys where id = $1 for update`,
      [surveyId],
    );
    const row = rows[0];
    if (!row) return { status: "not_found" as const };
    if (row.suspended_at) return { status: "suspended" as const };
    const status = effectiveStatus(row, now);
    if (status === "expired") return { status: "expired" as const };
    if (status !== "open" || row.response_count >= row.target_count) {
      return { status: "closed" as const };
    }
    const dup = await tx.query(
      `select 1 from responses where survey_id = $1 and respondent_key = $2`,
      [surveyId, respondentKey],
    );
    if (dup.rows.length > 0) return { status: "duplicate" as const };
    // 日時は日にちまでにする（細かい時刻は、だれの回答かを推し量る手がかりになるため。§11.2）
    await tx.query(
      `insert into responses (survey_id, respondent_key, answers, relation, created_at)
       values ($1, $2, $3, $4, date_trunc('day', now(), 'UTC'))`,
      [surveyId, respondentKey, answers, relation],
    );
    // 受け付けたときだけ数える。二重の回答は上で断っているので、送り直しで二重に数えない（§11.11）
    await recordResponse(tx, surveyId, from, now);
    const count = row.response_count + 1;
    if (count < row.target_count) {
      await tx.query(`update surveys set response_count = $2 where id = $1`, [
        surveyId,
        count,
      ]);
      return {
        status: "accepted" as const,
        remaining: row.target_count - count,
      };
    }
    await complete(tx, row, count, now);
    // 完成は診断ごとに最初の 1 回だけ数える（人数をふやして出し直した結果は数えない）
    await markFirst(tx, surveyId, "completed", now);
    return { status: "completed" as const, remaining: 0 };
  });
}

// N 人目を受け付けたのと同じトランザクションの中で、結果を 1 回だけ計算して確定する
async function complete(
  tx: Queryable,
  row: SurveyRow,
  count: number,
  now: Date,
): Promise<void> {
  const { rows } = await tx.query<{
    answers: number[];
    relation: string | null;
  }>(
    `select answers, relation from responses where survey_id = $1 order by id`,
    [row.id],
  );
  const result = computeResult(
    rows.map((r) => ({ answers: r.answers.map(Number), relation: r.relation })),
    row.self_answers ? row.self_answers.map(Number) : null,
    shownCounts(row),
  );
  await tx.query(
    `update surveys
       set response_count = $2, status = 'completed', completed_at = $3,
           delete_at = $4, result = $5,
           shown_counts = array_append(shown_counts, $6::integer)
     where id = $1`,
    [
      row.id,
      count,
      now,
      new Date(now.getTime() + KEEP_COMPLETED_DAYS * DAY),
      JSON.stringify(result),
      count,
    ],
  );
}

export interface HostView {
  surveyId: string;
  // グループ診断（§4.16）で作った診断なら、そのグループの ID（グループのページへ戻るため）。ふつうの診断は null
  groupId: string | null;
  nickname: string;
  status: Status;
  // 運営者が一時停止しているか（§8.6）。結果は見られるが、受付・公開・人数や期限の変更・特典の支払いはできない
  suspended: boolean;
  targetCount: number;
  responseCount: number;
  hasSelf: boolean;
  // 自己回答ができるか（受付中・結果が出たあと。期限切れと古い版の問の診断はできない。§4.4）
  selfOpen: boolean;
  selfAnswers: number[] | null;
  // 自己回答を、結果を一度でも見たあとに保存したか（結果に引きずられているかもしれないと、比較の下に添える。§7.6）
  selfAfterResult: boolean;
  extended: boolean;
  expiresAt: string;
  deleteAt: string | null;
  // 結果が出た日時（結果が出ていなければ null）。「前回（M月D日）」に使う（§4.11）
  completedAt: string | null;
  // 保存期限までの残り日数（切り上げ）
  daysLeft: number | null;
  shareId: string | null;
  // くわしい結果のページ（§4.12）のリンクの ID と、いま公開できるか（sharingInForce）
  detailId: string | null;
  canShareDetail: boolean;
  result: Result | null;
  // 軸ごとの、友達の見え方の散らばり（§7.3）。結果が出た診断だけ。保存した回答から、見るときに計算する
  spreads: (Spread | null)[] | null;
  // 無料の「友達の多くがうなずいた行動」（§4.11・§7.5）。結果が出た、いまの版の問の診断だけ。保存した回答から、見るときに選ぶ。
  // 送るのは問の番号・要約・答えた人数・「そう思う」の人数だけ（§8.5）
  topBehaviors: TopBehavior[] | null;
  // 人数をふやすときの最小の人数。ふやせないなら null（§5.4）
  raiseMin: number | null;
  // くわしい分析を開いたか・その中身（§4.11）
  premium: boolean;
  analysis: DetailedAnalysis | null;
  // くわしい分析の読み物（タイプごとの文＋その人の結果から組み立てた文）。特典を開いた診断だけ、サーバーで組み立てる。
  // 画面の JS に 16 タイプ分の本文を入れない（支払わなくても読めてしまい、全員が毎回ダウンロードすることになるため）
  reading: DeepReading | null;
  // タコ占いの合言葉（2027-01-12 より前に「特典つきの応援」を申し込んだ診断だけ。サポーターのシールもこの診断だけ）
  fortuneCode: string | null;
  // くわしい分析を売れるときの値段。販売を止めている・出せる問いが 1 つもない・もう買ったなら null
  offer: PremiumOffer | null;
  // 「特典つきの応援」で選べる金額（規約の改定の効力日より前だけ。それ以外は null）
  support: number[] | null;
  // 自分と友達で見方の向きが分かれた質問があるか（はじめの 1 回の判定。まだ・分からないときは null）
  splitMark: boolean | null;
  // 「読んでよかった？」を聞くか（買った診断で、まだ答えていないとき）
  askFeedback: boolean;
}

// §5.4：ふやせる最小の人数。受付中は 1 人以上、結果が出たあとは 3 人以上ふやす。上限は 30 人。
// 特典を開いた（支払った）診断は、結果が出たあとはふやせない（結果と特典を、結果が出てから 180 日見られるようにするため）
function raiseMinOf(row: SurveyRow, status: Status): number | null {
  if (row.question_version !== QUESTION_VERSION) return null;
  if (row.suspended_at) return null;
  if (status !== "open" && status !== "completed") return null;
  if (status === "completed" && row.premium_at) return null;
  const min =
    row.target_count + (status === "completed" ? MIN_RAISE_AFTER_RESULT : 1);
  return min <= MAX_TARGET ? min : null;
}

async function findByHostKey(
  q: Queryable,
  hostKey: string,
  lock = false,
  now = new Date(),
) {
  const { rows } = await q.query<SurveyRow>(
    // 保存期限を過ぎた診断は、定時処理で消す前でも、ないものとして扱う
    `select * from surveys where host_key_hash = $1
       and (delete_at is null or delete_at > $2)${lock ? " for update" : ""}`,
    [hashKey(hostKey), now],
  );
  return rows[0] ?? null;
}

// 結果を表示した（§11.11）。結果が出た診断について、最初の 1 回だけ数える
export async function markResultView(
  hostKey: string,
  now = new Date(),
): Promise<boolean> {
  const db = await getDb();
  const row = await findByHostKey(db, hostKey, false, now);
  if (!row || effectiveStatus(row, now) !== "completed") return false;
  return markFirst(db, row.id, "result_view", now);
}

// 「つくった診断」の一覧に出す状態だけ（回答の読み出しや分析をしない）
export async function getHostSummary(
  hostKey: string,
  now = new Date(),
): Promise<{
  status: Status;
  targetCount: number;
  responseCount: number;
  // 結果が出た日時。トップの「前回から 3 か月。もう一度聞いてみる？」に使う（§4.2）
  completedAt: string | null;
} | null> {
  const db = await getDb();
  const row = await findByHostKey(db, hostKey, false, now);
  if (!row) return null;
  const status = effectiveStatus(row, now);
  return {
    status,
    targetCount: row.target_count,
    responseCount: row.response_count,
    completedAt:
      status === "completed" && row.completed_at
        ? toDate(row.completed_at)!.toISOString()
        : null,
  };
}

async function responseAnswers(
  q: Queryable,
  surveyId: string,
): Promise<number[][]> {
  const { rows } = await q.query<{ answers: number[] }>(
    `select answers from responses where survey_id = $1 order by id`,
    [surveyId],
  );
  return rows.map((r) => r.answers.map(Number));
}

// 見方の向きが分かれた質問があるかを残す。先に残っていれば、そちらを使う（あとの答え直しでは変えない）
async function saveSplitMark(
  q: Queryable,
  surveyId: string,
  mark: boolean,
): Promise<boolean> {
  const { rows } = await q.query<{ split_mark: boolean }>(
    `update surveys set split_mark = coalesce(split_mark, $2)
      where id = $1 returning split_mark`,
    [surveyId, mark],
  );
  return rows[0]?.split_mark ?? mark;
}

// 結果の画面に出す中身。散らばりとくわしい分析は、保存した回答から作る（前に出た結果にも使える）。
// 回答はその診断の問の版の番号で並んでいるので、散らばり（いまの版の問の極で数える）は、いまの版だけ
function contentOf(
  row: SurveyRow,
  result: Result | null,
  answers: number[][],
): Pick<HostView, "spreads" | "topBehaviors" | "analysis" | "reading"> {
  const current = row.question_version === QUESTION_VERSION;
  const spreads = result && current ? axisSpreads(answers, result.axes) : null;
  const analysis =
    row.premium_at && result
      ? analyze(
          answers,
          row.self_answers ? row.self_answers.map(Number) : null,
          row.question_version,
          shownCounts(row),
        )
      : null;
  return {
    spreads,
    topBehaviors:
      result && current ? topBehaviors(answers, shownCounts(row)) : null,
    analysis,
    reading:
      analysis && result
        ? deepReading(
            result.type,
            result.axes,
            analysis,
            spreads,
            result.self?.axes ?? null,
          )
        : null,
  };
}

export async function getHost(
  hostKey: string,
  now = new Date(),
): Promise<HostView | null> {
  const db = await getDb();
  const row = await findByHostKey(db, hostKey, false, now);
  if (!row) return null;
  const status = effectiveStatus(row, now);
  const premium = Boolean(row.premium_at);
  const selfAnswers = row.self_answers ? row.self_answers.map(Number) : null;
  // 確定した診断だけ結果を返す
  const result = status === "completed" ? parseResult(row.result) : null;
  const answers = result ? await responseAnswers(db, row.id) : [];
  const { spreads, topBehaviors, analysis, reading } = contentOf(
    row,
    result,
    answers,
  );
  // 売り場（§4.11）。中身を出せる問いが 1 つもない診断では売らない
  let offer: PremiumOffer | null = null;
  let support: number[] | null = null;
  let splitMark: boolean | null = null;
  if (result && !premium && !row.suspended_at) {
    support = await currentSupport(now);
    offer = await currentOffer(now);
    if (offer) {
      const a = analyze(
        answers,
        selfAnswers,
        row.question_version,
        shownCounts(row),
      );
      if (a.questions.length === 0) offer = null;
      else
        splitMark =
          row.split_mark ??
          (selfAnswers
            ? await saveSplitMark(db, row.id, a.diverged.length > 0)
            : null);
    }
  }
  return {
    surveyId: row.id,
    groupId: row.group_id ?? null,
    nickname: row.nickname,
    status,
    suspended: Boolean(row.suspended_at),
    targetCount: row.target_count,
    responseCount: row.response_count,
    hasSelf: row.self_answers !== null,
    selfOpen: selfOpenOf(row, status),
    selfAnswers,
    selfAfterResult:
      row.self_answers !== null && Boolean(row.self_after_result),
    extended: row.extended,
    expiresAt: toDate(row.expires_at)!.toISOString(),
    deleteAt: row.delete_at ? toDate(row.delete_at)!.toISOString() : null,
    completedAt:
      result && row.completed_at
        ? toDate(row.completed_at)!.toISOString()
        : null,
    daysLeft: row.delete_at
      ? Math.max(
          0,
          Math.ceil((toDate(row.delete_at)!.getTime() - now.getTime()) / DAY),
        )
      : null,
    shareId: row.share_id,
    detailId: row.detail_id ?? null,
    canShareDetail: result !== null && !row.suspended_at && sharingInForce(now),
    result,
    spreads,
    topBehaviors,
    raiseMin: raiseMinOf(row, status),
    premium,
    analysis,
    reading,
    fortuneCode: premium ? (row.fortune_code ?? null) : null,
    offer,
    support,
    splitMark,
    askFeedback:
      premium &&
      result !== null &&
      revisionInForce(now) &&
      !(await hasFeedback(db, row.offer_record_id)),
  };
}

export type HostActionStatus =
  "ok" | "not_found" | "not_open" | "invalid" | "already";

export async function saveSelf(
  hostKey: string,
  answers: unknown,
  now = new Date(),
): Promise<HostActionStatus> {
  if (validateAnswers(answers, { allowUnknown: false }) !== null)
    return "invalid";
  const db = await getDb();
  return db.transaction(async (tx) => {
    const row = await findByHostKey(tx, hostKey, true, now);
    if (!row) return "not_found";
    const status = effectiveStatus(row, now);
    if (!selfOpenOf(row, status)) return "not_open";
    // 結果を一度でも見たあと（結果が出ている・人数をふやして受付に戻した）に答えたかを覚える。
    // 結果に引きずられているかもしれないので、比較の下に一言添える（断りはしない。§4.4・§7.6）
    const afterResult = status === "completed" || shownCounts(row).length > 0;
    // 結果が出ているなら、同じトランザクションの中で、保存した結果の「周りと自分の比較」（self）だけを作り直す。
    // 周りから見た判定（axes）は変えない（§6.4 の 2 で自己回答を使うのは、結果を計算するときだけ）
    const self =
      status === "completed" && row.result !== null
        ? buildSelf(answers as number[], parseResult(row.result)!.axes)
        : null;
    await tx.query(
      `update surveys
          set self_answers = $2, self_after_result = $3,
              result = case when $4::jsonb is null then result
                            else jsonb_set(result, '{self}', $4::jsonb) end
        where id = $1`,
      [row.id, answers, afterResult, self ? JSON.stringify(self) : null],
    );
    return "ok";
  });
}

export async function extendSurvey(
  hostKey: string,
  now = new Date(),
): Promise<HostActionStatus> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const row = await findByHostKey(tx, hostKey, true, now);
    if (!row) return "not_found";
    if (effectiveStatus(row, now) !== "open" || row.suspended_at)
      return "not_open";
    if (row.extended) return "already";
    const next = new Date(
      toDate(row.expires_at)!.getTime() + EXTEND_DAYS * DAY,
    );
    await tx.query(
      `update surveys set expires_at = $2, extended = true where id = $1`,
      [row.id, next],
    );
    return "ok";
  });
}

// §5.4：人数をふやす。同じ招待リンクで受付を続け、前の回答はそのまま使う。
// 結果が出ていた診断は受付中に戻し、新しい人数がそろったら結果を出し直す
// （それまでの結果と公開リンクは消す。受付の期限は今日から 30 日にし、延長をもう一度使えるようにする）
// from：ホストが見ていた状態。いまの状態とちがえば何もしない（受付中のつもりでふやす間に結果が出ていたら、
// 見ないまま結果を消してしまうため）
// premium：特典を開いた診断は、結果が出たあとはふやせない（結果と特典を 180 日見られる約束のため。利用規約 第4条の2）
// paying：特典の支払いのページで払われたか確かめられない（払われたあとで結果を消さないよう、ふやさない）
export type RaiseStatus = HostActionStatus | "premium" | "paying";

export async function raiseTarget(
  hostKey: string,
  target: unknown,
  now = new Date(),
  from?: "open" | "completed",
  fetchImpl: typeof fetch = fetch,
): Promise<RaiseStatus> {
  const n = Number(target);
  const db = await getDb();
  return db.transaction(async (tx): Promise<RaiseStatus> => {
    const row = await findByHostKey(tx, hostKey, true, now);
    if (!row) return "not_found";
    const status = effectiveStatus(row, now);
    if (from && from !== status) return "not_open";
    if (status === "completed" && row.premium_at) return "premium";
    const min = raiseMinOf(row, status);
    if (min === null) return "not_open";
    if (!Number.isInteger(n) || n < min || n > MAX_TARGET) return "invalid";
    if (status === "open") {
      await tx.query(`update surveys set target_count = $2 where id = $1`, [
        row.id,
        n,
      ]);
    } else {
      // 開いていた特典の支払いのページは、結果を消す前に閉じる（受付中に戻ったあとで払われないように）
      const checkout = (row as { checkout_session_id?: string | null })
        .checkout_session_id;
      if (
        checkout &&
        (await closeCheckout(checkout, undefined, fetchImpl)) !== "closed"
      )
        return "paying";
      await tx.query(
        `update surveys
         set status = 'open', target_count = $2, result = null, completed_at = null,
             delete_at = null, share_id = null, detail_id = null, expires_at = $3, extended = false,
             checkout_session_id = null, checkout_age = null,
             checkout_agreed_at = null, checkout_terms = null, split_mark = null
         where id = $1`,
        [row.id, n, new Date(now.getTime() + OPEN_DAYS * DAY)],
      );
    }
    return "ok";
  });
}

export async function setShare(
  hostKey: string,
  on: boolean,
  now = new Date(),
): Promise<{ status: HostActionStatus; shareId?: string | null }> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const row = await findByHostKey(tx, hostKey, true, now);
    if (!row) return { status: "not_found" as const };
    if (effectiveStatus(row, now) !== "completed")
      return { status: "not_open" as const };
    if (!on) {
      await tx.query(`update surveys set share_id = null where id = $1`, [
        row.id,
      ]);
      return { status: "ok" as const, shareId: null };
    }
    // 一時停止中は、公開をやめることはできるが、新しく公開することはできない
    if (row.suspended_at) return { status: "not_open" as const };
    if (row.share_id) return { status: "ok" as const, shareId: row.share_id };
    const shareId = newId();
    await tx.query(`update surveys set share_id = $2 where id = $1`, [
      row.id,
      shareId,
    ]);
    await markFirst(tx, row.id, "public_created", now);
    return { status: "ok" as const, shareId };
  });
}

// くわしい結果のページ（§4.12）を公開する・やめる。公開できるのは、プライバシーポリシーで知らせた日から（sharingInForce）
export async function setDetailShare(
  hostKey: string,
  on: boolean,
  now = new Date(),
): Promise<{ status: HostActionStatus; detailId?: string | null }> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const row = await findByHostKey(tx, hostKey, true, now);
    if (!row) return { status: "not_found" as const };
    if (effectiveStatus(row, now) !== "completed")
      return { status: "not_open" as const };
    if (on && (row.suspended_at || !sharingInForce(now)))
      return { status: "not_open" as const };
    if (on && row.detail_id)
      return { status: "ok" as const, detailId: row.detail_id };
    const detailId = on ? newId() : null;
    await tx.query(`update surveys set detail_id = $2 where id = $1`, [
      row.id,
      detailId,
    ]);
    return { status: "ok" as const, detailId };
  });
}

// 運営者が、報告された診断を一時停止する・元に戻す（§8.6）。どちらも何度押しても同じ結果になる。
// 停止しても、回答・結果・公開リンクの ID は消さない。戻すと、受付中だった診断の期限を、止めていた時間だけのばす
//（止めているあいだに定時処理で期限切れになった診断は、期限切れのまま）
export async function setSuspended(
  surveyId: string,
  on: boolean,
  now = new Date(),
): Promise<boolean> {
  const db = await getDb();
  const { rows } = await db.query(
    on
      ? `update surveys set suspended_at = coalesce(suspended_at, $2::timestamptz)
          where id = $1 returning id`
      : `update surveys
            set expires_at = case when status = 'open' and suspended_at is not null
                                  then expires_at + ($2::timestamptz - suspended_at)
                                  else expires_at end,
                suspended_at = null
          where id = $1 returning id`,
    [surveyId, now],
  );
  return rows.length > 0;
}

// 公開リンクの ID から、診断の ID を引く（公開カードからの報告で、どの診断かを特定するため）。
// 運営者の問い合わせの記録にだけ使い、画面には返さない（公開カードを見た人に、招待リンクが分かってしまうため）
export async function surveyIdOfShare(shareId: string): Promise<string | null> {
  const db = await getDb();
  const { rows } = await db.query<{ id: string }>(
    `select id from surveys where share_id = $1 or detail_id = $1`,
    [shareId],
  );
  return rows[0]?.id ?? null;
}

// 運営者が、報告された診断を消す（利用規約 第4条）
export async function deleteSurveyById(surveyId: string): Promise<boolean> {
  const db = await getDb();
  const { rows } = await db.query(
    `delete from surveys where id = $1 returning id`,
    [surveyId],
  );
  return rows.length > 0;
}

export async function deleteSurvey(hostKey: string): Promise<HostActionStatus> {
  const db = await getDb();
  const { rows } = await db.query(
    `delete from surveys where host_key_hash = $1 returning id`,
    [hashKey(hostKey)],
  );
  return rows.length > 0 ? "ok" : "not_found";
}

// 公開リンク用。シェア画像と同じ内容だけを返す（§4.12）
export interface SharedView {
  nickname: string;
  n: number;
  type: Result["type"];
  axes: Pick<Result["axes"][number], "axis" | "pole" | "percent" | "tie">[];
}

export function toShared(nickname: string, result: Result): SharedView {
  return {
    nickname,
    n: result.n,
    type: result.type,
    axes: result.axes.map(({ axis, pole, percent, tie }) => ({
      axis,
      pole,
      percent,
      tie,
    })),
  };
}

async function findPublic(
  column: "share_id" | "detail_id",
  id: string,
): Promise<{ row: SurveyRow; result: Result } | null> {
  const db = await getDb();
  const { rows } = await db.query<SurveyRow>(
    `select * from surveys where ${column} = $1 and status = 'completed'
       and suspended_at is null
       and (delete_at is null or delete_at > now())`,
    [id],
  );
  const row = rows[0];
  const result = row ? parseResult(row.result) : null;
  return row && result ? { row, result } : null;
}

export async function getShared(shareId: string): Promise<SharedView | null> {
  const found = await findPublic("share_id", shareId);
  return found && toShared(found.row.nickname, found.result);
}

// くわしい結果のページ（§4.12）。作った人の結果の画面と同じ中身を返す。
// 診断の ID・期限・タコ占いの合言葉（だれかが先に使えてしまう）・答えの生の値は入れない
export type SharedDetail = Pick<
  HostView,
  | "nickname"
  | "selfAfterResult"
  | "spreads"
  | "topBehaviors"
  | "analysis"
  | "reading"
> & { result: Result };

export async function getSharedDetail(
  detailId: string,
): Promise<SharedDetail | null> {
  if (!isShareId(detailId)) return null;
  const found = await findPublic("detail_id", detailId);
  if (!found) return null;
  const { row, result } = found;
  return {
    nickname: row.nickname,
    selfAfterResult:
      row.self_answers !== null && Boolean(row.self_after_result),
    result,
    ...contentOf(row, result, await responseAnswers(await getDb(), row.id)),
  };
}

// 公開リンクの見出しの画像（/api/og）用。中身はどちらのリンクでもタイプのカードだけ
export async function getSharedCard(id: string): Promise<SharedView | null> {
  const found =
    (await findPublic("share_id", id)) ?? (await findPublic("detail_id", id));
  return found && toShared(found.row.nickname, found.result);
}

// 2 人の結果を並べる（§4.15）。どちらも公開中のカードのときだけ、公開カードと同じ中身を返す。
// 形がちがう・同じカードどうしなら、データベースに問い合わせる前に断る
export async function getSharedPair(
  a: string,
  b: string,
): Promise<[SharedView, SharedView] | null> {
  if (!isShareId(a) || !isShareId(b) || a === b) return null;
  const [va, vb] = await Promise.all([getShared(a), getShared(b)]);
  return va && vb ? [va, vb] : null;
}

// 1 日 1 回の定時処理（§5.2・§11.2）
export async function cleanup(
  now = new Date(),
): Promise<{ expired: number; deleted: number }> {
  const db = await getDb();
  const expired = await db.query(
    `update surveys set status = 'expired', delete_at = $2
      where status = 'open' and (expires_at <= $1 or question_version <> $3) returning id`,
    [now, new Date(now.getTime() + KEEP_EXPIRED_DAYS * DAY), QUESTION_VERSION],
  );
  const deleted = await db.query(
    `delete from surveys where delete_at is not null and delete_at <= $1 returning id`,
    [now],
  );
  return { expired: expired.rows.length, deleted: deleted.rows.length };
}
