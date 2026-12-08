// Raw data → presentation, without manual steps.
// npm run generate -- <rohdaten.md> [--theme dark-tech|editorial|corporate|all] [--out output/<lauf>]
//                     [--from storyline|art_director|spec|render] [--no-vision] [--no-export] [--images] [--instructions "<text>"]
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { loadConfig } from "../lib/config";
import { themeNames, type ThemeName } from "../lib/deck/theme";
import { llmChat } from "../lib/pipeline/llm";
import { unloadModels } from "../lib/images";
import { runPipeline, stepIds, type StepId } from "../lib/pipeline/run";

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const toggle = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 && args.splice(i, 1).length > 0; };

async function main() {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local"); // next dev reads it itself, tsx does not
  const config = loadConfig(), theme = flag("theme") ?? config.theme, from = (flag("from") ?? "storyline") as StepId;
  const runDir = flag("out") ?? path.join("output", new Date().toLocaleString("sv-SE").replace(" ", "_").replaceAll(":", "-"));
  if (toggle("no-vision")) config.qa.vision = false;
  if (toggle("images")) config.images.enabled = true;
  const instructions = flag("instructions"), exports = !toggle("no-export"), file = args[0];
  if (!file) throw new Error("Aufruf: npm run generate -- <rohdaten.md> [--theme …] [--out …] [--from …] [--no-vision] [--no-export] [--images] [--instructions \"…\"]");
  if (theme !== "all" && !themeNames.includes(theme as ThemeName)) throw new Error(`Unbekanntes Theme "${theme}". Verfügbar: ${themeNames.join(", ")}, all`);
  if (!stepIds.includes(from)) throw new Error(`Unbekannter Schritt "${from}". Verfügbar: ${stepIds.join(", ")}`);
  mkdirSync(runDir, {recursive: true});
  // Every model call is logged with its full answer, so a bad slide can be traced to the step that produced it.
  const log = (event: string, data: Record<string, unknown> = {}) => appendFileSync(path.join(runDir, "pipeline.log"), JSON.stringify({time: new Date().toLocaleString("sv-SE"), event, ...data}) + "\n");
  const t0 = Date.now();
  const results = await runPipeline({
    input: readFileSync(file, "utf8"), instructions, runDir, config, from, exports, chat: llmChat(config, log), freeMemory: () => unloadModels(config.llm.base_url),
    themes: theme === "all" ? themeNames : [theme as ThemeName],
    onEvent: e => { console.log(`${String(Math.round((Date.now() - t0) / 1000)).padStart(5)} s  ${e.step.padEnd(12)} ${e.message}`); log("event", e); },
  });
  for (const r of results) {
    const lintErrors = r.issues.filter(i => i.by === "lint").length;
    console.log(`\n${r.theme}: ${r.deck.slides.length} Folien, ${new Set(r.deck.slides.map(s => s.type)).size} Folientypen, ${r.rounds} QA-Runden, DOM-Lint ${lintErrors} Fehler, ${r.issues.length - lintErrors} weitere Hinweise → ${r.dir}`);
    for (const i of r.issues) console.log(`  ${i.slideId} · ${i.by ?? "-"} · ${i.rule} · ${i.element}: ${i.message}`);
  }
  process.exitCode = results.some(r => r.issues.some(i => i.by === "lint")) ? 1 : 0;
}
main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
