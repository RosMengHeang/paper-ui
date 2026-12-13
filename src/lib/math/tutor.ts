import type { Answers, Field } from "@/lib/paper/types";

export type MathOp = "mul" | "add" | "sub" | "div";

export type MathProblem = {
  id: string;
  op: MathOp;
  a: number;
  b: number;
  expression: string;
  expected: number;
  digits: number;
  skillLabel: string;
};

export type MathGradedItem = {
  id: string;
  expression: string;
  op: MathOp;
  a: number;
  b: number;
  expected: number;
  studentRaw: string | null;
  studentNumber: number | null;
  status: "correct" | "wrong" | "blank";
  explanation: string;
};

export type MathGrading = {
  pageNo: number;
  level: number;
  score: number;
  total: number;
  perfect: boolean;
  allBlank: boolean;
  items: MathGradedItem[];
  missedSkills: MathOp[];
  nextLevel: number;
  focusSummary: string;
};

export type MathPagePlan = {
  pageNo: number;
  level: number;
  problems: MathProblem[];
  previousGrading?: MathGrading;
};

export const MATH_STARTER_GOAL = "Adaptive arithmetic worksheet";

const OP_SYMBOL: Record<MathOp, string> = {
  mul: "×",
  add: "+",
  sub: "-",
  div: "÷",
};

const SKILL_NAME: Record<MathOp, string> = {
  mul: "multiplication",
  add: "addition",
  sub: "subtraction",
  div: "division",
};

/** Detects arithmetic / math practice goals while leaving general-purpose requests untouched. */
export function isMathGoal(goal: string): boolean {
  const g = goal.toLowerCase();
  return /\b(arithmetic|math|maths|multiplication|times table|times tables|addition|subtraction|division|mental math)\b/.test(g);
}

/** Code-computed ground truth for every arithmetic problem. Never rely on LLM mental math. */
export function computeAnswer(op: MathOp, a: number, b: number): number {
  switch (op) {
    case "mul":
      return a * b;
    case "add":
      return a + b;
    case "sub":
      return a - b;
    case "div":
      if (b === 0 || a % b !== 0) throw new Error(`Division problem must be exact integer: ${a} / ${b}`);
      return a / b;
  }
}

export function makeProblem(id: string, op: MathOp, a: number, b: number): MathProblem {
  const expected = computeAnswer(op, a, b);
  const expression = `${a} ${OP_SYMBOL[op]} ${b}`;
  const digits = Math.max(2, String(Math.abs(expected)).length);
  return {
    id,
    op,
    a,
    b,
    expression,
    expected,
    digits,
    skillLabel: SKILL_NAME[op],
  };
}

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Concrete, code-verified explanation for any arithmetic item. */
export function explainProblem(item: {
  op: MathOp;
  a: number;
  b: number;
  expected: number;
  studentRaw: string | null;
  status: "correct" | "wrong" | "blank";
}): string {
  const expr = `${item.a} ${OP_SYMBOL[item.op]} ${item.b}`;
  const header =
    item.status === "wrong" && item.studentRaw
      ? `${expr} = ${item.expected} (you wrote ${item.studentRaw}).`
      : item.status === "blank"
        ? `${expr} = ${item.expected} (left blank).`
        : `${expr} = ${item.expected} (correct).`;

  switch (item.op) {
    case "mul": {
      if (item.a >= 5 && item.b >= 5 && item.a <= 12 && item.b <= 12) {
        const smaller = Math.min(item.a, item.b);
        const bigger = Math.max(item.a, item.b);
        const base = smaller * smaller;
        const diff = bigger - smaller;
        if (diff === 1) {
          return `${header} Think: ${smaller} × ${smaller} = ${base}, then ${base} + ${smaller} = ${item.expected}.`;
        }
        const half = Math.floor(bigger / 2);
        const rem = bigger - half;
        return `${header} Split ${bigger} into ${half} + ${rem}: ${smaller} × ${half} = ${smaller * half}, plus ${smaller} × ${rem} = ${smaller * rem}, total ${item.expected}.`;
      }
      const tens = Math.floor(item.a / 10) * 10;
      const ones = item.a - tens;
      if (tens > 0 && ones > 0) {
        return `${header} Split ${item.a} into ${tens} + ${ones}: ${tens} × ${item.b} = ${tens * item.b}, plus ${ones} × ${item.b} = ${ones * item.b}, total ${item.expected}.`;
      }
      return `${header} Count ${item.a} groups of ${item.b} to reach ${item.expected}.`;
    }
    case "add": {
      const aT = Math.floor(item.a / 10) * 10;
      const aO = item.a - aT;
      const bT = Math.floor(item.b / 10) * 10;
      const bO = item.b - bT;
      return `${header} Add tens (${aT} + ${bT} = ${aT + bT}) and ones (${aO} + ${bO} = ${aO + bO}), then ${aT + bT} + ${aO + bO} = ${item.expected}.`;
    }
    case "sub": {
      const bT = Math.floor(item.b / 10) * 10;
      const bO = item.b - bT;
      if (bT > 0 && bO > 0) {
        const mid = item.a - bT;
        return `${header} Subtract tens first (${item.a} - ${bT} = ${mid}), then subtract ones (${mid} - ${bO} = ${item.expected}).`;
      }
      return `${header} Count back ${item.b} from ${item.a} to get ${item.expected}.`;
    }
    case "div":
      return `${header} Check with multiplication: ${item.b} × ${item.expected} = ${item.a}, so ${expr} = ${item.expected}.`;
  }
}

type Spec = [MathOp, number, number];

const LEVEL_POOLS: Record<number, Spec[]> = {
  1: [
    ["mul", 7, 8],
    ["mul", 6, 9],
    ["add", 47, 36],
    ["sub", 92, 38],
    ["mul", 8, 6],
    ["mul", 7, 9],
    ["mul", 8, 9],
    ["mul", 6, 7],
    ["add", 58, 27],
    ["sub", 84, 29],
    ["div", 56, 7],
    ["div", 72, 8],
  ],
  2: [
    ["mul", 12, 7],
    ["mul", 9, 8],
    ["add", 68, 57],
    ["div", 84, 7],
    ["sub", 134, 58],
    ["mul", 11, 8],
    ["mul", 13, 6],
    ["add", 86, 49],
    ["sub", 142, 67],
    ["div", 96, 8],
    ["mul", 12, 9],
    ["div", 78, 6],
  ],
  3: [
    ["mul", 14, 7],
    ["mul", 16, 6],
    ["add", 148, 79],
    ["div", 108, 9],
    ["sub", 215, 78],
    ["mul", 17, 6],
    ["mul", 15, 8],
    ["add", 167, 86],
    ["sub", 243, 89],
    ["div", 126, 7],
    ["mul", 18, 5],
    ["div", 112, 8],
  ],
  4: [
    ["mul", 18, 7],
    ["mul", 24, 6],
    ["sub", 275, 138],
    ["div", 156, 12],
    ["add", 268, 177],
    ["mul", 19, 8],
    ["mul", 23, 7],
    ["sub", 342, 169],
    ["div", 168, 12],
    ["add", 349, 186],
    ["mul", 26, 6],
    ["div", 195, 13],
  ],
};

/** Generates the Page 1 arithmetic set with stable IDs p1_q1..p1_q4. Always includes 7 × 8 as p1_q1. */
export function generatePage1Problems(seed: string): MathProblem[] {
  const h = hashSeed(seed);
  const altMul: Spec[] = [
    ["mul", 6, 9],
    ["mul", 8, 6],
    ["mul", 7, 6],
  ];
  const altAdd: Spec[] = [
    ["add", 47, 36],
    ["add", 58, 27],
    ["add", 39, 45],
  ];
  const altSub: Spec[] = [
    ["sub", 92, 38],
    ["sub", 84, 29],
    ["sub", 73, 28],
  ];
  const picks: Spec[] = [
    ["mul", 7, 8],
    altMul[h % altMul.length],
    altAdd[(h >>> 3) % altAdd.length],
    altSub[(h >>> 6) % altSub.length],
  ];
  return picks.map(([op, a, b], idx) => makeProblem(`p1_q${idx + 1}`, op, a, b));
}

function parseNumericAnswer(raw: unknown): { studentRaw: string | null; studentNumber: number | null } {
  if (raw == null) return { studentRaw: null, studentNumber: null };
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return { studentRaw: String(raw), studentNumber: Math.round(raw) };
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return { studentRaw: null, studentNumber: null };
    const cleaned = trimmed.replace(/[,\s]/g, "");
    if (/^-?\d+$/.test(cleaned)) {
      return { studentRaw: trimmed, studentNumber: Number(cleaned) };
    }
    return { studentRaw: trimmed, studentNumber: null };
  }
  return { studentRaw: null, studentNumber: null };
}

/** Grades reviewed answers strictly in code against the sheet's verified problem list. */
export function gradeMathPage(problems: MathProblem[], answers: Answers, pageNo: number, level: number): MathGrading {
  const items: MathGradedItem[] = problems.map((p) => {
    const expected = computeAnswer(p.op, p.a, p.b);
    const { studentRaw, studentNumber } = parseNumericAnswer(answers[p.id]);
    const status: MathGradedItem["status"] =
      studentRaw == null ? "blank" : studentNumber === expected ? "correct" : "wrong";
    return {
      id: p.id,
      expression: p.expression,
      op: p.op,
      a: p.a,
      b: p.b,
      expected,
      studentRaw,
      studentNumber,
      status,
      explanation: explainProblem({ op: p.op, a: p.a, b: p.b, expected, studentRaw, status }),
    };
  });

  const score = items.filter((i) => i.status === "correct").length;
  const total = items.length;
  const allBlank = items.every((i) => i.status === "blank");
  const perfect = total > 0 && score === total;

  const missedSkills: MathOp[] = [];
  for (const item of items) {
    if (item.status !== "correct" && !missedSkills.includes(item.op)) {
      missedSkills.push(item.op);
    }
  }

  let nextLevel = level;
  if (perfect) nextLevel = Math.min(4, level + 1);
  else if (!allBlank && level > 1 && score <= 1) nextLevel = Math.max(1, level - 1);

  let focusSummary: string;
  if (perfect) {
    focusSummary =
      nextLevel > level
        ? `Perfect ${score}/${total}. Stepping up to Level ${nextLevel} for harder arithmetic.`
        : `Perfect ${score}/${total} at the top level. Fresh Level ${nextLevel} challenge set.`;
  } else if (allBlank) {
    focusSummary = `Sheet ${pageNo} was blank. Keep Level ${nextLevel} with a worked example and fresh warm-up problems.`;
  } else {
    const names = missedSkills.map((s) => SKILL_NAME[s]).join(" and ");
    focusSummary = `Scored ${score}/${total}. Next sheet targets ${names} at Level ${nextLevel}.`;
  }

  return {
    pageNo,
    level,
    score,
    total,
    perfect,
    allBlank,
    items,
    missedSkills,
    nextLevel,
    focusSummary,
  };
}

function relatedCandidates(missed: MathGradedItem): Spec[] {
  const { op, a, b } = missed;
  switch (op) {
    case "mul": {
      // Directly related facts sharing one factor (e.g. for 7 × 8: 7 × 9, 8 × 6, 8 × 9, 7 × 6)
      const list: Spec[] = [
        ["mul", a, b + 1],
        ["mul", b, Math.max(3, a - 1)],
        ["mul", a + 1, b],
        ["mul", Math.max(3, a - 1), b],
        ["mul", b, a + 2],
      ];
      return list.filter(([, x, y]) => x >= 3 && y >= 3 && x <= 25 && y <= 15);
    }
    case "add":
      return [
        ["add", a + 9, Math.max(15, b - 7)],
        ["add", Math.max(18, a - 8), b + 9],
        ["add", a + 12, b + 6],
      ];
    case "sub":
      return [
        ["sub", a + 7, b + 9],
        ["sub", Math.max(b + 25, a - 6), Math.max(14, b - 5)],
        ["sub", a + 13, b + 8],
      ];
    case "div": {
      const q = computeAnswer("div", a, b);
      return [
        ["div", b * (q + 1), b],
        ["div", b * Math.max(3, q - 1), b],
        ["div", (b + 1) * q, b + 1],
      ];
    }
  }
}

/** Generates the next 4 verified problems with stable IDs p{nextNo}_q1..p{nextNo}_q4. */
export function generateNextMathProblems(
  grading: MathGrading,
  nextNo: number,
  priorExpressions: string[],
  seed: string,
): MathProblem[] {
  const used = new Set(priorExpressions);
  const chosen: Spec[] = [];

  const tryAdd = (spec: Spec) => {
    if (chosen.length >= 4) return;
    const expr = `${spec[1]} ${OP_SYMBOL[spec[0]]} ${spec[2]}`;
    if (used.has(expr)) return;
    if (spec[0] === "sub" && spec[1] <= spec[2]) return;
    if (spec[0] === "div" && (spec[2] <= 1 || spec[1] % spec[2] !== 0)) return;
    used.add(expr);
    chosen.push(spec);
  };

  // 1. Target missed problems with closely related exercises first.
  const missedItems = grading.items.filter((i) => i.status !== "correct");
  for (const item of missedItems) {
    for (const cand of relatedCandidates(item)) {
      tryAdd(cand);
      if (chosen.length >= Math.min(2, missedItems.length + 1)) break;
    }
  }

  // 2. Fill remaining slots from the target level pool (prioritizing missed skills first).
  const pool = LEVEL_POOLS[grading.nextLevel] ?? LEVEL_POOLS[2];
  const offset = hashSeed(`${seed}:${nextNo}`) % pool.length;
  const rotated = [...pool.slice(offset), ...pool.slice(0, offset)];

  for (const skill of grading.missedSkills) {
    for (const spec of rotated) {
      if (spec[0] === skill) tryAdd(spec);
    }
  }
  for (const spec of rotated) {
    tryAdd(spec);
  }

  // 3. Deterministic fallback if pool was exhausted on very long sessions.
  let step = 0;
  while (chosen.length < 4) {
    step++;
    const base = 6 + ((nextNo + step) % 7);
    const mult = 4 + ((nextNo * 2 + step) % 8);
    tryAdd(["mul", base + grading.nextLevel, mult]);
  }

  return chosen.map(([op, a, b], idx) => makeProblem(`p${nextNo}_q${idx + 1}`, op, a, b));
}

const q = (s: string) => JSON.stringify(s);

/** Builds a verified, print-safe OpenUI Lang PaperPage directly from a MathPagePlan. */
export function buildMathOpenUIProgram(plan: MathPagePlan): string {
  const lines: string[] = [];
  const nextIds = plan.problems.map((p) => p.id);

  if (!plan.previousGrading) {
    const title = `Arithmetic Practice · Level ${plan.level}`;
    const intro = "Write one digit per box with a dark pen. Scan this sheet to get your score and next practice page.";
    lines.push(`root = PaperPage(${q(title)}, [practice], ${q(intro)})`);
    lines.push(`practice = Section("Solve each problem", [${nextIds.join(", ")}, tip])`);
    for (const p of plan.problems) {
      lines.push(`${p.id} = NumberBoxes(${q(`${p.expression} =`)}, ${p.digits})`);
    }
    lines.push(`tip = Note("Write neatly inside the boxes. Leave a box empty if you want a step-by-step explanation on the next sheet.")`);
    return lines.join("\n");
  }

  const g = plan.previousGrading;
  const rows = g.items.map((item) => [
    item.expression,
    item.studentRaw ?? "(blank)",
    String(item.expected),
    item.status === "correct" ? "Correct" : item.status === "blank" ? "Blank" : "Missed",
  ]);
  const missed = g.items.filter((i) => i.status !== "correct");

  let boxTitle: string;
  let boxText: string;
  let explainText: string;
  let nextTitle: string;

  if (g.perfect) {
    boxTitle = `Score: ${g.score}/${g.total} — Perfect!`;
    boxText = `Every answer on sheet ${g.pageNo} was right. Moving up to Level ${plan.level} with harder problems.`;
    explainText = `Nice work on ${g.items.map((i) => `${i.expression} = ${i.expected}`).join(", ")}. Level ${plan.level} adds bigger numbers and mixed operations.`;
    nextTitle = `Level ${plan.level} challenge`;
  } else if (g.allBlank) {
    boxTitle = `Score: 0/${g.total} — Blank sheet`;
    boxText = `No answers were read on sheet ${g.pageNo}. Here is a worked example and a fresh Level ${plan.level} set.`;
    explainText = g.items[0]?.explanation ?? "Write one digit per box and scan again.";
    nextTitle = `Fresh warm-up · Level ${plan.level}`;
  } else {
    const firstMissed = missed[0];
    boxTitle = `Score: ${g.score}/${g.total} — Review & next round`;
    boxText = `${firstMissed.expression} = ${firstMissed.expected}${firstMissed.studentRaw ? ` (you wrote ${firstMissed.studentRaw})` : ""}. Below is a quick tip and targeted ${SKILL_NAME[firstMissed.op]} practice.`;
    explainText = missed.slice(0, 2).map((m) => m.explanation).join(" ");
    nextTitle = `Targeted practice: ${SKILL_NAME[firstMissed.op]} · Level ${plan.level}`;
  }

  const pageTitle = g.perfect ? `Level ${plan.level} Arithmetic` : `Sheet ${plan.pageNo} Review & Practice`;
  const intro = g.perfect
    ? `You got ${g.score} of ${g.total} right on sheet ${g.pageNo}. Try this harder Level ${plan.level} sheet.`
    : `Checked sheet ${g.pageNo} (${g.score}/${g.total}). Review the table below, then solve the follow-up set.`;

  lines.push(`root = PaperPage(${q(pageTitle)}, [review, next_set], ${q(intro)})`);
  lines.push(`review = Section("Sheet ${g.pageNo} results", [score_box, grade_table, coaching_note])`);
  lines.push(`score_box = Box(${q(boxTitle)}, ${q(boxText)})`);
  lines.push(`grade_table = Table(["Problem", "Your answer", "Correct", "Result"], ${JSON.stringify(rows)})`);
  lines.push(`coaching_note = Note(${q(explainText)})`);
  lines.push(`next_set = Section(${q(nextTitle)}, [${nextIds.join(", ")}])`);
  for (const p of plan.problems) {
    lines.push(`${p.id} = NumberBoxes(${q(`${p.expression} =`)}, ${p.digits})`);
  }
  return lines.join("\n");
}

/** Verifies that an OpenUI Lang program matches the verified MathPagePlan (required IDs, score, and corrections). */
export function validateMathProgram(
  program: string,
  parsed: { ok: boolean; fields: Field[] },
  plan: MathPagePlan,
): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!parsed.ok) reasons.push("Program failed to parse.");

  const fieldMap = new Map(parsed.fields.map((f) => [f.id, f]));
  for (const p of plan.problems) {
    const f = fieldMap.get(p.id);
    if (!f) {
      reasons.push(`Missing required question id ${p.id}.`);
    } else if (f.kind !== "number") {
      reasons.push(`Field ${p.id} must be NumberBoxes, got ${f.kind}.`);
    } else {
      const opPattern =
        p.op === "mul" ? "[×x*]" : p.op === "add" ? "\\+" : p.op === "sub" ? "[-−]" : "[÷/]";
      const exprRe = new RegExp(`\\b${p.a}\\s*${opPattern}\\s*${p.b}\\b`, "i");
      if (!exprRe.test(f.label)) {
        reasons.push(`Field ${p.id} label "${f.label}" does not match required problem ${p.expression}.`);
      }
    }
  }

  if (plan.previousGrading) {
    const g = plan.previousGrading;
    const scoreRe = new RegExp(`\\b${g.score}\\s*(?:\\/|of|out of)\\s*${g.total}\\b`, "i");
    if (!scoreRe.test(program)) {
      reasons.push(`Missing verified score ${g.score}/${g.total}.`);
    }
    const hasMissed = g.items.some((item) => item.status !== "correct");
    if (hasMissed && !/\b(?:Note|Box)\s*\(/.test(program)) {
      reasons.push("Missing explanation Note or Box for missed arithmetic items.");
    }
    for (const item of g.items) {
      if (item.status !== "correct") {
        const expectedRe = new RegExp(`\\b${item.expected}\\b`);
        if (!expectedRe.test(program)) {
          reasons.push(`Missing verified correct answer ${item.expected} for ${item.expression}.`);
        }
      }
    }
  }

  return { ok: reasons.length === 0, reasons };
}
