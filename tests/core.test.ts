import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSlide, demoDeck, parseDeck, deckSchema, exportSchema } from "../lib/schema";
import { knownNumbers, runAgent } from "../lib/agent";
import { readUploads } from "../lib/uploads";
import { boundedRequest, requireLocal } from "../lib/http";
import { createPptx } from "../lib/pptx";
import { providerConfig } from "../lib/providers";

test("model output accepts JSON fences but rejects oversize content", () => {
  assert.deepEqual(parseDeck("```json\n" + JSON.stringify(demoDeck) + "\n```"), demoDeck);
  assert.equal(deckSchema.safeParse({...demoDeck, title: "x".repeat(121)}).success, false);
  assert.equal(exportSchema.safeParse({deck: demoDeck, sources: [{id:"W1", title:"unsafe", url:"javascript:alert(1)"}]}).success, false);
});
test("agent repairs invalid output and strips invented source IDs without a repair pass", async () => {
  let calls = 0;
  const brief = {brief:JSON.stringify(demoDeck), model:"test", count:demoDeck.slides.length, research:false, query:""}; // brief contains every demo number
  const result = await runAgent(brief, [], async () => ++calls === 1 ? "invalid" : JSON.stringify(demoDeck));
  assert.equal(calls, 2); assert.equal(result.deck.slides.length, demoDeck.slides.length);
  assert.deepEqual(result.warnings, ["Folie 2: enthält Platzhalter [__]"]); // checklist issues are reported, not repaired
  const cited = structuredClone(demoDeck); cited.slides[0].sourceIds = ["D1", "src-04"]; cited.slides[1].sourceIds = ["W99"];
  calls = 0;
  const stripped = await runAgent(brief, [{id:"D1", title:"quelle.txt", text:"x"}], async () => (calls++, JSON.stringify(cited)));
  assert.equal(calls, 1);
  assert.deepEqual(stripped.deck.slides.slice(0, 3).map(s => s.sourceIds), [["D1"], [], []]);
  assert.match(stripped.warnings[0], /src-04, W99/);
  await assert.rejects(runAgent(brief, [], async () => "invalid"), /Korrektur/);
});
test("slides that cannot be drawn as their type trigger a repair pass", async () => {
  const broken = structuredClone(demoDeck); broken.slides[0].categories = broken.slides[0].categories.slice(0, 1); // donut with one segment
  assert.match(checkSlide(broken.slides[0]).errors[0], /anteile/);
  const prompts: string[] = [];
  const brief = {brief:"Eine Testpräsentation", model:"test", count:demoDeck.slides.length, research:false, query:""};
  const result = await runAgent(brief, [], async (_m, messages) => (prompts.push(messages.at(-1)!.content), JSON.stringify(prompts.length === 1 ? broken : demoDeck)));
  assert.equal(prompts.length, 2); assert.match(prompts[1], /Folie 1: anteile/); assert.equal(result.deck.slides[0].categories.length, 4);
  // A chart value that is not in the material (estimated 2026 share) is flagged, German and English notation both count as known.
  assert.ok(["72,2 %", "1.250 MW", "285,88", "1,250"].every((t, i) => knownNumbers(t).has([72.2, 1250, 285.88, 1250][i])));
  const estimated = structuredClone(demoDeck); estimated.slides[0].categories[0].values = [68];
  const flagged = await runAgent({...brief, brief: "USA 72,2 %, China 9,6 %, EU 5,1 %, Rest 13,1 %"}, [], async () => JSON.stringify(estimated));
  assert.match(flagged.warnings.find(w => w.startsWith("Folie 1:"))!, /nicht im Material gefunden.*68 \(USA\)/);
  const crowded = {...demoDeck.slides[1], title: "Wort ".repeat(45)};
  assert.match(checkSlide(crowded, demoDeck.slides[1]).warnings.join(), /Wörter.*gleicher Typ/);
});
test("uploads validate type, size, UTF-8 and truncation", async () => {
  const result = await readUploads([new File(["Beispieltext ".repeat(1000)], "notes.md")]);
  assert.equal(result.evidence[0].text.length, 6000); assert.equal(result.warnings.length, 1);
  await assert.rejects(readUploads([new File(["hello world"], "bad.exe")]), /erlaubt/);
  await assert.rejects(readUploads([new File([new Uint8Array(6 * 1024 * 1024)], "big.txt")]), /5 MB/);
  await assert.rejects(readUploads([new File([new Uint8Array([255, 254])], "bad.txt")]), /UTF-8/);
  await assert.rejects(readUploads([new File(["fake pdf text"], "bad.pdf")]), /gültige PDF/);
});
test("local routes block cross-origin requests and oversized bodies", async () => {
  assert.throws(() => requireLocal(new Request("http://127.0.0.1:3000/api/export", {headers:{origin:"https://evil.example"}})), /Ursprung/);
  assert.throws(() => requireLocal(new Request("http://evil.example/api/export")), /lokaler/);
  await assert.rejects(boundedRequest(new Request("http://localhost:3000/api/export", {method:"POST", body:"12345"}), 4), /groß/);
});
test("provider cannot be configured to send documents to remote endpoints", () => {
  const old = process.env.OLLAMA_BASE_URL; process.env.OLLAMA_BASE_URL = "https://example.com";
  try {assert.throws(() => providerConfig(), /diesem Mac/);}
  finally { if (old === undefined) delete process.env.OLLAMA_BASE_URL; else process.env.OLLAMA_BASE_URL = old; }
});
test("PowerPoint export produces a ZIP container with editable slides and notes", async () => {
  const buffer = await createPptx(demoDeck, []);
  assert.equal(buffer.subarray(0,2).toString(), "PK");
  assert.ok(buffer.includes(Buffer.from("ppt/slides/slide4.xml")));
  assert.ok(buffer.includes(Buffer.from("ppt/notesSlides/notesSlide")));
});
