// 保存した結果の数字を、表示する文に組み立てる（仕様書 §7.5・§7.6・§7.7）。
// 文の型はここにまとめ、数字はすべて結果から差し込む。

import {
  QUESTIONS,
  SUMMARIES_V1,
  type Axis,
  type Pole,
} from "../data/questions";
import {
  AXES,
  POLE_LABEL,
  getType,
  relationLabel,
  type TypeCode,
} from "../data/framework";
import {
  ALGORITHM_VERSION,
  CLEAR_PERCENT,
  UNCOMPARED_RELATIONS,
  fewDataNote,
  type AxisResult,
  type Insight,
  type Result,
  type SelfAxis,
  type TopBehavior,
} from "./scoring";

function poleName(p: Pole): string {
  return POLE_LABEL[p].name;
}

// 軸の呼び方は、画面のメーターと同じ「左の極／右の極」（「判断」などの軸名は画面に出ていないので使わない）
export function axisPair(a: Axis | string): string {
  const def = AXES.find((x) => x.axis === a)!;
  return `${poleName(def.left)}／${poleName(def.right)}`;
}

// 問の要約。1 版（24 問）で出した結果は、そのときの問の番号で書かれている
function summaryOf(no: number, version: number): string {
  return version === 1 ? SUMMARIES_V1[no - 1] : QUESTIONS[no - 1].summary;
}

// 人数の言い方（§7.5）：答えた友達の全員（N 人全員が 1〜7 で答え、全員が同じ答え）なら「全員」と添える。それ以外は人数だけ。
// N を持たない以前の結果は、だれにも出る基本の問のときだけ、答えた人の全員で「全員」と言う
// （深掘りの問は一部の人にしか出ないので、答えた人の全員でも、友達の全員とは言えない）
function countPhrase(
  count: number,
  answered: number,
  no: number,
  version: number,
  n: number | undefined,
): string {
  const everyone =
    n !== undefined
      ? count === answered && answered === n
      : count === answered &&
        version !== 1 &&
        QUESTIONS[no - 1].stage === "core";
  if (everyone) return `${answered} 人中 ${count} 人（全員）`;
  return `${answered} 人中 ${count} 人`;
}

function joinBold(words: string[]): string {
  return words.map((w) => `**${w}**`).join("・");
}

export interface Line {
  rule: string;
  // **で囲んだ部分は太字で表示する
  text: string;
}

// D5・D6 の行動が、その軸の判定と逆向きに見えるとき、その軸の判定（§7.5）。
// 例：判定は内向なのに、外向の行動に全員が「そう思う」。ずれをはっきり書かないと、矛盾して見える。
// 1 版の結果は問の番号がちがうので見ない。ど真ん中の軸は両方の顔があるので、ずれとは言わない
function opposingAxis(
  no: number,
  agree: boolean,
  version: number,
  axes: AxisResult[] | undefined,
): AxisResult | null {
  if (version === 1 || !axes) return null;
  const q = QUESTIONS[no - 1];
  const a = axes.find((x) => x.axis === q.axis);
  if (!a || a.tie) return null;
  // 「そう思う」はその問の極の行動、「ちがう」は反対の極の行動として見る
  return (q.pole === a.pole) !== agree ? a : null;
}

// 判定の言い方。55% 未満（ほぼ半々）なら「わずかに」と添える
function judged(a: AxisResult): string {
  return `判定は${a.percent < 55 ? "わずかに" : ""}**${poleName(a.pole)}**（${a.percent}%）`;
}

// D5 や「友達の多くがうなずいた行動」の行動が、その軸の判定と逆向きのときに添える文（そうでなければ null）
function agreeAgainst(
  no: number,
  version: number,
  axes: AxisResult[] | undefined,
): string | null {
  const a = opposingAxis(no, true, version, axes);
  return a
    ? `${judged(a)}ですが、この行動には**${poleName(QUESTIONS[no - 1].pole)}**の顔が出ています`
    : null;
}

// D6（多くが「ちがう」）で、長所として書いた問のとき、短所を突きつけずに反対側の良さとして言う（§7.5・§7.9）。
// 「ちがう」だけでは反対の行動まで確かめたことにならないので、「かもしれません」で結ぶ。鍵はいまの版の問の番号
export const D6_BRIGHT: Record<number, string> = {
  1: "相手のペースを見てから話す人",
  9: "数字より、感覚やイメージで伝える人",
  13: "細かいことにこだわらない人",
  16: "理由をたずねるより、まず受け止めて動く人",
  17: "答えを急がず、まず話を聞く人",
  18: "気持ちの話より先に、どうするかを考える人",
  20: "周りに合わせすぎず、自分の考えで決める人",
  25: "予定を決めすぎず、その場に合わせて動く人",
  27: "片づけの細かさにはこだわらない人",
  29: "予定表にしばられずに動く人",
};

export function describeInsight(
  insight: Insight,
  version = ALGORITHM_VERSION,
  axes?: AxisResult[],
): Line {
  switch (insight.rule) {
    case "D1": {
      const { pole, p, N, unanimous } = insight.params;
      // D2（全員の意見が一致）と同じ極なら、ここで一緒に書く（visibleInsights）
      const all = unanimous ? `${N} 人全員の意見が一致しています。` : "";
      // 「看板」と言い切るのは、しっかり（65%）以上のときだけ
      if (p < CLEAR_PERCENT) {
        return {
          rule: "D1",
          text: `いちばん寄ったのは**${poleName(pole)}**（${p}%）。${all}ただ、どの軸もはっきりとは寄っておらず、友達からは、ほかのタイプの顔も少しずつ見えているようです`,
        };
      }
      return {
        rule: "D1",
        text: unanimous
          ? `いちばんハッキリ出たのは**${poleName(pole)}**（${p}%）。${N} 人全員の意見がそろっていて、答えた友達から見ると、ここがあなたの「看板」のようです`
          : `いちばんハッキリ出たのは**${poleName(pole)}**（${p}%）。${N} 人から見ると、ここがあなたの「看板」のようです`,
      };
    }
    case "D2": {
      const { poles, N } = insight.params;
      // 一致は点の向きだけで決まるので、ほぼ半々でも出る。「そろってこう映っている」と言うのは、しっかり（65%）以上だけ
      const clear = (p: Pole) =>
        (axes?.find((a) => a.pole === p)?.percent ?? 0) >= CLEAR_PERCENT;
      const strong = poles.filter(clear);
      const mild = poles.filter((p) => !clear(p));
      const parts: string[] = [];
      if (strong.length > 0)
        parts.push(
          `${joinBold(strong.map(poleName))}は ${N} 人全員の意見が一致。答えた友達には、そろってこう映っています`,
        );
      if (mild.length > 0)
        parts.push(
          `${joinBold(mild.map(poleName))}は ${N} 人とも同じ向き。ただ、寄り方ははっきりとまでは言えません`,
        );
      return { rule: "D2", text: parts.join("。") };
    }
    case "D3": {
      const { pairs, middle } = insight.params;
      const name = ([l, r]: [Pole, Pole]) =>
        `**${poleName(l)}**と**${poleName(r)}**`;
      // 全員がちょうど真ん中に答えた軸は、使い分けているのではなく、みんな真ん中寄りに見ている（§7.5）
      const still = pairs.filter((_, i) => middle?.[i]).map(name);
      const mixed = pairs.filter((_, i) => !middle?.[i]).map(name);
      const parts: string[] = [];
      if (mixed.length > 0)
        parts.push(
          `${mixed.join("、")}はちょうど半々。友達には、場面や相手によって使い分けているように見えています`,
        );
      if (still.length > 0)
        parts.push(
          `${still.join("、")}はちょうど半々。どちらかに寄ったというより、みんな真ん中寄りに見ています`,
        );
      return { rule: "D3", text: parts.join("。") };
    }
    case "D4":
      return {
        rule: "D4",
        text: `${joinBold(insight.params.axes.map(axisPair))}は、友達の意見が分かれました。見せている顔が、相手によってちがうのかも`,
      };
    case "D5": {
      const { no, answered, count, N } = insight.params;
      const head = `${countPhrase(count, answered, no, version, N)}が『${summaryOf(no, version)}』に「そう思う」。`;
      return {
        rule: "D5",
        text: `${head}${agreeAgainst(no, version, axes) ?? "友達の目にもはっきり映っている行動です"}`,
      };
    }
    case "D6": {
      const { no, answered, count } = insight.params;
      const a = opposingAxis(no, false, version, axes);
      const bright = version === 1 ? undefined : D6_BRIGHT[no];
      if (bright && !a)
        return {
          rule: "D6",
          text: `友達からは、${bright}に見えているのかもしれません。『${summaryOf(no, version)}』は、${answered} 人中 ${count} 人が「ちがう」寄りでした`,
        };
      const head = `『${summaryOf(no, version)}』は ${answered} 人中 ${count} 人が「ちがう」寄り。`;
      return {
        rule: "D6",
        text: a
          ? `${head}${judged(a)}でも、この行動はあまり見られていないようです`
          : `${head}友達から見ると、あまりしない行動のようです`,
      };
    }
    case "D7": {
      const { no, count } = insight.params;
      return {
        rule: "D7",
        text: `『${summaryOf(no, version)}』は ${count} 人が「わからない」。ここはまだ友達に見せていない一面かも`,
      };
    }
    case "D8": {
      // 「意見が割れた」軸（§6.5）：選ばれた極と同じ向きの人は、0 でない人の半分以下。強く答えた人の点の合計で決まった
      const parts = insight.params.items.map(
        ({ axis, pole }) =>
          `**${axisPair(axis)}**は友達の意見が割れました。**${poleName(pole)}**だとはっきり答えた人がいたぶん、判定は**${poleName(pole)}**です`,
      );
      return { rule: "D8", text: parts.join("。") };
    }
  }
}

// 周りと自分が同じ向きで、割合の差がこれ以下なら「ほぼ同じ」と言う（§7.6）。
// 差が 20 ポイント以上は、保存した gap（stronger・weaker）で「強め・控えめ」と言う。その間は「少し強め・少し控えめ」
export const SELF_SAME_GAP = 5;

// othersTie：周りの判定がちょうど半々か（結果の axes[].tie）。渡さないときは、割合が 50% かで見る（以前の呼び方）。
// どの軸の話か分かるよう、文頭に「外向／内向：」と軸を書く。自分を分かっている・いないとは言い切らない
export function describeSelfAxis(
  self: SelfAxis,
  othersPole: Pole,
  othersPercent: number,
  othersTie: boolean = othersPercent === 50,
): string {
  const lead = `${axisPair(self.axis)}：`;
  // 自分がど真ん中の軸。保存した結果の gap によらず、周りの判定から言い方を決める（以前の決まりで保存した結果も同じに見せる）
  if (self.tie) {
    if (othersTie)
      return `${lead}自分も周りも**どちらとも言えない**（50%）。周りには、場面によって両方の顔が見えているようです`;
    const seen =
      othersPercent >= 70
        ? `ハッキリ**${poleName(othersPole)}**（${othersPercent}%）`
        : `**${poleName(othersPole)}**寄り（${othersPercent}%）`;
    return `${lead}自分では**どちらとも言えない**（50%）、周りからは${seen}に見えています`;
  }
  // 周りがちょうど半々の軸。§6.4 で決めた極は仮のものなので、保存した gap によらず「周りからは〜に見えている」とは言わない
  if (othersTie)
    return `${lead}自分では**${poleName(self.pole)}**寄り（${self.percent}%）、周りから見ると**ちょうど半々**（50%）。両方の顔が見えているようです`;
  const both = `自分 ${self.percent}%・周り ${othersPercent}%`;
  switch (self.gap) {
    case "pole":
      return `${lead}自分では**${poleName(self.pole)}**（${self.percent}%）、周りからは**${poleName(othersPole)}**（${othersPercent}%）に見えています。意外な一面が外に出ているのかも`;
    case "stronger":
      return `${lead}自分も周りも**${poleName(self.pole)}**。周りから見たほうが強めに出ています（${both}）`;
    case "weaker":
      return `${lead}自分も周りも**${poleName(self.pole)}**。周りから見たほうが控えめに出ています（${both}）`;
    case "selfTie": // 自分がど真ん中のときだけの値なので、上で返している
    case "othersTie": // 周りがど真ん中のときだけの値なので、上で返している
    case "match": {
      const diff = othersPercent - self.percent;
      const tail =
        Math.abs(diff) <= SELF_SAME_GAP
          ? "ほぼ同じ見え方です"
          : diff > 0
            ? "周りから見たほうが少し強めです"
            : "周りから見たほうが少し控えめです";
      return `${lead}自分も周りも**${poleName(self.pole)}**（${both}）。${tail}`;
    }
  }
}

// others：周りの判定（結果の axes）。渡すと、周りがちょうど半々の軸を、達人にもギャップにも数えない
// （以前の決まりで保存した結果は、周りが半々の軸でも、仮に決めた極とのずれを「極がちがう」と数えていたため）
export function selfSummaryLabel(
  self: {
    summary: "master" | "gap" | null;
    axes: { tie: boolean; gap?: SelfAxis["gap"] }[];
  },
  others?: { tie: boolean }[],
): string | null {
  const { summary } = self;
  const othersTie = (i: number) => Boolean(others?.[i]?.tie);
  // ど真ん中の軸がある自己回答は「達人」と言わない（以前の決まりで保存した結果にも当てはめる）
  if (summary === "master")
    return self.axes.some((a, i) => a.tie || othersTie(i))
      ? null
      : "自己理解の達人";
  if (summary === "gap") {
    if (!others) return "ギャップ萌えタイプ";
    const poles = self.axes.filter(
      (a, i) => a.gap === "pole" && !othersTie(i),
    ).length;
    return poles >= 2 ? "ギャップ萌えタイプ" : null;
  }
  return null;
}

// §7.7：関係ごとの見え方。「その他」は比べない（以前に保存した結果にも当てはめる）。
// ちがいを言い切るのは、タイプの文字がちがう軸のうち、どちらの関係から見ても「やや」（55%）以上に寄っている軸があるときだけ。
// ほぼ半々の軸は、少しの差で文字が入れかわるため
export function describeRelations(result: Result): string | null {
  const list = result.relations.filter(
    (r) => !UNCOMPARED_RELATIONS.includes(r.relation),
  );
  if (list.length < 2) return null;
  const parts = list.map(
    (r) =>
      `${relationLabel(r.relation)}から見ると**${getType(r.type as TypeCode).name}**`,
  );
  const first = list[0].type;
  if (list.every((r) => r.type === first))
    return `${parts.join("、")}。どの関係から見ても、同じタイプに見えています`;
  // 2 つの関係で、文字がちがい、どちらから見ても「やや」以上の軸があるか
  const clearDiff = (
    a: (typeof list)[number],
    b: (typeof list)[number],
  ): boolean | null => {
    if (!a.clear || !b.clear) return null;
    return [0, 1, 2, 3].some(
      (i) => a.type[i] !== b.type[i] && a.clear![i] && b.clear![i],
    );
  };
  let known = true;
  let differs = false;
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const d = clearDiff(list[i], list[j]);
      if (d === null) known = false;
      else if (d) differs = true;
    }
  const tail = differs
    ? "関係によって、見せている顔が少しちがうようです"
    : known
      ? "タイプはちがって見えますが、ちがうのはほぼ半々の軸で、はっきり分かれたとは言えません"
      : "関係によってタイプがちがって見えています（ほぼ半々の軸は、少しの差で文字が入れかわることもあります）";
  return `${parts.join("、")}。${tail}`;
}

// 「友達の多くがうなずいた行動」の 1 行に添える人数と、判定と逆向きのときの一言（§4.11・§7.5）。
// 人数の言い方は D5 と同じ（答えた友達の全員なら「全員」と添える）
export function describeTopBehavior(
  b: TopBehavior,
  n: number,
  axes?: AxisResult[],
): { count: string; note: string | null } {
  return {
    count: `${countPhrase(b.agree, b.answered, b.no, ALGORITHM_VERSION, n)}が「そう思う」`,
    note: agreeAgainst(b.no, ALGORITHM_VERSION, axes),
  };
}

// §4.11：人数が少ないときの説明。問ごとの文・うなずいた行動・関係ごとの見え方が 1 つでも出ていれば、
// 「出せないことがあります」と言うと目の前の分析と食いちがって見えるので、短い一言だけにする
export function fewDataMessage(
  n: number,
  insights: Insight[],
  top: TopBehavior[] | null,
  relationsShown: boolean,
): string | null {
  if (!fewDataNote(n, insights, top, relationsShown)) return null;
  const itemShown =
    (top !== null && top.length > 0) ||
    relationsShown ||
    insights.some((i) => i.rule === "D5" || i.rule === "D6" || i.rule === "D7");
  return itemShown
    ? `人数が多いほど、出せる分析がふえます（いまは ${n} 人分）。`
    : `${n} 人の答えでは、1 人ずつの答えが分からないよう、質問ごとの分析を出せないことがあります。人数が多いほど、出せる分析がふえます。`;
}
