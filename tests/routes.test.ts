import { test } from "node:test";
import assert from "node:assert/strict";
import { POST as generate } from "../app/api/generate/route";
import { POST as exportDeck } from "../app/api/export/route";
import { demoDeck } from "../lib/schema";
import { localModels } from "../lib/providers";

test("generation streams real phases and result while excluding cloud models", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => String(input).endsWith("/api/tags")
    ? Response.json({models: [{name:"local", details:{runner:"mlx"}}, {name:"remote", remote_host:"https://ollama.com"}, {name:"image", capabilities:["image"]}]})
    : (() => {
      // Ollama streams NDJSON; split mid-line to exercise buffering across network chunks.
      const deck = JSON.stringify(demoDeck), half = Math.floor(deck.length / 2);
      const ndjson = [{message:{content:"", thinking:"Plane"}}, {message:{content:deck.slice(0, half)}}, {message:{content:deck.slice(half)}}, {done:true}].map(c => JSON.stringify(c)).join("\n") + "\n";
      const bytes = new TextEncoder().encode(ndjson), cut = Math.floor(bytes.length / 3);
      return new Response(new ReadableStream({start(c) {c.enqueue(bytes.slice(0, cut)); c.enqueue(bytes.slice(cut)); c.close();}}));
    })();
  try {
    assert.deepEqual(await localModels(), [{name:"local", runner:"mlx"}]);
    const form = new FormData();
    form.set("brief","Eine Präsentation über lokale KI"); form.set("model","local"); form.set("count", String(demoDeck.slides.length));
    form.append("files", new File(["Lokale KI verarbeitet Texte auf dem eigenen Rechner."], "quelle.txt"));
    const response = await generate(new Request("http://localhost:3000/api/generate", {method:"POST", body:form}));
    assert.equal(response.headers.get("Content-Type"), "application/x-ndjson");
    const events = (await response.text()).trim().split("\n").map(s => JSON.parse(s));
    assert.ok(events.some(e => e.type === "progress" && e.message.includes("Datei 1")));
    assert.ok(events.some(e => e.type === "progress" && e.message.includes("geprüft")));
    assert.ok(events.some(e => e.type === "progress" && e.message.includes("Tokens (denkt nach)")));
    assert.equal(events.at(-1).type, "result");
    assert.equal(events.at(-1).sources[0].title, "quelle.txt");
    assert.equal(events.at(-1).deck.slides.length, demoDeck.slides.length);
  } finally {globalThis.fetch = originalFetch;}
});

test("export route validates payload and returns a PowerPoint", async () => {
  const makeRequest = (body: unknown) => new Request("http://localhost:3000/api/export", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)});
  const invalid = await exportDeck(makeRequest({deck:{}, sources:[]}));
  assert.equal(invalid.status, 400);
  const undrawable = structuredClone(demoDeck); undrawable.slides[2].categories = [];
  const rejected = await exportDeck(makeRequest({deck:undrawable, sources:[]}));
  assert.equal(rejected.status, 400); assert.match((await rejected.json()).error, /Folie 3: mengen/);
  const valid = await exportDeck(makeRequest({deck:demoDeck, sources:[]}));
  assert.equal(valid.status, 200);
  assert.match(valid.headers.get("Content-Type") || "", /presentationml/);
  assert.equal(Buffer.from(await valid.arrayBuffer()).subarray(0,2).toString(), "PK");
});
