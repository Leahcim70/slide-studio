import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { configSchema } from "../lib/config";
import { deckSchema } from "../lib/deck/schema";
import { getTheme, themeNames } from "../lib/deck/theme";
import { MFLUX_BIN, colourName, createImageGenerator, generateDeckImages, imageHash, imagePrompt, modelSize, run, unloadModels, weightsReady, type ImageProvider } from "../lib/images";

const deck = deckSchema.parse(JSON.parse(readFileSync("tests/fixtures/deck-example.json", "utf8")));
const titles = deck.slides.filter(s => s.type === "title");
const config = (images: object = {}) => configSchema.parse({images: {enabled: true, ...images}});
const cacheDir = () => mkdtempSync(path.join(tmpdir(), "slide-images-"));
const fake = (calls: string[]): ImageProvider => async (request, out) => { calls.push(request.prompt); writeFileSync(out, "png"); };

test("images: disabled means no provider call and an empty result", async () => {
  const calls: string[] = [];
  assert.equal(configSchema.parse({}).images.enabled, false);
  assert.deepEqual(await generateDeckImages(deck, "dark-tech", configSchema.parse({}), {provider: fake(calls), cacheDir: cacheDir()}), {images: {}, warnings: []});
  assert.equal(calls.length, 0);
});

test("images: a failing, slow or unsupported provider gives no image and one warning, never an exception", async () => {
  const cases: [string, object, ImageProvider | undefined, RegExp][] = [
    ["throws", {}, async () => { throw new Error("kaputt"); }, /kaputt/],
    ["timeout", {}, () => run(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], 0.2).then(() => {}), /Zeitüberschreitung/],
    ["ollama", {provider: "ollama"}, undefined, /ollama/],
    ["none", {provider: "none"}, undefined, /none/],
  ];
  for (const [name, images, provider, message] of cases) {
    const result = await generateDeckImages(deck, "editorial", config(images), {provider, cacheDir: cacheDir()});
    assert.deepEqual(result.images, {}, name);
    assert.equal(result.warnings.length, titles.length, name);
    const {message: text, ...rest} = result.warnings[0];
    assert.deepEqual(rest, {slideId: titles[0].id, rule: "image", element: "illustration", by: "images"}, name);
    assert.match(text, message, name);
  }
});

test("images: only title slides get an image, and a cache hit does not call the provider again", async () => {
  const calls: string[] = [], opts = {provider: fake(calls), cacheDir: cacheDir()};
  const first = await generateDeckImages(deck, "dark-tech", config(), opts), second = await generateDeckImages(deck, "dark-tech", config(), opts);
  assert.deepEqual(Object.keys(first.images), titles.map(s => s.id));
  assert.equal(first.images[titles[0].id], `data:image/png;base64,${Buffer.from("png").toString("base64")}`);
  assert.deepEqual(second, first);
  assert.deepEqual(first.warnings, []);
  assert.equal(calls.length, titles.length);
  // A provider that fails leaves nothing behind that a later run would take for an image.
  const dir = cacheDir(), generate = createImageGenerator(config().images, {cacheDir: dir, provider: async (_, out) => { writeFileSync(out, "halb"); throw new Error("abgebrochen"); }});
  await assert.rejects(generate({prompt: "p", width: 1920, height: 1080, seed: 1}));
  assert.equal(existsSync(path.join(dir, `${imageHash({prompt: "p", width: 1920, height: 1080, seed: 1}, config().images)}.png`)), false);
});

test("images: the prompt carries the mandatory phrase, the theme colours as words and the title's nouns – nothing the model could draw as lettering", () => {
  for (const name of themeNames) {
    const t = getTheme(name), prompt = imagePrompt({title: "Die USA dominieren die Rechenmacht, China schließt den Modell-Abstand"}, name);
    assert.ok(prompt.includes(`abstrakt, keine Personen, kein Text, keine Schrift, keine Logos, Farbpalette ${colourName(t.bg)}, `), prompt);
    assert.match(prompt, /zu den Begriffen USA, Rechenmacht, China, Modell-Abstand\./);
    assert.doesNotMatch(prompt, /#[0-9a-f]{3,6}|dominieren|Titelfolie/i);
  }
  assert.deepEqual(["#000000", "#ffffff", "#1d4ed8", "#c2410c"].map(colourName), ["Schwarz", "Weiß", "Blau", "Rot"]);
});

test("images: seed, size, model, steps and quantize each change the hash; the model size is 16:9 in multiples of 16", () => {
  const request = {prompt: "p", width: 1920, height: 1080, seed: 42}, cfg = config().images;
  const hashes = [imageHash(request, cfg), imageHash({...request, seed: 43}, cfg), imageHash({...request, width: 1280, height: 720}, cfg), imageHash({...request, prompt: "q"}, cfg),
    imageHash(request, {...cfg, model: "z-image-turbo"}), imageHash(request, {...cfg, steps: 8}), imageHash(request, {...cfg, quantize: 8})];
  assert.equal(new Set(hashes).size, hashes.length);
  assert.equal(imageHash(request, cfg), imageHash({...request}, config().images));
  assert.deepEqual(modelSize(1920, 1080), [1280, 720]);
  for (const [w, h] of [[1920, 1080], [1024, 576], [300, 200], [100, 100], [3840, 2160]]) {
    const [mw, mh] = modelSize(w, h);
    assert.ok(mw % 16 === 0 && mh % 16 === 0 && mw * 9 === mh * 16 && mw <= Math.max(w, 256), `${w}×${h} → ${mw}×${mh}`);
  }
});

test("unloadModels: unloads every loaded model and ignores a server that is not there", async () => {
  const seen: string[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", chunk => body += chunk).on("end", () => {
      seen.push(`${req.method} ${req.url} ${body}`);
      res.end(JSON.stringify(req.url === "/v1/models" ? {data: [{id: "a", status: {value: "loaded"}}, {id: "b", status: {value: "loading"}}, {id: "c", status: {value: "unloaded"}}]} : {}));
    });
  }).listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await unloadModels(url);
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  assert.deepEqual(seen.sort(), ["GET /v1/models ", 'POST /models/unload {"model":"a"}', 'POST /models/unload {"model":"b"}']);
  await unloadModels(url); // nothing listens any more
});

// Real mflux run. Skipped unless the venv and the weights are already there: npm test never downloads anything.
const real = configSchema.parse({}).images;
test("images: mflux generates a PNG for the configured model", {skip: !(existsSync(MFLUX_BIN) && weightsReady(real.model)) && "mflux oder Modellgewichte fehlen (npm run images:setup)"}, async () => {
  const {path: file} = await createImageGenerator({...real, provider: "mflux"}, {cacheDir: cacheDir()})({prompt: imagePrompt({title: "KI braucht Strom"}, "dark-tech"), width: real.size[0], height: real.size[1], seed: real.seed});
  assert.equal(readFileSync(file).subarray(1, 4).toString(), "PNG");
});
