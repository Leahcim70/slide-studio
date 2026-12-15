import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Config } from "../config";
import { renderPlayer } from "../deck/player";
import { renderDocument } from "../deck/render";
import type { Deck } from "../deck/schema";
import type { ThemeName } from "../deck/theme";
import { exportPdf, exportPptx } from "../export";
import { generateDeckImages, unloadModels } from "../images";
import { lint, slidePngs, withPage, type Issue } from "../qa";
import type { Chat } from "./llm";
import type { Plan, Review } from "./plan";
import { artDirector, fix, fixable, review, spec, storyline, visionQa, type ReviewResult } from "./steps";

// Pipeline: STORYLINE → ART DIRECTOR → SPEC → REVIEW (once) → per theme: RENDER → QA → FIX (max. qa.fix_rounds) → exports.
// Every step writes its result into the run directory, so a run can be resumed with `from`.
//   <run>/01-storyline.json  02-art-director.json  03-spec.json  03-review.json
//   <run>/<theme>/04-render.html  05-qa-roundN.json  06-fix-roundN.json  preview/NN.png
//   <run>/<theme>/deck.json  qa-report.json  deck.html  deck.pdf  deck.pptx  (images.json if images were generated)
export const stepIds = ["storyline", "art_director", "spec", "review", "render"] as const;
export type StepId = typeof stepIds[number];
export type RunEvent = {step: string; message: string};
export type RunOptions = {
  input: string; instructions?: string; runDir: string; themes: ThemeName[]; config: Config; chat: Chat;
  from?: StepId;                 // recompute from this step on; earlier steps are read from the run directory
  exports?: boolean;             // false skips HTML/PDF/PPTX
  onEvent?: (event: RunEvent) => void;
  freeMemory?: () => Promise<void>; // called before Chromium work: a loaded 23 GB model starves the browser on a 32 GB machine
};
export type ThemeResult = {theme: ThemeName; dir: string; deck: Deck; issues: Issue[]; rounds: number};

const save = (dir: string, file: string, value: unknown) => {
  mkdirSync(dir, {recursive: true});
  writeFileSync(path.join(dir, file), typeof value === "string" || Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2));
};

/** Steps 1–3 and the content review. The spec has no theme, so this runs once per presentation. */
export async function runContent(o: RunOptions): Promise<{plan: Plan; deck: Deck; issues: Issue[]}> {
  const from = stepIds.indexOf(o.from ?? "storyline"), say = (step: string, message: string) => o.onEvent?.({step, message});
  const step = async <T>(index: number, file: string, make: () => Promise<T>): Promise<T> => {
    const full = path.join(o.runDir, file);
    if (index < from) {
      if (!existsSync(full)) throw new Error(`${file} fehlt in ${o.runDir}. Mit --from ${stepIds[index]} oder früher starten.`);
      say(stepIds[index], `übernommen aus ${file}`);
      return JSON.parse(readFileSync(full, "utf8")) as T;
    }
    const value = await make();
    save(o.runDir, file, value);
    return value;
  };
  // The run keeps what it was made from; a resumed run without instructions takes the saved ones.
  const kept = path.join(o.runDir, "00-instructions.md");
  const instructions = o.instructions ?? (from > 0 && existsSync(kept) ? readFileSync(kept, "utf8") : "");
  if (from === 0) { save(o.runDir, "00-input.md", o.input); save(o.runDir, "00-instructions.md", instructions); }
  const s1 = await step(0, "01-storyline.json", () => { say("storyline", "Kernbotschaften und Planungstabelle …"); return storyline(o.input, o.chat, o.config, instructions); });
  const s2 = await step(1, "02-art-director.json", () => { say("art_director", "Planung wird geprüft und überarbeitet …"); return artDirector(s1.plan, o.input, o.chat, o.config, instructions); });
  say("art_director", `${s2.plan.slides.length} Folien geplant, ${(s2 as {changes?: Review["changes"]}).changes?.length ?? 0} Änderungen`);
  const s3 = await step(2, "03-spec.json", () => spec(s2.plan, o.input, o.chat, o.config, m => say("spec", m), instructions));
  const planIssues: Issue[] = s2.warnings.map(message => ({slideId: "deck", rule: "plan", element: "plan", message, by: "spec"}));
  // Content review: findings on slides that were rewritten are settled, the rest goes into the report.
  // Off, or resumed from "render" in a run made before this step existed: the spec deck is used as it is.
  const skip = !o.config.qa.review || (from > 3 && !existsSync(path.join(o.runDir, "03-review.json")));
  const s4: ReviewResult = skip ? {deck: s3.deck, findings: [], changed: []} : await step(3, "03-review.json", async () => {
    say("review", "Inhalt wird gegen die Rohdaten geprüft …");
    const r = await review(s3.deck, o.input, o.chat, o.config, m => say("review", m), instructions);
    say("review", r.failed ? `Prüfung fehlgeschlagen: ${r.failed}` : `${r.findings.length} Befunde, ${r.changed.length} Folien überarbeitet`);
    return r;
  });
  return {plan: s2.plan, deck: s4.deck, issues: [...planIssues, ...s3.issues, ...s4.findings.filter(f => !s4.changed.includes(f.slideId))]};
}

/** Steps 4–6 and the exports for one theme. */
export async function runTheme(deck: Deck, contentIssues: Issue[], theme: ThemeName, o: RunOptions): Promise<ThemeResult> {
  const dir = path.join(o.runDir, theme), {config} = o, say = (step: string, message: string) => o.onEvent?.({step, message: `[${theme}] ${message}`});
  // Images are generated once, after all model steps of the content phase; fix rounds reuse them.
  let images: Record<string, string> = {}, imageWarnings: Issue[] = [];
  if (config.images.enabled) {
    say("images", "Bilder werden erzeugt …");
    await unloadModels(config.llm.base_url);
    ({images, warnings: imageWarnings} = await generateDeckImages(deck, theme, config));
    if (Object.keys(images).length) save(dir, "images.json", images); // the preview app renders from the run directory
  }
  let current = deck, recheck = new Set(deck.slides.map(s => s.id)), issues: Issue[] = [], round = 0;
  const vision = new Map<string, Issue[]>(), tried = new Set<string>();
  for (;;) {
    round++;
    await o.freeMemory?.();
    const html = renderDocument(current, theme, images);
    save(dir, "04-render.html", html);
    const {found, pngs} = await withPage(html, async page => ({found: await lint(page, current, config.qa.max_words), pngs: await slidePngs(page)}));
    pngs.forEach((png, i) => save(path.join(dir, "preview"), `${String(i + 1).padStart(2, "0")}.png`, png));
    say("qa", `Runde ${round}: DOM-Lint ${found.length} Befunde`);
    // Vision calls are batched (one model), and after a fix only the changed slides are looked at again.
    if (config.qa.vision) {
      const shots = current.slides.map((slide, i) => ({slide, png: pngs[i]})).filter(s => recheck.has(s.slide.id));
      const seen = await visionQa(shots, o.chat, config, m => say("vision_qa", m));
      // Overflow is measured by the lint. A vision "overflow" on a slide the lint passed was a misreading, and FIX then cut a good title down.
      const measured = new Set(found.filter(i => i.rule === "overflow").map(i => i.slideId));
      shots.forEach(s => vision.set(s.slide.id, seen.issues.filter(i => i.slideId === s.slide.id && (i.rule !== "overflow" || measured.has(i.slideId)))));
      seen.failed.forEach(f => say("vision_qa", `Sichtprüfung fehlgeschlagen: ${f}`));
      say("qa", `Runde ${round}: Sichtprüfung ${[...vision.values()].flat().length} Befunde`);
    }
    issues = [...found.map(i => ({...i, by: "lint" as const})), ...[...vision.values()].flat()];
    save(dir, `05-qa-round${round}.json`, {round, issues});
    const todo = issues.filter(fixable);
    if (!todo.length || round > config.qa.fix_rounds) break;
    // Escalation: first fix the content; a slide that still has findings after that may change its type.
    const retype = new Set(todo.map(i => i.slideId).filter(id => tried.has(id)));
    const fixed = await fix(current, todo, o.chat, config, m => say("fix", m), retype);
    todo.forEach(i => tried.add(i.slideId));
    save(dir, `06-fix-round${round}.json`, fixed);
    if (!fixed.changed.length && todo.every(i => retype.has(i.slideId))) break;
    current = fixed.deck; recheck = new Set(fixed.changed);
  }
  const all = [...contentIssues, ...imageWarnings, ...issues];
  save(dir, "deck.json", current);
  save(dir, "qa-report.json", {theme, slides: current.slides.length, rounds: round, lintErrors: issues.filter(i => i.by === "lint").length, issues: all});
  if (o.exports !== false) {
    await o.freeMemory?.();
    say("export", "HTML, PDF und PPTX werden geschrieben …");
    save(dir, "deck.html", renderPlayer(current, theme, images));
    save(dir, "deck.pdf", await exportPdf(current, theme, images));
    save(dir, "deck.pptx", await exportPptx(current, theme, images));
  }
  return {theme, dir, deck: current, issues: all, rounds: round};
}

export async function runPipeline(o: RunOptions): Promise<ThemeResult[]> {
  const {deck, issues} = await runContent(o), results: ThemeResult[] = [];
  for (const theme of o.themes) results.push(await runTheme(deck, issues, theme, o));
  return results;
}
