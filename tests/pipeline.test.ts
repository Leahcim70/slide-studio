import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "../lib/config";
import { deckSchema, type Slide } from "../lib/deck/schema";
import { structured, type Chat } from "../lib/pipeline/llm";
import { checkPlan, countQuestions, planSchema, slideCount, type Plan } from "../lib/pipeline/plan";
import { runPipeline } from "../lib/pipeline/run";
import { checkSlide, clarify, fix, knownNumbers, review, revise, storyline } from "../lib/pipeline/steps";

const example = deckSchema.parse(JSON.parse(readFileSync("tests/fixtures/deck-example.json", "utf8")));
const config = loadConfig("/nonexistent/config.yaml"); // defaults: images off, vision on, 2 fix rounds
const plan: Plan = {
  keyMessages: ["Die USA bauen ihren Vorsprung aus.", "China gleicht mit Effizienz aus.", "Europa plant, die anderen bauen."],
  slides: example.slides.map((s, i) => ({nr: i + 1, role: i === 0 ? "Einstieg" : i === 8 ? "Wendepunkt" : i === 12 ? "Fazit" : i === 13 ? "Anhang" : "Lage", statement: s.title, type: s.type, data: "", source: s.source})),
};
const input = JSON.stringify(example); // contains every number of the example deck

// A fake model: answers each step from the example deck and records the calls.
function fakeModel(overrides: Partial<Record<string, (user: string, call: number) => string | undefined>> = {}) {
  const calls: string[] = [];
  const chat: Chat = async (step, req) => {
    calls.push(step);
    const custom = overrides[step]?.(req.user, calls.filter(c => c === step).length);
    if (custom !== undefined) return custom;
    if (step === "storyline") return JSON.stringify(plan);
    if (step === "art_director") return JSON.stringify({...plan, changes: [{nr: 2, reason: "Titel war ein Thema, jetzt eine Aussage."}]});
    if (step === "spec") return JSON.stringify(example.slides.find(s => s.type === /vom Typ "([\w-]+)"/.exec(req.user)![1]));
    if (step === "vision_qa") return JSON.stringify({slideId: /slideId: (\w+)/.exec(req.user)![1], issues: []});
    return JSON.stringify(example.slides.find(s => s.id === /"id":"(\w+)"/.exec(req.user)![1])); // fix
  };
  return {chat, calls};
}

test("plan checks: the example plan is clean, broken plans say what to change", () => {
  assert.deepEqual(checkPlan(planSchema.parse(plan)), []);
  const broken = structuredClone(plan);
  broken.slides[2].type = "donut"; broken.slides[3].statement = "Kapazität in Gigawatt"; broken.slides[8].role = "Lage"; broken.slides.pop();
  const errors = checkPlan(broken).join("\n");
  const twice = structuredClone(plan);
  twice.slides[2].statement = "57 % der Unternehmen setzen KI ein"; twice.slides[4].statement = "In zwei Jahren stieg die Nutzung von 20 auf 57 %"; twice.slides[12].statement = "57 % nutzen KI, die Aufgabe bleibt";
  assert.deepEqual(checkPlan(twice).filter(e => /dieselbe Kennzahl/.test(e)), ["Folie 3 und Folie 5 tragen dieselbe Kennzahl (57) in der Aussage. Zu einer Folie zusammenlegen oder einer der beiden eine andere Aussage geben."]);
  assert.match(errors, /gleicher Typ \(donut\)/); assert.match(errors, /ist ein Thema/); assert.match(errors, /Wendepunkt/); assert.match(errors, /letzte Folie muss den Typ "sources"/);
});

test("slide count: read from the instructions before the raw data, checked against the plan and stated to the model", async () => {
  assert.deepEqual(slideCount("Für den Vorstand, 4-5 slides.", "Bitte 6-8 Folien"), [4, 5]);
  assert.deepEqual(slideCount("Nüchterner Ton.", "Bitte 6 bis 8 Folien"), [6, 8]);
  assert.deepEqual([slideCount("höchstens 8 Folien"), slideCount("mindestens 12 Folien"), slideCount("7 Folien"), slideCount("Folie 3 zeigt 2026")], [[4, 8], [12, 16], [7, 7], undefined]);
  assert.deepEqual(slideCount("Maximal 8 Seiten, besser 6, wenn das möglich ist."), [4, 8]);
  assert.deepEqual(checkPlan(plan, [4, 16]), []);
  assert.match(checkPlan(plan, [4, 5]).join(), /Der Plan hat 14 Folien, verlangt sind 4 bis 5 .*streichen/);
  const short = {...plan, slides: [plan.slides[0], {...plan.slides[8], nr: 2}, ...plan.slides.slice(12).map((r, i) => ({...r, nr: i + 3}))]};
  assert.deepEqual(checkPlan(planSchema.parse(short), [4, 5]), []);
  const prompts: string[] = [];
  const model = fakeModel({storyline: user => { prompts.push(user); return prompts.length === 1 ? undefined : JSON.stringify(short); }});
  const result = await storyline("Rohdaten, gewünscht sind 6-8 Folien", model.chat, config, "4-5 slides");
  assert.equal(result.plan.slides.length, 4); assert.equal(prompts.length, 2);
  assert.match(prompts[0], /Folienzahl: 4 bis 5 Folien insgesamt/); assert.match(prompts[1], /Der Plan hat 14 Folien/);
});

test("structured output: invalid answers go back to the model with the error, at most `attempts` times", async () => {
  const prompts: string[] = [];
  const chat: Chat = async (_step, req) => { prompts.push(req.user); return prompts.length === 1 ? "kein JSON" : prompts.length === 2 ? JSON.stringify({keyMessages: [], slides: []}) : JSON.stringify(plan); };
  const {value, warnings} = await structured(chat, "storyline", {system: "", user: "Rohdaten"}, planSchema, 3, checkPlan);
  assert.equal(value.slides.length, 14); assert.deepEqual(warnings, []);
  assert.match(prompts[1], /kein gültiges JSON/); assert.match(prompts[2], /keyMessages/);
  await assert.rejects(structured(async () => "kein JSON", "spec", {system: "", user: ""}, planSchema, 3), /nach 3 Versuchen/);
  // A stalled answer ends mid-text after a straight quote: the feedback names the break and the quote rule.
  const stalled: string[] = [];
  await assert.rejects(structured(async (_step, req) => { stalled.push(req.user); return '{"keyMessages": ["Mehrheit der Unternehmen KI"'; }, "storyline", {system: "", user: ""}, planSchema, 2));
  assert.match(stalled[1], /brach mitten im Text ab, am Ende: „.*Unternehmen KI"“.*„…“/);
  // A too-long text is quoted: the path counts from 0, the model would otherwise shorten the slide with that nr.
  const long = structuredClone(plan); long.slides[2].source = "x".repeat(150);
  await assert.rejects(structured(async () => JSON.stringify(long), "storyline", {system: "", user: ""}, planSchema, 1), /slides\.2\.source \(„x{150}“, 150 Zeichen\): zu lang/);
});

test("slide checks: unknown numbers, decimal points in text and topic titles are reported", () => {
  const known = knownNumbers("USA 72,2 %, China 9,6 %, EU 5,1 %, Malaysia 2,4 %, Indien 1,6 %, Japan 1,6 %, Rest 7,5 %. Neu geliefert im 1. Halbjahr 2026: 78 %. Seit 2022, H100-Äquivalente, Q2 2026.");
  const donut = example.slides[1] as Extract<Slide, {type: "donut"}>;
  assert.deepEqual(checkSlide(donut, known), []);
  const bad = {...donut, title: "Anteile weltweit", data: [{...donut.data[0], value: 68}, ...donut.data.slice(1)], highlight: {value: "78 %", text: "Das sind 72.2 Prozent."}};
  const errors = checkSlide(bad, known).join("\n");
  assert.match(errors, /Zahl 68 steht nicht in den Rohdaten/); assert.match(errors, /ist ein Thema/);
  const leak = checkSlide({...donut, title: "Die USA liefern das Achtfache worldwide", highlight: {value: "text", text: "Anteil der USA"}}, known).join("\n");
  assert.match(leak, /Englisches Wort "worldwide"/); assert.match(leak, /keine Zahl/);
});

test("slide checks from the survey deck: computed figures in notes, shares above 100 %, a hero text that repeats the title, a one-point comparison", () => {
  const known = knownNumbers(input), by = <T extends Slide["type"]>(type: T) => example.slides.find(s => s.type === type) as Extract<Slide, {type: T}>;
  const donut = by("donut"), hero = by("hero"), compare = by("compare");
  assert.deepEqual([donut, hero, compare].flatMap(s => checkSlide(s, known)), []);
  assert.match(checkSlide({...donut, notes: "Das ist eine Zunahme von fast 185 Prozent."}, known).join(), /Zahl 185 im Text oder in den Notizen/);
  assert.match(checkSlide({...donut, unit: "%", data: [...donut.data, donut.data[0]]}, known).join(), /mehr als 100 %/);
  assert.match(checkSlide({...hero, text: hero.title.toLowerCase()}, known).join(), /wiederholt den Titel/);
  const conclusion = by("conclusion");
  assert.deepEqual(checkSlide(conclusion, known), []);
  assert.match(checkSlide({...conclusion, cards: conclusion.cards.map(c => ({...c, action: ""}))}, known).join(), /braucht `action`/);
  assert.match(checkSlide({...compare, right: {...compare.right, points: compare.right.points.slice(0, 1)}}, known).join(), /2–3 Punkte/);
});

test("fix: a corrected title that lost its figure is not taken, and '66%' becomes '66 %'", async () => {
  const index = example.slides.findIndex(s => s.type !== "title" && /\d/.test(s.title)), slide = example.slides[index];
  const issue = {slideId: slide.id, rule: "overflow" as const, element: "title", message: "Titel zu lang"};
  const model = fakeModel({fix: () => JSON.stringify({...slide, title: "Die USA liegen bei der Rechenleistung vorn", eyebrow: "Anteil 78%"})});
  const fixed = (await fix(example, [issue], model.chat, config)).deck.slides[index];
  assert.deepEqual([fixed.title, fixed.eyebrow], [slide.title, "Anteil 78 %"]);
});

test("fix: only affected slides are sent to the model, and a fix that changes numbers is discarded", async () => {
  const issue = {slideId: "s02", rule: "words" as const, element: "slide", message: "zu viele Wörter"};
  const shorter = {...example.slides[1], title: "Drei Viertel der Rechenleistung stehen in den USA"};
  const ok = fakeModel({fix: () => JSON.stringify(shorter)});
  const fixed = await fix(example, [issue, {slideId: "s03", rule: "repeat", element: "slide", message: "nicht per Inhalt behebbar"}], ok.chat, config);
  assert.deepEqual(fixed.changed, ["s02"]); assert.equal(ok.calls.length, 1); assert.equal(fixed.deck.slides[1].title, shorter.title);
  const tampering = fakeModel({fix: () => JSON.stringify({...shorter, data: [{label: "USA", value: 80, category: "USA"}, {label: "China", value: 20, category: "China"}]})});
  assert.deepEqual((await fix(example, [issue], tampering.chat, config)).changed, []);
});

test("fix with type change: the model picks an allowed type, the slide is rewritten with the old numbers only", async () => {
  const issue = {slideId: "s10", rule: "crowded" as const, element: "slide", message: "vier Karten stoßen aneinander"}, old = example.slides[9];
  const bars = (second: number) => JSON.stringify({id: "x", type: "bars", variant: "a", eyebrow: "neu", title: "Anderer Titel als vorher hier", unit: "Mrd. €", source: "neu", notes: "neu",
    items: [{label: "InvestAI", value: 200, category: "EU", badge: null}, {label: "Gigafactory-Fonds", value: second, category: "EU", badge: null}], heroFactor: null});
  const prompts: string[] = [];
  const model = (second: number) => fakeModel({fix: (user, call) => { prompts.push(user); return call === 1 ? JSON.stringify({type: "bars", reason: "Zwei Beträge lassen sich als Balken vergleichen."}) : bars(second); }});
  const ok = await fix(example, [issue], model(20).chat, config, () => {}, new Set(["s10"]));
  const slide = ok.deck.slides[9];
  assert.deepEqual(ok.changed, ["s10"]); assert.equal(slide.type, "bars");
  assert.deepEqual([slide.id, slide.title, slide.source, slide.notes, slide.eyebrow], [old.id, old.title, old.source, old.notes, old.eyebrow]); // statement, source and notes stay
  assert.match(prompts[0], /Erlaubte Typen\n(?!.*\b(kpis|hero|timeline|title|conclusion|sources)\b)/); // not the old type, not a neighbour's, not a fixed one
  // A rewrite with a number that is not on the old slide is discarded, the slide stays as it was.
  const invented = await fix(example, [issue], model(35).chat, config, () => {}, new Set(["s10"]));
  assert.deepEqual(invented.changed, []); assert.equal(invented.deck.slides[9].type, "kpis");
});

test("pipeline: raw data → saved steps, QA → fix → QA, exports; later runs resume from a step", async () => {
  const runDir = mkdtempSync(path.join(os.tmpdir(), "slide-run-"));
  // The first spec of the donut slide has far too much text; the fix returns the clean slide.
  const wordy = {...example.slides[1], eyebrow: "3 – Rechenleistung", highlight: {value: "78 %", text: "Wort ".repeat(24).trim()}};
  const model = fakeModel({
    storyline: (_u, call) => call === 1 ? "kein JSON" : undefined,
    spec: user => /vom Typ "donut"/.test(user) ? JSON.stringify(wordy) : undefined,
  });
  const events: string[] = [];
  const [result] = await runPipeline({input, runDir, themes: ["editorial"], config, chat: model.chat, onEvent: e => events.push(e.step)});
  const dir = path.join(runDir, "editorial"), read = (...p: string[]) => JSON.parse(readFileSync(path.join(runDir, ...p), "utf8"));
  for (const f of ["01-storyline.json", "02-art-director.json", "03-spec.json", "editorial/04-render.html", "editorial/05-qa-round1.json", "editorial/06-fix-round1.json", "editorial/05-qa-round2.json", "editorial/deck.json", "editorial/qa-report.json", "editorial/deck.html", "editorial/deck.pdf", "editorial/deck.pptx", "editorial/preview/14.png"])
    assert.ok(existsSync(path.join(runDir, f)), `${f} fehlt`);
  assert.equal(result.dir, dir); assert.equal(result.rounds, 2);
  assert.equal(read("02-art-director.json").changes.length, 1);
  assert.equal(read("03-spec.json").deck.slides[1].eyebrow, "01 · Rechenleistung"); // numbering comes from code
  assert.ok(read("editorial", "05-qa-round1.json").issues.some((i: {slideId: string; rule: string}) => i.slideId === "s02" && i.rule === "words"));
  assert.deepEqual(read("editorial", "qa-report.json").issues, []);
  assert.equal(read("editorial", "qa-report.json").lintErrors, 0);
  // storyline twice (retry), one spec call per slide, vision for all slides and again only for the fixed one
  const count = (step: string) => model.calls.filter(c => c === step).length;
  assert.deepEqual([count("storyline"), count("art_director"), count("spec"), count("vision_qa"), count("fix")], [2, 1, 14, 15, 1]);
  // Model order: all vision calls of a round are batched before the fixes.
  assert.ok(model.calls.lastIndexOf("spec") < model.calls.indexOf("vision_qa") && model.calls.indexOf("fix") > model.calls.indexOf("vision_qa") + 13);

  const again = fakeModel();
  await runPipeline({input, runDir, themes: ["editorial"], config: {...config, qa: {...config.qa, vision: false}}, chat: again.chat, from: "render", exports: false});
  assert.deepEqual(again.calls.filter(c => c !== "fix"), []); // steps 1–3 come from the run directory, no vision
});

test("questions before the run: the slide count by code, the rest by the model, and the answer is what slideCount reads", async () => {
  const [q] = countQuestions("4-5 Slides", "Geeignet für 6–8 Folien.");
  assert.deepEqual(q.options.map(o => slideCount(`Rückfrage: ${q.question}\nAntwort: ${o}\n\n4-5 Slides`)), [[4, 5], [7, 8]]);
  assert.deepEqual(countQuestions("4-5 Folien insgesamt", ""), []); // already said
  const [fromData] = countQuestions("Für den Vorstand.", "Geeignet für 6–8 Folien.");
  assert.deepEqual(fromData.options.map(o => slideCount(`Antwort: ${o}`, "Geeignet für 6–8 Folien.")), [[6, 8], [10, 14]]);
  assert.deepEqual(countQuestions("", "Zahlen ohne Umfang."), []);
  // The model is only asked when there are instructions; its questions about the slide count are dropped, a failing model blocks nothing.
  const asked = {questions: [{question: "Wie viele Folien?", options: ["5", "8"]}, {question: "Welche Größenklassen zählen zum Mittelstand?", options: ["10–249", "50–249"]}]};
  const model = fakeModel({clarify: () => JSON.stringify(asked)});
  assert.deepEqual((await clarify("Rohdaten", "", model.chat, config)).length + model.calls.length, 0);
  assert.deepEqual((await clarify("Rohdaten", "Fokus Mittelstand, 5 Folien", model.chat, config)).map(x => x.question), [q.question, asked.questions[1].question]);
  assert.equal((await clarify("Rohdaten", "Fokus Mittelstand", fakeModel({clarify: () => "kaputt"}).chat, config)).length, 0);
});

test("chat: the wish goes to the model with the slide, id and eyebrow stay, the user's number counts, 'Typ …' switches the type", async () => {
  const slide = example.slides.find(s => s.type === "bars")!, raw = JSON.stringify(slide);
  let seen = "";
  const answer = (change: (s: Slide) => Slide) => fakeModel({fix: user => { seen = user; return JSON.stringify(change(structuredClone(slide))); }}).chat;
  const titled = await revise(slide, "Der Wert ist 987654", raw, [], answer(s => ({...s, id: "x", eyebrow: "neu", title: "Jetzt sind es 987654 Einheiten im ganzen Land"})), config);
  assert.match(seen, /## Wunsch des Nutzers\nDer Wert ist 987654/);
  assert.deepEqual([titled.slide.id, titled.slide.eyebrow, titled.warnings], [slide.id, slide.eyebrow, []]);
  assert.match(titled.slide.title, /987654/);
  // A number from nowhere is reported, not hidden.
  const invented = await revise(slide, "Titel kürzen", raw, [], answer(s => ({...s, title: "Es sind 123456 Einheiten im ganzen Land"})), config);
  assert.match(invented.warnings.join(), /123456/);
  const other = example.slides.find(s => s.type === "donut")!;
  const switched = await revise(slide, "Bitte als Typ donut", raw, [], fakeModel({fix: user => { seen = user; return JSON.stringify(other); }}).chat, {...config, steps: {...config.steps, fix: {...config.steps.fix, retries: 1}}});
  assert.match(seen, /vom Typ "donut"/);
  assert.deepEqual([switched.slide.type, switched.slide.id], ["donut", slide.id]);
});

test("review: findings rewrite only their slides, a rewrite with an invented number is dropped, a failed review keeps the deck", async () => {
  const [a, b] = [example.slides[1], example.slides[2]];
  const finding = (slideId: string, kind = "sprache") => ({slideId, kind, element: "title", problem: "Tippfehler im Titel.", suggestion: "Richtig schreiben."});
  const model = (rewrite: (slide: Slide) => Slide) => fakeModel({
    review: () => JSON.stringify({findings: [finding(a.id), finding(b.id), finding("gibt-es-nicht", "luecke")]}),
    fix: user => { const slide = example.slides.find(s => s.id === /## Spezifikation\n\{"id":"(\w+)"/.exec(user)![1])!; return JSON.stringify(slide.id === a.id ? rewrite(slide) : {...slide, notes: `${slide.notes} Im Vorjahr waren es 98765.`}); },
  });
  const good = model(s => ({...s, title: `${s.title} wirklich`}));
  const r = await review(example, input, good.chat, config);
  assert.deepEqual([...new Set(good.calls)], ["review", "fix"]); // the bad rewrite is retried, the other slides are never sent
  assert.deepEqual(r.changed, [a.id]);
  assert.equal(r.deck.slides[1].title, `${a.title} wirklich`);
  assert.deepEqual(r.deck.slides[2], b); // 98765 is not in the raw data
  assert.deepEqual(r.findings.map(f => [f.slideId, f.rule, f.by]), [[a.id, "review", "review"], [b.id, "review", "review"], ["deck", "review", "review"]]);
  const broken = await review(example, input, fakeModel({review: () => "kein JSON"}).chat, config);
  assert.ok(broken.failed); assert.deepEqual(broken.deck, example); assert.deepEqual(broken.findings, []);
});
