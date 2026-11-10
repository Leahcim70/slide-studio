// Renders a finished spec JSON without any model: same output layout as a pipeline run
// (deck.json, preview PNGs, qa-report.json with the DOM lint, HTML/PDF/PPTX), but no vision check and no fixes.
// npm run render -- [spec.json] [--theme dark-tech|editorial|corporate|all] [--out output/<lauf>] [--no-export]
import { readFileSync } from "node:fs";
import path from "node:path";
import { loadConfig } from "../lib/config";
import { deckSchema } from "../lib/deck/schema";
import { themeNames, type ThemeName } from "../lib/deck/theme";
import { runTheme } from "../lib/pipeline/run";

const args = process.argv.slice(2);
const flag = (name: string, fallback: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args.splice(i, 2)[1] : fallback; };

async function main() {
  const theme = flag("theme", "all"), exports = !(args.includes("--no-export") && args.splice(args.indexOf("--no-export"), 1));
  const runDir = flag("out", path.join("output", new Date().toLocaleString("sv-SE").replace(" ", "_").replaceAll(":", "-")));
  const deck = deckSchema.parse(JSON.parse(readFileSync(args[0] ?? "tests/fixtures/deck-example.json", "utf8")));
  if (theme !== "all" && !themeNames.includes(theme as ThemeName)) throw new Error(`Unbekanntes Theme "${theme}". Verfügbar: ${themeNames.join(", ")}, all`);
  const config = loadConfig();
  config.qa.vision = false; config.qa.fix_rounds = 0; config.images.enabled = false;
  let total = 0;
  for (const name of theme === "all" ? themeNames : [theme as ThemeName]) {
    const r = await runTheme(deck, [], name, {input: "", runDir, themes: [name], config, exports, chat: async () => { throw new Error("npm run render ruft kein Modell auf."); }});
    console.log(`${name}: ${deck.slides.length} Folien, ${r.issues.length} Lint-Befunde → ${r.dir}`);
    for (const i of r.issues) console.log(`  ${i.slideId} · ${i.rule} · ${i.element}: ${i.message}`);
    total += r.issues.length;
  }
  process.exitCode = total ? 1 : 0;
}
main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
