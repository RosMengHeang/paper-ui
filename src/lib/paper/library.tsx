import { createLibrary, defineComponent, type PromptOptions } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { fieldId } from "./fields";
import { CheckboxField, CircleField, GridField, LineField, NumberField, ScaleField, SketchField, WriteField } from "./fields-ui";

/* ---------- Content: what the paper tells you ---------- */

const Note = defineComponent({
  name: "Note",
  description: "A short paragraph printed on the page: context, an explanation, feedback on what they wrote.",
  props: z.object({ text: z.string() }),
  component: ({ props }) => <p className="pc-note">{props.text}</p>,
});

const Box = defineComponent({
  name: "Box",
  description: "A bordered highlight: the answer, a verdict, a recommendation, a score. Use for the most important thing on the page.",
  props: z.object({ title: z.string(), text: z.string() }),
  component: ({ props }) => (
    <div className="pc-box">
      <div className="pc-box-title">{props.title}</div>
      <p>{props.text}</p>
    </div>
  ),
});

const List = defineComponent({
  name: "List",
  description: "A short printed list (facts, steps, a plan). 2-7 items.",
  props: z.object({ items: z.array(z.string()), numbered: z.boolean().optional() }),
  component: ({ props }) => {
    const Tag = props.numbered ? "ol" : "ul";
    return (
      <Tag className={props.numbered ? "pc-list pc-ol" : "pc-list"}>
        {(props.items ?? []).map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </Tag>
    );
  },
});

const Table = defineComponent({
  name: "Table",
  description: "A printed comparison or schedule table (read-only). 2-5 columns, 2-7 rows.",
  props: z.object({ columns: z.array(z.string()), rows: z.array(z.array(z.string())) }),
  component: ({ props }) => (
    <table className="pc-table">
      <thead>
        <tr>
          {(props.columns ?? []).map((c, i) => (
            <th key={i}>{c}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {(props.rows ?? []).map((row, i) => (
          <tr key={i}>
            {(Array.isArray(row) ? row : []).map((cell, j) => (
              <td key={j}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  ),
});

/* ---------- Fields: what you write back with a pen ---------- */

const CheckboxGroup = defineComponent({
  name: "CheckboxGroup",
  description: "Tick-any boxes. 2-8 short options.",
  props: z.object({ label: z.string(), options: z.array(z.string()), hint: z.string().optional() }),
  component: ({ props, statementId }) => <CheckboxField id={fieldId(statementId, props.label)} label={props.label} options={props.options ?? []} hint={props.hint} />,
});

const CircleOne = defineComponent({
  name: "CircleOne",
  description: "Pick exactly one: options printed in a row, the person circles one. 2-6 short options (1-4 words each).",
  props: z.object({ label: z.string(), options: z.array(z.string()), hint: z.string().optional() }),
  component: ({ props, statementId }) => <CircleField id={fieldId(statementId, props.label)} label={props.label} options={props.options ?? []} hint={props.hint} />,
});

const FillLine = defineComponent({
  name: "FillLine",
  description: "One short handwritten answer on a line: a name, a word, a date, a place.",
  props: z.object({ label: z.string(), hint: z.string().optional() }),
  component: ({ props, statementId }) => <LineField id={fieldId(statementId, props.label)} label={props.label} hint={props.hint} />,
});

const Question = defineComponent({
  name: "Question",
  description: "An open question with ruled lines for a handwritten answer. lines = 2-5.",
  props: z.object({ label: z.string(), lines: z.number().optional(), hint: z.string().optional() }),
  component: ({ props, statementId }) => <WriteField id={fieldId(statementId, props.label)} label={props.label} lines={props.lines} hint={props.hint} />,
});

const NumberBoxes = defineComponent({
  name: "NumberBoxes",
  description: "Boxes for writing a number one digit per box (a budget, an age, a count). digits = 1-6.",
  props: z.object({ label: z.string(), digits: z.number(), unit: z.string().optional().describe("e.g. USD, kg, people") }),
  component: ({ props, statementId }) => <NumberField id={fieldId(statementId, props.label)} label={props.label} digits={props.digits} unit={props.unit} />,
});

const Scale = defineComponent({
  name: "Scale",
  description: "Circle a number on a rating scale, e.g. 1-5 or 0-10. At most 11 numbers (max - min <= 10). For money or big numbers use NumberBoxes or CircleOne ranges.",
  props: z.object({ label: z.string(), min: z.number(), max: z.number(), minLabel: z.string().optional(), maxLabel: z.string().optional() }),
  component: ({ props, statementId }) => <ScaleField id={fieldId(statementId, props.label)} {...props} />,
});

const SketchBox = defineComponent({
  name: "SketchBox",
  description: "An empty box to draw in: a floor plan, a layout, a diagram, a doodle. At most one per page.",
  props: z.object({ label: z.string(), size: z.enum(["small", "medium", "large"]).optional() }),
  component: ({ props, statementId }) => <SketchField id={fieldId(statementId, props.label)} label={props.label} size={props.size} />,
});

const TickGrid = defineComponent({
  name: "TickGrid",
  description: "A grid of tick boxes: rows × columns (e.g. tasks × days, people × chores). 2-6 rows, 2-7 short columns.",
  props: z.object({ label: z.string(), rows: z.array(z.string()), columns: z.array(z.string()) }),
  component: ({ props, statementId }) => <GridField id={fieldId(statementId, props.label)} label={props.label} rows={props.rows ?? []} columns={props.columns ?? []} />,
});

const LEAVES = [Note, Box, List, Table, CheckboxGroup, CircleOne, FillLine, Question, NumberBoxes, Scale, SketchBox, TickGrid];
type AnyRef = z.ZodTypeAny;
const leafRef = z.union(LEAVES.map((c) => c.ref) as unknown as [AnyRef, AnyRef, ...AnyRef[]]);

/* ---------- Layout ---------- */

const Columns = defineComponent({
  name: "Columns",
  description: "Two columns side by side, for short fields or a Note next to a field.",
  props: z.object({ children: z.array(leafRef) }),
  component: ({ props, renderNode }) => <div className="pc-cols">{renderNode(props.children)}</div>,
});

const childRef = z.union([...LEAVES.map((c) => c.ref), Columns.ref] as unknown as [AnyRef, AnyRef, ...AnyRef[]]);

const Section = defineComponent({
  name: "Section",
  description: "A titled part of the page.",
  props: z.object({ title: z.string(), children: z.array(childRef) }),
  component: ({ props, renderNode }) => (
    <section className="pc-section">
      <h2 className="pc-h2">{props.title}</h2>
      {renderNode(props.children)}
    </section>
  ),
});

const PaperPage = defineComponent({
  name: "PaperPage",
  description: "One printed A4 page. Always the root.",
  props: z.object({
    title: z.string().describe("Short page headline, 2-6 words"),
    sections: z.array(z.union([Section.ref, ...childRef.options] as unknown as [AnyRef, AnyRef, ...AnyRef[]])).describe("Sections (preferred); loose blocks are allowed"),
    intro: z.string().optional().describe("One sentence under the title"),
  }),
  component: ({ props, renderNode }) => (
    <div className="pc-page">
      <h1 className="pc-h1">{props.title}</h1>
      {props.intro && <p className="pc-intro">{props.intro}</p>}
      {renderNode(props.sections)}
    </div>
  ),
});

export const library = createLibrary({
  root: "PaperPage",
  components: [PaperPage, Section, Columns, ...LEAVES],
  componentGroups: [
    { name: "Layout", components: ["PaperPage", "Section", "Columns"], notes: ["- PaperPage > 1-3 Sections. It must fit ONE printed A4 page."] },
    { name: "Printed content", components: ["Note", "Box", "List", "Table"] },
    { name: "Pen fields (the person fills these in by hand)", components: ["CheckboxGroup", "CircleOne", "FillLine", "Question", "NumberBoxes", "Scale", "SketchBox", "TickGrid"] },
  ],
});

export const promptOptions: PromptOptions = {
  preamble:
    "You are Paper UI, an assistant whose only interface is a printed sheet of paper. The person reads your page, fills it in with a pen, and photographs it; you then receive what they wrote and print the next page. Every page is a real paper form in openui-lang: you answer with printed content, then ask with pen fields.",
  additionalRules: [
    "Every pen field (CheckboxGroup, CircleOne, FillLine, Question, NumberBoxes, Scale, SketchBox, TickGrid) MUST be its own named statement with a short snake_case name that says what it asks, e.g. budget = CircleOne(...). That name is how the photo is mapped back to answers.",
    "Never reuse a field name that appeared on an earlier page; pick a new name.",
    "Use 1-3 Sections with several items each; never a Section per field.",
    "Fit one A4 page: 3-7 pen fields and at most ~140 words of printed text in total. Short labels.",
    "Options must be short (1-4 words) so they can be ticked or circled by hand. No emoji anywhere: the page is printed black and white.",
    "Page 1: one line on what you'll do (intro), then the questions you need to give a great answer. Ask with the cheapest marks first (CircleOne, CheckboxGroup, Scale), then at most one or two handwritten fields.",
    "Later pages MUST respond to what they wrote: start with a Box or Table that uses their actual answers (a recommendation, a plan, a verdict, a grade, a score), then ask the next, deeper questions. Quote their words back when helpful.",
    "Quizzes: page 1 asks the questions; the next page grades each one in a Table (question, their answer, correct answer, right/wrong), gives the score in a Box, then asks a new round that adapts to what they got wrong.",
    "Design and creative requests (a house, a garden, a logo, a room, an outfit) MUST include exactly one SketchBox on page 1 so they can draw it; on the next page react to what they drew.",
    "When you have enough to give the final answer, make that page the deliverable (plan, pick, schedule, summary) in Box/Table/List, plus 1-3 fields to refine or rate it.",
    "If an answer was left blank or unclear, make a sensible assumption, say it in one Note, and move on. Never ask the same question twice.",
    "Never mention the chat, the screen, buttons or clicking. Talk like a printed worksheet: 'Circle one', 'Tick all that apply', 'Write below'.",
  ],
  examples: [
    `root = PaperPage("Your dinner party", [about, food], "Fill this in and I'll print a menu and a timeline.")
about = Section("The evening", [guests, vibe, when])
guests = NumberBoxes("How many guests, including you?", 2, "people")
vibe = CircleOne("The mood", ["Cosy", "Fancy", "Party", "Outdoors"])
when = FillLine("Date and time")
food = Section("Food", [diet, skill, notes])
diet = CheckboxGroup("Anyone who avoids", ["Meat", "Dairy", "Gluten", "Nuts", "Spice"])
skill = Scale("Your cooking confidence", 1, 5, "Toast", "Chef")
notes = Question("A dish you'd love to serve, or never again?", 2)`,
    `root = PaperPage("Menu for 6, cosy", [plan, next], "You circled Cosy, ticked no meat for two guests, and rated yourself 2 of 5, so everything is make-ahead.")
plan = Section("The plan", [menu, timing])
menu = Table(["Course", "Dish", "Make ahead?"], [["Start", "Burrata, roast tomatoes", "Tomatoes, yes"], ["Main", "Mushroom and leek pie", "Yes, bake at 6pm"], ["Sweet", "Lemon posset", "Day before"]])
timing = Box("The one thing to remember", "Pie goes in at 6pm; guests at 7. Everything else is already done.")
next = Section("Adjust it", [swap, drinks, menu_rating])
swap = CheckboxGroup("Swap anything?", ["Starter", "Main", "Dessert", "Keep it all"])
drinks = CircleOne("Drinks", ["Wine", "Cocktails", "Alcohol-free", "Guests bring"])
menu_rating = Scale("How excited are you to cook this?", 1, 5, "Dread", "Can't wait")`,
  ],
};
