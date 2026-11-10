// Renders a spec JSON without any model: HTML, screenshots and DOM lint per theme.
// npm run render -- [spec.json] [--theme dark-tech|editorial|corporate|all] [--out output/<lauf>]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { deckSchema } from "../lib/deck/schema";
import { renderDocument } from "../lib/deck/render";
import { themeNames, type ThemeName } from "../lib/deck/theme";
import { lint, screenshots, withPage } from "../lib/qa";

const args = process.argv.slice(2);
const flag = (name: string, fallback: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args.splice(i, 2)[1] : fallback; };
const theme = flag("theme", "all");
const out = flag("out", path.join("output", new Date().toLocaleString("sv-SE").replace(" ", "_").replaceAll(":", "-")));
const deck = deckSchema.parse(JSON.parse(readFileSync(args[0] ?? "tests/fixtures/deck-example.json", "utf8")));
if (theme !== "all" && !themeNames.includes(theme as ThemeName)) throw new Error(`Unbekanntes Theme "${theme}". Verfügbar: ${themeNames.join(", ")}`);

async function main() {
let total = 0;
for (const name of theme === "all" ? themeNames : [theme as ThemeName]) {
  const dir = path.join(out, name), html = renderDocument(deck, name);
  mkdirSync(dir, {recursive: true});
  writeFileSync(path.join(dir, "deck.html"), html);
  const issues = await withPage(html, async page => { await screenshots(page, path.join(dir, "preview")); return lint(page, deck); });
  writeFileSync(path.join(dir, "qa-report.json"), JSON.stringify({theme: name, slides: deck.slides.length, issues}, null, 2));
  console.log(`${name}: ${deck.slides.length} Folien, ${issues.length} Lint-Befunde → ${dir}`);
  for (const i of issues) console.log(`  ${i.slideId} · ${i.rule} · ${i.element}: ${i.message}`);
  total += issues.length;
}
process.exitCode = total ? 1 : 0;
}
void main();
