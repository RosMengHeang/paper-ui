import type { Field, FieldKind } from "./types";

/** Component name → the kind of mark it collects. Anything not listed is print-only content. */
export const FIELD_KINDS: Record<string, FieldKind> = {
  CheckboxGroup: "check",
  CircleOne: "circle",
  FillLine: "line",
  Question: "write",
  NumberBoxes: "number",
  Scale: "scale",
  SketchBox: "sketch",
  TickGrid: "grid",
};

/** Every field's id is its statement name, so the photo reader can map marks back to state. */
export function fieldId(statementId: string | undefined, label: string) {
  if (statementId) return statementId;
  return (
    "f_" +
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 32)
  );
}

type Node = { type?: string; typeName?: string; statementId?: string; props?: Record<string, unknown> };

function isNode(v: unknown): v is Node {
  return !!v && typeof v === "object" && (v as Node).type === "element" && typeof (v as Node).typeName === "string";
}

const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : []);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** Walks a parsed openui-lang tree in reading order and lists the fields on the page. */
export function collectFields(root: unknown): Field[] {
  const out: Field[] = [];
  const seen = new Set<string>();
  const visit = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(visit);
    if (!isNode(v)) return;
    const kind = FIELD_KINDS[v.typeName!];
    const p = v.props ?? {};
    if (kind) {
      const label = typeof p.label === "string" ? p.label : "";
      let id = fieldId(v.statementId, label || v.typeName!);
      while (seen.has(id)) id += "_";
      seen.add(id);
      const field: Field = { id, kind, no: out.length + 1, label };
      if (kind === "check" || kind === "circle") field.options = strings(p.options);
      if (kind === "grid") {
        field.rows = strings(p.rows);
        field.columns = strings(p.columns);
      }
      if (kind === "scale") {
        field.min = num(p.min) ?? 1;
        field.max = num(p.max) ?? 5;
      }
      if (kind === "number") field.digits = num(p.digits) ?? 3;
      out.push(field);
    }
    Object.values(p).forEach(visit);
  };
  visit(root);
  return out;
}

export function pageTitle(root: unknown): string {
  return isNode(root) && typeof root.props?.title === "string" ? root.props.title : "Untitled page";
}
