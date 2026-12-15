import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { Config } from "../config";
import { deckSchema, ICONS, ILLUSTRATIONS, slideSchemas, slideTypes, type Deck, type Slide, type SlideType } from "../deck/schema";
import type { Issue } from "../qa";
import { structured, type Chat } from "./llm";
import { checkPlan, countQuestions, countText, planSchema, reviewSchema, slideCount, type Plan, type Question, type Review } from "./plan";

// The LLM steps of the pipeline. Each is a plain function of its inputs and a Chat, so it can be tested with a fake model.
// System prompts live in prompts/*.md; the few-shot examples in prompts/examples are appended here.
const read = (file: string) => { const full = path.join(process.cwd(), "prompts", file); return existsSync(full) ? readFileSync(full, "utf8").trim() : ""; };
const json = <T>(file: string): T | undefined => { const raw = read(file); return raw ? JSON.parse(raw) as T : undefined; };
const prompt = (name: string) => read(`${name}.md`).replace("{{slide-types}}", read("slide-types.md")).replace("{{icons}}", ICONS.join(", ")).replace("{{illustrations}}", ILLUSTRATIONS.join(", "));
const sets = ["a", "b"];
const planOnly = (p: Plan) => ({keyMessages: p.keyMessages, slides: p.slides});
const renumber = <T extends Plan>(p: T): T => ({...p, slides: p.slides.map((r, i) => ({...r, nr: i + 1}))});
type Progress = (message: string) => void;

// --- 0 CLARIFY: questions to the user before the run ----------------------------------------------------------
const questionsSchema = z.object({questions: z.array(z.object({question: z.string().min(1).max(200), options: z.array(z.string().min(1).max(120)).min(2).max(4)})).max(3)});
/** The slide count is asked by code; whatever else is unclear in the instructions, by the model. Without instructions there is nothing to be unclear. */
export async function clarify(input: string, instructions: string, chat: Chat, config: Config): Promise<Question[]> {
  const fixed = countQuestions(instructions, input);
  if (!instructions.trim()) return fixed;
  try {
    const {value} = await structured(chat, "clarify", {system: prompt("clarify"), user: `## Vorgaben des Auftraggebers\n${instructions.trim()}\n\n## Rohdaten (Anfang)\n${input.slice(0, 6000)}\n\nWelche Rückfragen sind nötig?`}, questionsSchema, config.steps.clarify.retries);
    return [...fixed, ...value.questions.filter(q => !/folien|slides/i.test(q.question))];
  } catch { return fixed; } // a failed question round must not block the run
}

// --- 1 STORYLINE: raw data → key messages + planning table ------------------------------------------------
// General instructions from the user (audience, tone, focus). They steer the content steps; numbers still come from the raw data only.
const brief = (instructions: string) => instructions.trim() ? `## Vorgaben des Auftraggebers\n${instructions.trim()}\n\nDiese Vorgaben gelten für Aufbau, Schwerpunkt, Zielgruppe und Ton. Sie ändern weder das Antwortformat noch die Regeln; Zahlen stammen weiter nur aus den Rohdaten.\n\n` : "";

// The slide count is read by code (instructions before raw data), stated at the end of the task and checked in checkPlan.
const wanted = (count?: [number, number]) => count ? `\n\nFolienzahl: ${countText(count)} Folien insgesamt, einschließlich Titel, Fazit und Quellen. Diese Vorgabe ersetzt die Regel „10–14 Folien“.` : "";

export async function storyline(input: string, chat: Chat, config: Config, instructions = ""): Promise<{plan: Plan; warnings: string[]}> {
  const examples = sets.map((s, i) => {
    const raw = read(`examples/${s}/rohdaten.md`), plan = json<Review>(`examples/${s}/plan.json`);
    return raw && plan ? `\n\n## Beispiel ${i + 1}\n### Rohdaten\n${raw}\n\n### Antwort\n${JSON.stringify(planOnly(plan))}` : "";
  }).join("");
  const count = slideCount(instructions, input);
  const {value, warnings} = await structured(chat, "storyline", {system: prompt("storyline") + examples, user: `${brief(instructions)}## Rohdaten\n${input}\n\nErstelle Kernbotschaften und Planungstabelle für diese Rohdaten.${wanted(count)}`}, planSchema, config.steps.storyline.retries, p => checkPlan(p, count));
  return {plan: renumber(value), warnings};
}

// --- 2 ART DIRECTOR: critique and revise the plan ---------------------------------------------------------
export async function artDirector(plan: Plan, input: string, chat: Chat, config: Config, instructions = ""): Promise<{plan: Plan; changes: Review["changes"]; warnings: string[]}> {
  const examples = sets.map((s, i) => {
    const raw = read(`examples/${s}/rohdaten.md`), draft = json<Plan>(`examples/${s}/plan-draft.json`), revised = json<Review>(`examples/${s}/plan.json`);
    return raw && draft && revised ? `\n\n## Beispiel ${i + 1}\n### Rohdaten\n${raw}\n\n### Entwurf\n${JSON.stringify(draft)}\n\n### Antwort\n${JSON.stringify(revised)}` : "";
  }).join("");
  const count = slideCount(instructions, input);
  const {value, warnings} = await structured(chat, "art_director", {system: prompt("art-director") + examples, user: `${brief(instructions)}## Rohdaten\n${input}\n\n## Entwurf\n${JSON.stringify(plan)}\n\nPrüfe den Entwurf und gib die überarbeitete Planung zurück.${wanted(count)}`}, reviewSchema, config.steps.art_director.retries, p => checkPlan(p, count));
  return {plan: renumber(planOnly(value)), changes: value.changes, warnings};
}

// --- 3 SPEC: one structured call per slide, with the schema of exactly that slide type ---------------------
// Every number in the material, read as German (1.250,5) and English (1,250.5) notation.
export function knownNumbers(text: string) {
  const known = new Set<number>();
  for (const token of text.match(/\d[\d.,]*/g) ?? []) {
    const t = token.replace(/[.,]+$/, "");
    for (const v of [t.replace(/\./g, "").replace(",", "."), t.replace(/,/g, "")]) if (Number.isFinite(Number(v))) known.add(Number(v));
  }
  return known;
}
const walk = (v: unknown, visit: (key: string, value: unknown) => void, key = "") => {
  visit(key, v);
  if (Array.isArray(v)) v.forEach(x => walk(x, visit, key));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, visit, k);
};
const dataNumbers = (slide: unknown) => { const out: number[] = []; walk(slide, (k, v) => { if (typeof v === "number" && k !== "highlightRow") out.push(v); }); return out; };
const categoriesOf = (slide: unknown) => { const out: string[] = []; walk(slide, (k, v) => { if (k === "category" && typeof v === "string") out.push(v); }); return out; };

// Decimal points in texts ("-6.5") become commas here: the models kept writing them despite three corrections.
// Thousands separators (1.250) have three digits after the point and stay.
const german = <T,>(slide: T): T => JSON.parse(JSON.stringify(slide), (k, v) => typeof v === "string" && !["id", "type", "variant", "icon", "illustration"].includes(k) ? v.replace(/(\d)\.(\d{1,2})(?![\d.])/g, "$1,$2").replace(/(\d)%/g, "$1 %") : v);

/** Content checks beyond the schema. Messages go back to the model. */
export function checkSlide(slide: Slide, known: Set<number>): string[] {
  const errors: string[] = [];
  const unknown = [...new Set(dataNumbers(slide).filter(n => !known.has(n)))];
  if (unknown.length) errors.push(`Zahl ${unknown.join(", ")} steht nicht in den Rohdaten. Nur Werte verwenden, die wörtlich in den Rohdaten stehen.`);
  // Numbers inside visible texts (table cells, cards, labels) must come from the material too. Small integers are
  // allowed without a match: they are often number words in the source ("das Achtfache", "ein Zehntel").
  // A rounded figure in a headline ("72 %" for 72,2 %) is fine.
  const rounded = new Set([...known].flatMap(k => [Math.round(k), Math.floor(k)]));
  const invented = new Set<string>();
  walk(slide, (k, v) => {
    // Notes are checked too: a growth rate worked out for the speaker ("fast 185 Prozent") is as invented as one on the slide.
    if (typeof v !== "string" || ["id", "type", "variant", "icon", "illustration"].includes(k)) return;
    for (const token of v.match(/\d[\d.,]*/g) ?? []) {
      const n = Number(token.replace(/[.,]+$/, "").replace(/\./g, "").replace(",", "."));
      if (Number.isFinite(n) && !known.has(n) && !(Number.isInteger(n) && n <= 12) && !rounded.has(n)) invented.add(token.replace(/[.,]+$/, ""));
    }
  });
  if (invented.size) errors.push(`Zahl ${[...invented].join(", ")} im Text oder in den Notizen steht nicht in den Rohdaten. Nichts ausrechnen oder ableiten; nur Werte verwenden, die wörtlich in den Rohdaten stehen.`);
  if (slide.type === "donut" && slide.unit === "%" && slide.data.reduce((n, d) => n + d.value, 0) > 100.5) errors.push("Die Anteile ergeben mehr als 100 %. Ein Donut zeigt Teile eines Ganzen: nur die Antworten auf dieselbe Frage verwenden.");
  if (slide.type === "hero" && slide.text.trim() && slide.title.toLowerCase().includes(slide.text.trim().toLowerCase())) errors.push("`text` wiederholt den Titel. Dort steht ein Satz, der die große Zahl einordnet und im Titel noch nicht vorkommt.");
  if (slide.type === "conclusion" && slide.cards.some(c => !c.action.trim())) errors.push('Jede Fazit-Karte braucht `action`: was aus der Aussage folgt, als kurze Handlung ohne Zahl (z. B. "Standorte nach Auslastung wählen").');
  if (slide.type === "compare" && Math.min(slide.left.points.length, slide.right.points.length) < 2) errors.push("Jede Seite des Vergleichs braucht 2–3 Punkte, sonst steht eine fast leere Karte neben einer vollen. Punkte aus den Rohdaten ergänzen.");
  return [...errors, ...checkTexts(slide)];
}

// ponytail: naive word list for the English that the local models leak into German slides; extend when new ones show up.
const english = /\b(worldwide|months?|years?|lead|stats|and|with|of)\b/i;
/** Text checks that need no raw data, so FIX can run them too. */
export function checkTexts(slide: Slide): string[] {
  const errors: string[] = [];
  walk(slide, (k, v) => {
    if (typeof v !== "string" || ["id", "type", "variant", "icon", "illustration", "source"].includes(k)) return;
    if (k === "value" && !/\d/.test(v)) errors.push(`"${v}" im Feld value ist keine Zahl. Dort steht die große Zahl der Karte, z. B. "14,7" oder "8×".`);
    if (k !== "notes" && slide.type !== "sources" && english.test(v)) errors.push(`Englisches Wort "${english.exec(v)![0]}" in "${v.slice(0, 60)}": alle Texte auf Deutsch.`);
  });
  if (slide.type !== "title" && slide.title.split(/\s+/).length < 4) errors.push(`Der Titel "${slide.title}" ist ein Thema, keine Aussage. Als ganzen Satz formulieren.`);
  return errors;
}

function specSystem(type: SlideType) {
  const found = sets.flatMap(s => {
    const deck = json<Deck>(`examples/${s}/deck.json`), plan = json<Review>(`examples/${s}/plan.json`);
    return deck && plan ? [{deck, plan}] : [];
  });
  const example = (slide: Slide | undefined, plan: Review, note = "") => slide ? [`### Planzeile${note}\n${JSON.stringify(plan.slides.find(r => r.type === slide.type) ?? {})}\n\n### Antwort\n${JSON.stringify(slide)}`] : [];
  // Types that occur in neither example deck have a stand-alone example in examples/slides.json.
  const extra = (json<{row: unknown; slide: Slide}[]>("examples/slides.json") ?? []).filter(e => e.slide.type === type).map(e => `### Planzeile\n${JSON.stringify(e.row)}\n\n### Antwort\n${JSON.stringify(e.slide)}`);
  const same = [...found.flatMap(f => example(f.deck.slides.find(s => s.type === type), f.plan)), ...extra];
  // Fewer than two examples of this type: add one of another type for tone and length.
  const other = same.length < 2 && found[0] ? example(found[0].deck.slides.find(s => s.type !== type && s.type !== "title" && s.type !== "sources"), found[0].plan, " (anderer Folientyp, nur als Vorbild für Ton und Länge)") : [];
  return `${prompt("spec")}\n\n## Folientyp dieser Folie: ${type}` + [...same, ...other].map((e, i) => `\n\n## Beispiel ${i + 1}\n${e}`).join("");
}

export async function spec(plan: Plan, input: string, chat: Chat, config: Config, progress: Progress = () => {}, instructions = ""): Promise<{deck: Deck; issues: Issue[]}> {
  const known = knownNumbers(input), slides: Slide[] = [], issues: Issue[] = [], categories = new Set<string>();
  const overview = plan.slides.map(r => `${r.nr}. [${r.type}] ${r.statement}`).join("\n");
  let numbered = 0;
  for (const row of plan.slides) {
    progress(`Folie ${row.nr} von ${plan.slides.length} (${row.type})`);
    const user = `${brief(instructions)}## Kernbotschaften\n${plan.keyMessages.map(m => `- ${m}`).join("\n")}\n\n## Alle Folien\n${overview}\n\n## Bereits vergebene Kategorienamen\n${[...categories].join(", ") || "(noch keine)"}\n\n## Rohdaten\n${input}\n\n## Planzeile dieser Folie\n${JSON.stringify(row)}\n\nSchreibe die JSON-Spezifikation für Folie ${row.nr} vom Typ "${row.type}".`;
    const {value, warnings} = await structured(chat, "spec", {system: specSystem(row.type), user}, slideSchemas[row.type] as z.ZodType<Slide>, config.steps.spec.retries, s => checkSlide(s, known));
    // Ids and eyebrow numbers are set here, not by the model.
    const id = `s${String(row.nr).padStart(2, "0")}`, word = value.eyebrow.replace(/^[\d\s·.\-–:]+/, "");
    const eyebrow = row.type === "title" || row.type === "sources" ? word : `${String(++numbered).padStart(2, "0")} · ${word}`.slice(0, 40);
    slides.push(german({...value, id, eyebrow}));
    categoriesOf(value).forEach(c => categories.add(c));
    issues.push(...warnings.map(message => ({slideId: id, rule: /^(Zahl|Dezimal)/.test(message) ? "numbers" as const : "plan" as const, element: "slide", message, by: "spec" as const})));
  }
  return {deck: deckSchema.parse({slides}), issues};
}

// --- 3b REVIEW: the finished deck is read once against the raw data, then the slides with findings are rewritten ----
// The reviewer only names problems. The rewrite is the same call as a chat wish (revise), so numbers can still only
// come from the raw data or the old slide: a figure the reviewer worked out never reaches a slide.
const reviewKinds = ["zahl", "akzent", "aussage", "sprache", "luecke"] as const;
const findingsSchema = z.object({findings: z.array(z.object({
  slideId: z.string(), kind: z.enum(reviewKinds), element: z.string().max(80), problem: z.string().min(1).max(400), suggestion: z.string().max(400),
})).max(12)});
export type ReviewResult = {deck: Deck; findings: Issue[]; changed: string[]; failed?: string};
export async function review(deck: Deck, input: string, chat: Chat, config: Config, progress: Progress = () => {}, instructions = ""): Promise<ReviewResult> {
  let findings: Issue[];
  try {
    const {value} = await structured(chat, "review", {system: prompt("review"), user: `${brief(instructions)}## Rohdaten\n${input}\n\n## Präsentation\n${JSON.stringify(deck.slides)}\n\nPrüfe die Präsentation gegen die Rohdaten.`}, findingsSchema, config.steps.review.retries);
    const ids = new Set(deck.slides.map(s => s.id));
    findings = value.findings.map(f => ({slideId: f.kind === "luecke" || !ids.has(f.slideId) ? "deck" : f.slideId, rule: "review" as const, element: f.element || "slide", message: `${f.kind}: ${f.problem}${f.suggestion ? ` Vorschlag: ${f.suggestion}` : ""}`, by: "review" as const}));
  } catch (error) { return {deck, findings: [], changed: [], failed: error instanceof Error ? error.message : String(error)}; } // a failed review must not cost the run
  const changed: string[] = [], slides: Slide[] = [];
  for (const slide of deck.slides) {
    const found = findings.filter(f => f.slideId === slide.id);
    if (!found.length) { slides.push(slide); continue; }
    progress(`Überarbeitung ${slide.id} (${found.length} Befunde)`);
    // An unclean rewrite is worse than the known problem: the old slide stays and the findings go into the report.
    const next = await revise(slide, "Behebe genau die Befunde der inhaltlichen Prüfung. Alles andere bleibt unverändert.", input, found, chat, config).then(r => r.warnings.length ? slide : r.slide, () => slide);
    if (JSON.stringify(next) !== JSON.stringify(slide)) changed.push(slide.id);
    slides.push(next);
  }
  return {deck: {slides}, findings, changed};
}

// --- 5 QA, visual part: one screenshot per call ------------------------------------------------------------
const visionSchema = z.object({
  slideId: z.string(),
  issues: z.array(z.object({type: z.enum(["overflow", "overlap", "empty", "crowded", "contrast", "unreadable", "misleading_chart"]), element: z.string().max(200), hint: z.string().max(400)})).max(6),
});
export async function visionQa(shots: {slide: Slide; png: Buffer}[], chat: Chat, config: Config, progress: Progress = () => {}): Promise<{issues: Issue[]; failed: string[]}> {
  const issues: Issue[] = [], failed: string[] = [];
  for (const [i, {slide, png}] of shots.entries()) {
    progress(`Sichtprüfung ${i + 1} von ${shots.length} (${slide.id})`);
    try {
      const {value} = await structured(chat, "vision_qa", {system: prompt("vision-qa"), user: `slideId: ${slide.id}\nFolientyp: ${slide.type}\nPrüfe den Screenshot dieser Folie.`, images: [png.toString("base64")]}, visionSchema, config.steps.vision_qa.retries);
      issues.push(...value.issues.map(v => ({slideId: slide.id, rule: v.type, element: v.element, message: v.hint, by: "vision" as const})));
    } catch (error) { failed.push(`${slide.id}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  return {issues, failed};
}

// --- 6 FIX: corrected spec for the affected slides only ------------------------------------------------------
// Not fixable by editing one slide's text: image warnings, type order, findings from the spec step itself, and
// charts the vision model calls misleading (the chart is drawn by code from the numbers, and FIX must not change numbers).
// "empty" from the vision model was free space every time in real runs, and FIX made slides worse trying to fill it.
export const fixable = (i: Issue) => !["image", "repeat", "numbers", "plan", "misleading_chart", "empty", "review"].includes(i.rule);


// A slide that still fails after a content fix does not fit its type: the model picks another type (small call),
// then the slide is written again with that type's schema and prompt. The old slide is the only material:
// title, source and notes stay, and every number must already be on the old slide.
const fixedTypes: SlideType[] = ["title", "conclusion", "sources"];
async function retypeSlide(slide: Slide, found: Issue[], neighbours: SlideType[], chat: Chat, config: Config): Promise<Slide | undefined> {
  const options = slideTypes.filter(t => !fixedTypes.includes(t) && t !== slide.type && !neighbours.includes(t));
  if (fixedTypes.includes(slide.type) || !options.length) return;
  const material = JSON.stringify(slide), known = knownNumbers(material), {retries} = config.steps.fix;
  const findings = JSON.stringify(found.map(({rule, element, message}) => ({rule, element, message})));
  const {value: choice} = await structured(chat, "fix", {system: prompt("fix-type"), user: `## Spezifikation\n${material}\n\n## Befunde\n${findings}\n\n## Erlaubte Typen\n${options.join(", ")}\n\nWähle den neuen Folientyp.`},
    z.object({type: z.enum(options as [SlideType, ...SlideType[]]), reason: z.string()}), retries);
  const user = `## Bisherige Folie (Typ ${slide.type}): sie ist das gesamte Material\n${material}\n\n## Befunde der Qualitätsprüfung am bisherigen Typ\n${findings}\n\n## Warum der neue Typ\n${choice.reason}\n\nTitel, Quelle und Notizen bleiben. Verwende nur Zahlen der bisherigen Folie. Nicht jede Zahl muss wieder auf die Folie: Lass weg, was nicht dieselbe Messgröße hat wie der Rest des neuen Typs (keine Stückzahlen oder Beträge neben Monaten); es steht weiter in den Notizen.\nSchreibe die JSON-Spezifikation dieser Folie neu vom Typ "${choice.type}".`;
  const {value, warnings} = await structured(chat, "fix", {system: specSystem(choice.type), user}, slideSchemas[choice.type] as z.ZodType<Slide>, retries, v => checkSlide(v, known));
  if (warnings.length) return; // an unclean rewrite is worse than the known problem
  return german({...value, id: slide.id, type: choice.type, eyebrow: slide.eyebrow, title: slide.title, source: slide.source, notes: slide.notes} as Slide);
}

/** `retype`: ids of slides that may change their type because a content fix did not help. */
export async function fix(deck: Deck, issues: Issue[], chat: Chat, config: Config, progress: Progress = () => {}, retype = new Set<string>()): Promise<{deck: Deck; changed: string[]}> {
  const examples = (json<{slide: Slide; issues: Issue[]; fixed: Slide}[]>("examples/fix.json") ?? []).map((e, i) => `\n\n## Beispiel ${i + 1}\n### Spezifikation\n${JSON.stringify(e.slide)}\n\n### Befunde\n${JSON.stringify(e.issues)}\n\n### Antwort\n${JSON.stringify(e.fixed)}`).join("");
  const changed: string[] = [], slides: Slide[] = [];
  for (const [index, slide] of deck.slides.entries()) {
    const found = issues.filter(i => i.slideId === slide.id && fixable(i));
    if (!found.length) { slides.push(slide); continue; }
    if (retype.has(slide.id)) {
      progress(`Typwechsel ${slide.id} (${slide.type}, ${found.map(i => i.rule).join(", ")})`);
      const next = await retypeSlide(slide, found, [slides.at(-1)?.type, deck.slides[index + 1]?.type].filter(t => t !== undefined), chat, config).catch(() => undefined);
      if (next) { progress(`${slide.id}: ${slide.type} → ${next.type}`); changed.push(slide.id); }
      slides.push(next ?? slide);
      continue;
    }
    progress(`Korrektur ${slide.id} (${found.map(i => i.rule).join(", ")})`);
    const before = dataNumbers(slide).sort().join(), old = checkTexts(slide), keepTitle = !found.some(i => /title|titel|slide|body/i.test(i.element));
    try {
      const {value, warnings} = await structured(chat, "fix", {system: prompt("fix") + examples, user: `## Spezifikation\n${JSON.stringify(slide)}\n\n## Befunde\n${JSON.stringify(found.map(({rule, element, message}) => ({rule, element, message})))}\n\nGib die korrigierte Spezifikation zurück.`},
        slideSchemas[slide.type] as z.ZodType<Slide>, config.steps.fix.retries, v => [...(dataNumbers(v).sort().join() === before ? [] : ["Zahlenwerte dürfen sich nicht ändern. Nur Texte anpassen."]), ...checkTexts(v).filter(e => !old.includes(e))]);
      // A fix that still changes numbers after all attempts is discarded: a wrong figure is worse than a long text.
      // The title is the statement: only a finding about it may change it, and never into one that lost its figure ("Unternehmen setzen KI ein").
      const keep = keepTitle || (/\d/.test(slide.title) && !/\d/.test(value.title));
      const next = warnings.length ? slide : german({...value, id: slide.id, type: slide.type, ...(keep ? {title: slide.title} : {})} as Slide);
      if (JSON.stringify(next) !== JSON.stringify(slide)) changed.push(slide.id);
      slides.push(next);
    } catch { slides.push(slide); }
  }
  return {deck: {slides}, changed};
}

// --- CHAT: one slide, rewritten to the user's wish ----------------------------------------------------------
/**
 * "Typ bars" in the message switches the slide type; otherwise the type stays. Numbers may come from the raw data,
 * the old slide or the message itself (the user may correct a figure). Warnings are checks the answer still fails.
 */
export async function revise(slide: Slide, message: string, input: string, found: {rule: string; element: string; message: string}[], chat: Chat, config: Config): Promise<{slide: Slide; warnings: string[]}> {
  const named = /\btyp\s+["„“`]?([a-z]+)/i.exec(message)?.[1].toLowerCase() as SlideType | undefined;
  const type = named && slideTypes.includes(named) && !fixedTypes.includes(named) && !fixedTypes.includes(slide.type) ? named : slide.type;
  const known = knownNumbers(`${input}\n${JSON.stringify(slide)}\n${message}`);
  const user = `## Rohdaten\n${input || "(für diesen Lauf nicht gespeichert)"}\n\n## Spezifikation\n${JSON.stringify(slide)}\n\n## Befunde der Qualitätsprüfung\n${JSON.stringify(found)}\n\n## Wunsch des Nutzers\n${message}\n\nGib die vollständige Spezifikation vom Typ "${type}" zurück.`;
  const {value, warnings} = await structured(chat, "fix", {system: `${prompt("chat")}\n\n${specSystem(type)}`, user}, slideSchemas[type] as z.ZodType<Slide>, config.steps.fix.retries, v => checkSlide(v, known));
  // ponytail: the eyebrow keeps its number and wording; change it in the JSON editor if needed.
  return {slide: german({...value, id: slide.id, type, eyebrow: slide.eyebrow} as Slide), warnings};
}
