import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { GET as readDeck, PUT as saveDeck } from "../app/api/deck/route";
import { GET as exportDeck } from "../app/api/export/route";
import { POST as generateRoute } from "../app/api/generate/route";
import { POST as lint } from "../app/api/lint/route";
import { GET as player } from "../app/api/player/route";
import { POST as render } from "../app/api/render/route";
import { GET as runs } from "../app/api/runs/route";
import { clarify, generate, revise, runName } from "../app/api/shared";
import { loadConfig } from "../lib/config";
import { deckSchema } from "../lib/deck/schema";
import type { Chat } from "../lib/pipeline/llm";

const example = deckSchema.parse(JSON.parse(readFileSync("tests/fixtures/deck-example.json", "utf8")));
const base = "http://localhost:3000/api";
const get = (url: string, headers: Record<string, string> = {}) => new Request(base + url, {headers});
const post = (url: string, body: unknown, headers: Record<string, string> = {}, method = "POST") => new Request(base + url, {method, headers: {"Content-Type": "application/json", ...headers}, body: JSON.stringify(body)});

// A small run of its own inside output/, removed afterwards together with the run the generation test creates.
const run = `v2-test-${process.pid}`, runDir = path.join("output", run), created = [runDir];
mkdirSync(path.join(runDir, "editorial"), {recursive: true});
writeFileSync(path.join(runDir, "editorial", "deck.json"), JSON.stringify(example));
writeFileSync(path.join(runDir, "editorial", "qa-report.json"), JSON.stringify({theme: "editorial", issues: [{slideId: "s02", rule: "crowded", element: "Legende", message: "Wirkt überladen.", by: "vision"}]}));
after(() => created.forEach(dir => rmSync(dir, {recursive: true, force: true})));

test("runs: lists runs that contain a deck, with the themes present", async () => {
  const {runs: found} = await (await runs(get("/runs"))).json();
  assert.deepEqual(found.find((r: {name: string}) => r.name === run).themes, ["editorial"]);
});

test("render and lint: one fragment per slide, the example deck is clean", async () => {
  const rendered = await (await render(post("/render", {deck: example, theme: "editorial"}))).json();
  assert.equal(rendered.slides.length, example.slides.length);
  assert.match(rendered.slides[0], /^<section class="slide[^>]*data-slide-id="s01"/); assert.match(rendered.styles, /@font-face/);
  assert.deepEqual(await (await lint(post("/lint", {deck: example, theme: "editorial"}))).json(), []);
  const wordy = structuredClone(example); (wordy.slides[0] as {subtitle: string}).subtitle = Array(50).fill("ab").join(" "); // 160 characters allowed, 40 words not
  const found = await (await lint(post("/lint", {deck: wordy, theme: "editorial"}))).json();
  assert.ok(found.some((i: {slideId: string; rule: string; by: string}) => i.slideId === "s01" && i.rule === "words" && i.by === "lint"));
  assert.equal((await render(post("/render", {deck: {slides: []}, theme: "editorial"}))).status, 400);
});

test("deck: save and read round-trip, stored QA findings come along", async () => {
  const edited = structuredClone(example); edited.slides[0].title = "Geänderter Titel";
  assert.equal((await saveDeck(post("/deck", {run, theme: "editorial", deck: edited}, {}, "PUT"))).status, 200);
  const {deck, issues} = await (await readDeck(get(`/deck?run=${run}&theme=editorial`))).json();
  assert.equal(deck.slides[0].title, "Geänderter Titel"); assert.equal(issues[0].by, "vision");
  const html = await (await player(get(`/player?run=${run}&theme=editorial`))).text();
  assert.match(html, /Geänderter Titel/); // rendered fresh from the saved deck
  const broken = structuredClone(example) as {slides: {title: string}[]}; broken.slides[0].title = "";
  assert.equal((await saveDeck(post("/deck", {run, theme: "editorial", deck: broken}, {}, "PUT"))).status, 400);
});

test("deck: a deck.json broken by hand is reported with file and place, and saving from the editor repairs it", async () => {
  const file = path.join(runDir, "editorial", "deck.json"), good = readFileSync(file, "utf8"), query = `?run=${run}&theme=editorial`;
  writeFileSync(file, good.replace(",", "")); // a missing comma
  for (const response of [await readDeck(get(`/deck${query}`)), await player(get(`/player${query}`)), await exportDeck(get(`/export${query}&format=html`))]) {
    assert.equal(response.status, 422);
    assert.match((await response.json()).error, /editorial\/deck\.json ist kein gültiges JSON/);
  }
  const wrong = JSON.parse(good); delete wrong.slides[0].title;
  writeFileSync(file, JSON.stringify(wrong));
  const response = await readDeck(get(`/deck${query}`));
  assert.equal(response.status, 422); assert.match((await response.json()).error, /passt nicht zum Folienschema: slides\.0\.title/);
  assert.equal((await saveDeck(post("/deck", {run, theme: "editorial", deck: JSON.parse(good)}, {}, "PUT"))).status, 200);
  assert.equal((await readDeck(get(`/deck${query}`))).status, 200);
});

test("names: path traversal, absolute paths and unknown themes are rejected", async () => {
  for (const [name, theme] of [["../demo", "editorial"], ["..", "editorial"], ["/etc", "editorial"], [`${run}/editorial/..`, "editorial"], [run, "../editorial"], [run, "neon"], ["", "editorial"]]) {
    const query = `?run=${encodeURIComponent(name)}&theme=${encodeURIComponent(theme)}`;
    for (const response of [await readDeck(get(`/deck${query}`)), await player(get(`/player${query}`)), await exportDeck(get(`/export${query}&format=html`)), await saveDeck(post("/deck", {run: name, theme, deck: example}, {}, "PUT"))])
      assert.equal(response.status, 400, `${name} / ${theme}`);
  }
  assert.equal((await readDeck(get("/deck?run=gibt-es-nicht&theme=editorial"))).status, 404);
  assert.equal((await saveDeck(post("/deck", {run, theme: "corporate", deck: example}, {}, "PUT"))).status, 404); // no new files through save
  assert.equal(existsSync(path.join(runDir, "corporate")), false);
  assert.equal((await exportDeck(get(`/export?run=${run}&theme=editorial&format=exe`))).status, 400);
});

test("access: only local, same-origin requests", async () => {
  const evil = {origin: "http://evil.example"};
  assert.equal((await render(post("/render", {deck: example, theme: "editorial"}, evil))).status, 403);
  assert.equal((await lint(post("/lint", {deck: example, theme: "editorial"}, evil))).status, 403);
  assert.equal((await saveDeck(post("/deck", {run, theme: "editorial", deck: example}, evil, "PUT"))).status, 403);
  assert.equal((await generateRoute(post("/generate", {input: "Rohdaten", theme: "all"}, evil))).status, 403);
  for (const route of [runs, readDeck, player, exportDeck]) {
    assert.equal((await route(get(`/runs?run=${run}&theme=editorial&format=html`, {"sec-fetch-site": "cross-site"}))).status, 403);
    assert.equal((await route(get(`/runs?run=${run}&theme=editorial&format=html`, {host: "evil.example"}))).status, 403); // DNS rebinding
  }
  // The browser may address the dev server as 127.0.0.1 while Next reports localhost in request.url.
  assert.equal((await render(post("/render", {deck: example, theme: "editorial"}, {host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000"}))).status, 200);
});

test("export: PDF, PPTX and the player HTML as downloads", async () => {
  const file = async (format: string) => { const r = await exportDeck(get(`/export?run=${run}&theme=editorial&format=${format}`)); assert.equal(r.status, 200); assert.match(r.headers.get("Content-Disposition") ?? "", new RegExp(`attachment; filename="${run}-editorial\\.${format}"`)); return Buffer.from(await r.arrayBuffer()); };
  assert.equal((await file("pdf")).subarray(0, 4).toString(), "%PDF");
  assert.equal((await file("pptx")).subarray(0, 2).toString(), "PK");
  assert.match((await file("html")).toString(), /^<!doctype html>.*id="notes-data"/s);
});

test("generate: validates input, streams the run events and the new run, one generation at a time", async () => {
  assert.equal((await generateRoute(post("/generate", {input: "  ", theme: "all"}))).status, 400);
  assert.equal((await generateRoute(post("/generate", {input: "Rohdaten", theme: "neon"}))).status, 400);
  // Fake model as in tests/pipeline.test.ts: every step is answered from the example deck.
  const plan = {
    keyMessages: ["Die USA bauen ihren Vorsprung aus.", "China gleicht mit Effizienz aus.", "Europa plant, die anderen bauen."],
    slides: example.slides.map((s, i) => ({nr: i + 1, role: i === 0 ? "Einstieg" : i === 8 ? "Wendepunkt" : i === 12 ? "Fazit" : i === 13 ? "Anhang" : "Lage", statement: s.title, type: s.type, data: "", source: s.source})),
  };
  let storylineInput = "";
  const chat: Chat = async (step, req) => {
    if (step === "storyline") { storylineInput = req.user; return JSON.stringify(plan); }
    if (step === "art_director") return JSON.stringify({...plan, changes: []});
    if (step === "spec") return JSON.stringify(example.slides.find(s => s.type === /vom Typ "([\w-]+)"/.exec(req.user)![1]));
    if (step === "vision_qa") return JSON.stringify({slideId: /slideId: (\w+)/.exec(req.user)![1], issues: []});
    return JSON.stringify(example.slides.find(s => s.id === /"id":"(\w+)"/.exec(req.user)![1]));
  };
  const deps = {chat, config: loadConfig("/nonexistent/config.yaml")}, title = `Prüf-Titel ${process.pid}: KI & Größe`, body = {input: JSON.stringify(example), theme: "corporate", title, instructions: "Für den Vorstand, nüchterner Ton."};
  const response = await generate(post("/generate", body), deps);
  await assert.rejects(generate(post("/generate", body), deps), {status: 429});
  assert.equal(response.headers.get("Content-Type"), "application/x-ndjson");
  const events = (await response.text()).trim().split("\n").map(line => JSON.parse(line)), result = events.at(-1);
  assert.equal(result.type, "result", JSON.stringify(result)); assert.deepEqual(result.themes, ["corporate"]);
  created.push(path.join("output", result.run));
  // The title only names the run; the model does not see it.
  assert.equal(result.run, `pruef-titel-${process.pid}-ki-groesse`); assert.ok(!storylineInput.includes("Prüf-Titel"));
  assert.match(storylineInput, /^## Vorgaben des Auftraggebers\nFür den Vorstand, nüchterner Ton\.\n/); // general instructions lead the request
  assert.match(runName(""), /^\d{4}-\d\d-\d\d_/); assert.match(runName("Ärger", () => true), /^aerger-\d{4}-/); assert.match(runName("../..//"), /^\d{4}-/);
  assert.ok(events.some(e => e.type === "progress" && e.step === "storyline"));
  assert.ok(events.some(e => e.type === "progress" && e.step === "qa" && e.message.startsWith("[corporate]")));
  const {runs: found} = await (await runs(get("/runs"))).json();
  assert.equal(found[0].name, result.run); // newest first
  assert.equal((await readDeck(get(`/deck?run=${result.run}&theme=corporate`))).status, 200);
});

test("clarify and chat: questions before a run, a corrected slide for the editor, nothing saved", async () => {
  const last = async (response: Response) => JSON.parse((await response.text()).trim().split("\n").at(-1)!);
  const deps = {config: loadConfig("/nonexistent/config.yaml"), chat: (async (step, req) => step === "clarify" ? JSON.stringify({questions: []}) : JSON.stringify({...example.slides[1], title: /Wunsch des Nutzers\n(.*)/.exec(req.user)![1]})) as Chat};
  const asked = await last(await clarify(post("/clarify", {input: "Geeignet für 6–8 Folien.", instructions: "4-5 Slides"}), deps));
  assert.equal(asked.type, "result"); assert.equal(asked.questions.length, 1); assert.match(asked.questions[0].options[1], /^7-8 Folien/);
  const wish = "Die USA bauen ihren Vorsprung weiter aus";
  const saved = readFileSync(path.join(runDir, "editorial", "deck.json"), "utf8");
  const revised = await last(await revise(post("/chat", {run, theme: "editorial", slide: example.slides[1], message: wish}), deps));
  assert.equal(revised.type, "result", JSON.stringify(revised)); assert.equal(revised.slide.title, wish); assert.equal(revised.slide.id, example.slides[1].id);
  assert.equal(readFileSync(path.join(runDir, "editorial", "deck.json"), "utf8"), saved);
  assert.match(readFileSync(path.join(runDir, "pipeline.log"), "utf8"), /"event":"chat"/);
  await assert.rejects(revise(post("/chat", {run: "gibt-es-nicht", theme: "editorial", slide: example.slides[1], message: wish}), deps), {status: 404});
  await assert.rejects(revise(post("/chat", {run, theme: "editorial", slide: example.slides[1], message: " "}), deps), {name: "ZodError"});
});
