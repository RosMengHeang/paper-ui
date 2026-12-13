import { generateSystemPrompt, type LibrarySpec, type SystemPromptOptions } from "@openuidev/lang-core";
import spec from "@/generated/spec.json";
import type { MathGrading, MathPagePlan } from "@/lib/math/tutor";
import { formatAnswer, type AnswerValue, type FieldKind } from "@/lib/paper/types";

const library = spec as unknown as LibrarySpec;
const base = (spec as { promptOptions?: SystemPromptOptions }).promptOptions ?? {};

export function paperSystemPrompt(): string {
  return generateSystemPrompt({
    library,
    promptOptions: {
      ...base,
      additionalRules: [
        ...(base.additionalRules ?? []),
        `Today is ${new Date().toISOString().slice(0, 10)}.`,
        "When a VERIFIED ARITHMETIC TUTOR SPECIFICATION is supplied in the user prompt, treat its code-computed answers, score, explanations, and required problem IDs as ground truth. Never alter numbers, never recompute or contradict verified answers, and use the exact required statement IDs for every NumberBoxes problem.",
        "Output only openui-lang. No prose, no code fences.",
      ],
    },
  });
}

export type HistoryField = { id: string; kind: FieldKind; label: string; options?: string[]; answer: AnswerValue };
export type HistoryPage = { no: number; title: string; summary?: string; mathGrading?: MathGrading; fields: HistoryField[] };

const KIND_WORD: Record<FieldKind, string> = {
  check: "ticked",
  circle: "circled",
  line: "wrote",
  write: "wrote",
  number: "wrote the number",
  scale: "circled",
  sketch: "drew",
  grid: "ticked",
};

/** Turns the paper trail (and optional verified math tutor plan) into the user turn. */
export function paperUserPrompt(goal: string, history: HistoryPage[], nextNo: number, mathPlan?: MathPagePlan): string {
  const lines = [`What I asked for: ${goal}`];

  if (!history.length) {
    lines.push("", "This is page 1. Print the first page.");
  } else {
    const used: string[] = [];
    for (const page of history) {
      lines.push("", `--- Page ${page.no}: "${page.title}" (filled in by hand) ---`);
      for (const f of page.fields) {
        used.push(f.id);
        const options = f.options?.length ? ` [options: ${f.options.join(" | ")}]` : "";
        lines.push(`${f.id} - "${f.label}"${options}: I ${KIND_WORD[f.kind]}: ${formatAnswer(f.answer)}`);
      }
      if (page.summary) lines.push(`(Reader's note: ${page.summary})`);
    }
    lines.push("", `Field names already used (do not reuse): ${used.join(", ")}`);
    lines.push(`Now print page ${nextNo}. It must respond to what I wrote on page ${history[history.length - 1].no}.`);
  }

  if (mathPlan) {
    lines.push("", "=== VERIFIED ARITHMETIC TUTOR SPECIFICATION (CODE-COMPUTED GROUND TRUTH) ===");
    lines.push(`Target difficulty level: Level ${mathPlan.level}`);
    if (mathPlan.previousGrading) {
      const g = mathPlan.previousGrading;
      lines.push(`Verified score on page ${g.pageNo}: ${g.score}/${g.total} (${g.perfect ? "PERFECT" : g.allBlank ? "ALL BLANK" : "HAS MISTAKES"})`);
      lines.push(`Summary: ${g.focusSummary}`);
      lines.push("Verified item-by-item results (use these EXACT numbers in a Table and Box):");
      for (const item of g.items) {
        lines.push(
          `- ${item.id}: ${item.expression} | student: ${item.studentRaw ?? "(blank)"} | verified correct: ${item.expected} | status: ${item.status} | explanation: ${item.explanation}`,
        );
      }
      if (g.perfect) {
        lines.push("Requirements for this page: show the perfect score in a Box, show the verified results Table, celebrate mastery, and present the harder next-level problems below.");
      } else {
        lines.push("Requirements for this page: show the exact score in a Box, show the verified results Table, include at least one clear Note explaining a missed problem with its verified correct answer, and present the targeted follow-up problems below.");
      }
    } else {
      lines.push("Requirements for page 1: print a clean, encouraging arithmetic worksheet with the exact NumberBoxes problems listed below.");
    }
    lines.push("Required pen fields on this page (use these EXACT statement IDs and NumberBoxes digit counts):");
    for (const p of mathPlan.problems) {
      lines.push(`- ${p.id} = NumberBoxes("${p.expression} =", ${p.digits})  [skill: ${p.skillLabel}]`);
    }
    lines.push("Do NOT add extra pen fields or change any operand or statement ID.");
  }

  return lines.join("\n");
}
