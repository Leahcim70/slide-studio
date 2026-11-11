import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { deckSchema, slideSchemas, slideTypes } from "../lib/deck/schema";
import { renderDocument, renderSlides } from "../lib/deck/render";
import { categoryColors, getTheme, slideColors, themeNames } from "../lib/deck/theme";
import { lint, withPage } from "../lib/qa";

const example = deckSchema.parse(JSON.parse(readFileSync("tests/fixtures/deck-example.json", "utf8")));

test("schemas: every slide type has an example, converts to JSON Schema and rejects bad input", () => {
  for (const type of slideTypes) {
    const sample = example.slides.find(s => s.type === type);
    assert.ok(sample, `Beispiel für Folientyp ${type} fehlt in deck-example.json`);
    assert.equal(typeof z.toJSONSchema(slideSchemas[type]), "object");
    assert.equal(slideSchemas[type].safeParse({...sample, title: "x".repeat(91)}).success, false);
    assert.equal(slideSchemas[type].safeParse({...sample, variant: "c"}).success, false);
  }
  assert.equal(slideSchemas.title.safeParse({...example.slides[0], illustration: "einhorn"}).success, false);
});

test("categories keep one colour across the deck, rest categories are neutral", () => {
  const color = categoryColors(example, "dark-tech"), t = getTheme("dark-tech");
  assert.deepEqual(["USA", "China", "EU", "Malaysia", "Rest der Welt", "Japan"].map(color), [t.cat[0], t.cat[1], t.cat[2], t.cat[3], t.neutral, t.neutral]);
});

test("survey data: a slide whose categories are all one-offs gets the palette for itself, and shares below 100 % get a rest segment", () => {
  const t = getTheme("editorial"), donut = example.slides.find(s => s.type === "donut")!;
  const scale = {...donut, id: "x1", unit: "%", data: [{label: "Überhaupt nicht", value: 59, category: "Überhaupt nicht"}, {label: "Eher wenig", value: 28, category: "Eher wenig"}, {label: "Vollständig", value: 0, category: "Vollständig"}]};
  const deck = {slides: [...example.slides, scale]}, colors = slideColors(deck, "editorial");
  assert.deepEqual(["Überhaupt nicht", "Eher wenig", "Rest"].map(colors(scale)), [t.cat[0], t.cat[1], t.neutral]);
  assert.equal(colors(donut)("USA"), categoryColors(deck, "editorial")("USA")); // a slide with deck colours keeps them
  const html = renderSlides(deck, "editorial").at(-1)!;
  assert.match(html, />Rest<\/span><span[^>]*>13\s%</);
  assert.equal(html.split(t.cat[0]).length - 1, 2); // ring segment and legend swatch
});

test("templates: every slide renders with data-qa fields and German number format", () => {
  const html = renderSlides(example, "editorial");
  assert.equal(html.length, example.slides.length);
  for (const fragment of html) assert.match(fragment, /class="slide [^"]*"[^>]*data-slide-id="s\d+".*data-qa="title".*data-qa="source"/s);
  assert.match(html.join(""), /72,2 %/);
});

test("DOM lint: the example deck is clean in all themes", async () => {
  for (const theme of themeNames) {
    const issues = await withPage(renderDocument(example, theme), page => lint(page, example));
    assert.deepEqual(issues, [], `${theme}: ${JSON.stringify(issues)}`);
  }
});

test("DOM lint: finds overflow, too many words, missing source and repeated type", async () => {
  const broken = structuredClone(example);
  Object.assign(broken.slides[1], {source: "", notes: "", highlight: {value: "78 %", text: "Wort ".repeat(24).trim()}});
  broken.slides[2].title = "Ein viel zu langer Titel ".repeat(6);
  broken.slides.push({...broken.slides[13], id: "s15"});
  const issues = await withPage(renderDocument(broken, "dark-tech"), page => lint(page, broken));
  const found = (slideId: string, rule: string) => issues.some(i => i.slideId === slideId && i.rule === rule);
  assert.ok(found("s02", "source") && found("s02", "notes") && found("s02", "words"), JSON.stringify(issues));
  assert.ok(found("s03", "overflow") && found("s15", "repeat"), JSON.stringify(issues));
});
