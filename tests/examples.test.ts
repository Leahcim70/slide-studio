import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { deckSchema, slideSchema, type Slide } from "../lib/deck/schema";
import { renderDocument } from "../lib/deck/render";
import { themeNames } from "../lib/deck/theme";
import { checkPlan, planSchema, reviewSchema } from "../lib/pipeline/plan";
import { lint, withPage, type Issue } from "../lib/qa";

// The few-shot material embedded by the system prompts must itself meet every rule the pipeline enforces.
const dir = "prompts/examples";
const json = (file: string) => JSON.parse(readFileSync(path.join(dir, file), "utf8"));
const lintDeck = (slides: Slide[], theme: (typeof themeNames)[number]) => withPage(renderDocument({slides}, theme), page => lint(page, {slides}));

for (const set of ["a", "b"]) {
  const deck = deckSchema.parse(json(`${set}/deck.json`)), plan = reviewSchema.parse(json(`${set}/plan.json`)), draft = planSchema.parse(json(`${set}/plan-draft.json`));

  test(`examples ${set}: the deck is lint-clean in all themes`, async () => {
    for (const theme of themeNames) {
      const issues = await lintDeck(deck.slides, theme);
      assert.deepEqual(issues, [], `${theme}: ${JSON.stringify(issues)}`);
    }
  });

  test(`examples ${set}: the revised plan meets the fixed criteria and matches the deck`, () => {
    assert.deepEqual(checkPlan(plan), []);
    assert.ok(plan.changes.length > 0);
    assert.deepEqual(plan.slides.map(r => r.statement), deck.slides.map(s => s.title));
    assert.deepEqual(plan.slides.map(r => r.type), deck.slides.map(s => s.type));
    for (const s of deck.slides) assert.ok(s.source && s.notes, `${s.id}: Quelle oder Notizen fehlen`);
    if (set === "a") {
      assert.equal(new Set(deck.slides.map(s => s.type)).size, 14);
      assert.ok(checkPlan(draft).length > 0, "Der Entwurf A muss die festen Kriterien verletzen");
    }
  });
}

test("examples: fix pairs keep id and type, the before version shows the stated issues, the after version is clean", async () => {
  const fixes: {slide: unknown; issues: Issue[]; fixed: unknown}[] = json("fix.json");
  assert.equal(fixes.length, 2);
  for (const f of fixes) {
    // The "before" slide may break a schema limit on purpose (that is what the fix repairs); only the result must be valid.
    const before = f.slide as Slide, after = slideSchema.parse(f.fixed);
    assert.deepEqual([after.id, after.type], [before.id, before.type]);
    assert.deepEqual(await lintDeck([before], "dark-tech"), f.issues);
    assert.deepEqual(await lintDeck([after], "dark-tech"), []);
  }
});

test("examples: nothing leaks the acceptance test case", () => {
  for (const file of readdirSync(dir, {recursive: true, encoding: "utf8"}).filter(f => /\.(json|md)$/.test(f))) {
    const text = readFileSync(path.join(dir, file), "utf8");
    for (const word of ["KI-Rechen", "Epoch AI", "Gigafactor"]) assert.ok(!text.includes(word), `${file} enthält "${word}"`);
  }
});
