import { createParser } from "@openuidev/react-lang";
import { collectFields, pageTitle } from "./fields";
import { library } from "./library";
import type { Field } from "./types";

let parser: ReturnType<typeof createParser> | null = null;

/** Reads a (possibly partial) program into its page title and field schema. */
export function parseProgram(program: string): { title: string; fields: Field[]; ok: boolean } {
  parser ??= createParser(library.toJSONSchema(), library.root);
  try {
    const result = parser.parse(program);
    return { title: pageTitle(result.root), fields: collectFields(result.root), ok: !!result.root };
  } catch {
    return { title: "Untitled page", fields: [], ok: false };
  }
}
