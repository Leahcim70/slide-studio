import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, watch, type FSWatcher } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { de } from "zod/locales";
import type { Config } from "@/lib/config";
import { deckSchema, slideSchema, type Deck } from "@/lib/deck/schema";
import { themeNames, type ThemeName } from "@/lib/deck/theme";
import { boundedRequest, HttpError, requireLocal } from "@/lib/http";
import type { Chat } from "@/lib/pipeline/llm";

// Shared by the /api routes: where runs live, how names are validated, and the model jobs (generation, questions, correction chat).
// Renderer, QA, exports and pipeline (see engine.ts) are loaded unbundled: a plain Node require through tsx, resolved from the project root.
// process.getBuiltinModule keeps createRequire out of the bundlers' sight (webpack tries to rewrite an imported createRequire and breaks it).
type Engine = typeof import("./engine");
const root = path.join(process.cwd(), "package.json");
// next dev reloads its own bundles, not this require: after an edit under lib/ the project's modules leave the cache and load fresh on the next call.
const dev = globalThis as {engineStale?: boolean; engineWatch?: FSWatcher};
if (process.env.NODE_ENV === "development" && !dev.engineWatch) dev.engineStale = true, dev.engineWatch = watch(path.join(process.cwd(), "lib"), {recursive: true}, () => { dev.engineStale = true; });
export const engine = (): Engine => {
  const load = process.getBuiltinModule("node:module").createRequire(root);
  if (dev.engineStale) {
    dev.engineStale = false;
    for (const file of Object.keys(load.cache)) if (file.startsWith(process.cwd()) && !file.includes("node_modules")) delete load.cache[file];
  }
  return load("tsx/cjs/api").require(path.join(process.cwd(), "app/api/engine.ts"), root);
};
const outputDir = path.join(process.cwd(), "output");
// No dots, no slashes: a run name can never point outside output/.
export const runSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);
export const themeSchema = z.enum(themeNames as [ThemeName, ...ThemeName[]]);
export const targetSchema = z.object({run: runSchema, theme: themeSchema});
export const renderSchema = z.object({deck: deckSchema, theme: themeSchema, run: runSchema.optional()});

export const themeDir = (run: string, theme: ThemeName) => path.join(outputDir, run, theme);
export const deckFile = (run: string, theme: ThemeName) => path.join(themeDir(run, theme), "deck.json");
export function readDeck(run: string, theme: ThemeName): Deck {
  const file = deckFile(run, theme), where = path.relative(process.cwd(), file);
  if (!existsSync(file)) throw new HttpError("Diese Präsentation gibt es nicht.", 404);
  // deck.json may have been edited by hand: name the file and the place instead of passing on a bare parser or schema error.
  let json: unknown;
  try { json = JSON.parse(readFileSync(file, "utf8")); }
  catch (error) { throw new HttpError(`${where} ist kein gültiges JSON: ${(error as Error).message}. Die Datei im Texteditor korrigieren und die Präsentation neu laden.`, 422); }
  const parsed = deckSchema.safeParse(json, {error: de().localeError});
  if (!parsed.success) throw new HttpError(`${where} passt nicht zum Folienschema: ${parsed.error.issues.slice(0, 5).map(i => `${i.path.join(".") || "Deck"}: ${i.message}`).join("; ")}. Die Datei im Texteditor korrigieren und die Präsentation neu laden.`, 422);
  return parsed.data;
}
/** Generated images of a run (slide id → data URI); empty when image generation was off. */
export function readImages(run: string, theme: ThemeName): Record<string, string> {
  const file = path.join(themeDir(run, theme), "images.json");
  return existsSync(file) ? z.record(z.string(), z.string()).parse(JSON.parse(readFileSync(file, "utf8"))) : {};
}
/** Runs with at least one <theme>/deck.json, newest first. */
export function listRuns() {
  if (!existsSync(outputDir)) return [];
  return readdirSync(outputDir, {withFileTypes: true}).filter(d => d.isDirectory() && runSchema.safeParse(d.name).success)
    .map(d => ({name: d.name, themes: themeNames.filter(t => existsSync(deckFile(d.name, t))), created: statSync(path.join(outputDir, d.name)).birthtimeMs}))
    .filter(r => r.themes.length).sort((a, b) => b.created - a.created);
}

// Next hands route handlers request.url with the host "localhost" even when the browser used 127.0.0.1 (the address `npm run dev`
// prints), so requireLocal would reject same-origin POSTs. The guard therefore sees the URL the client really addressed (Host header).
function asAddressed(request: Request) {
  const url = new URL(request.url);
  url.host = request.headers.get("host") ?? url.host;
  return new Request(url, {method: request.method, headers: request.headers, body: request.body, duplex: "half"} as RequestInit);
}
export const guard = (request: Request) => requireLocal(asAddressed(request));
/** Local-only GET: validated query parameters. */
export function query<T>(request: Request, schema: z.ZodType<T>): T {
  guard(request);
  return schema.parse(Object.fromEntries(new URL(request.url).searchParams));
}
/** Local-only request with a size-limited, validated JSON body. */
export async function body<T>(request: Request, schema: z.ZodType<T>, limit = 2 * 1024 * 1024): Promise<T> {
  const text = await (await boundedRequest(asAddressed(request), limit)).text();
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new HttpError("Die Anfrage ist kein gültiges JSON."); }
  return schema.parse(json);
}

const generateSchema = z.object({input: z.string().trim().min(1).max(500_000), theme: z.union([z.literal("all"), themeSchema]), title: z.string().trim().max(120).default(""), instructions: z.string().trim().max(6000).default("")});
// The title is for the user's own organisation only: it names the run directory and never reaches the model. Without a title or when that name is taken, the timestamp does.
export function runName(title: string, taken: (name: string) => boolean = name => existsSync(path.join(outputDir, name))) {
  const stamp = new Date().toLocaleString("sv-SE").replace(" ", "_").replaceAll(":", "-");
  const slug = title.toLowerCase().replace(/[äöüß]/g, c => ({ä: "ae", ö: "oe", ü: "ue", ß: "ss"})[c]!).normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  return !slug ? stamp : taken(slug) ? `${slug}-${stamp}` : slug;
}
let busy = false;
const runLog = (runDir: string) => (event: string, data: Record<string, unknown> = {}) => appendFileSync(path.join(runDir, "pipeline.log"), JSON.stringify({time: new Date().toLocaleString("sv-SE"), event, ...data}) + "\n");
type Deps = {config?: Config; chat?: Chat}; // injectable for tests
/**
 * NDJSON response for a model job that takes minutes: {type:"heartbeat"} every 5 s (no proxy or browser timeout), whatever the job
 * sends, then {type:"result",…} or {type:"error",error}. One job at a time: a second one would make the server swap 20 GB models.
 */
function stream(request: Request, job: (send: (event: object) => void, signal: AbortSignal) => Promise<object>): Response {
  if (busy) throw new HttpError("Das Modell arbeitet gerade an einer anderen Aufgabe. Bitte warten oder abbrechen.", 429);
  busy = true;
  const abort = new AbortController(), signal = AbortSignal.any([request.signal, abort.signal]);
  return new Response(new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      const send = (event: object) => { if (!signal.aborted) { try { controller.enqueue(encoder.encode(JSON.stringify(event) + "\n")); } catch { abort.abort(); } } };
      const heartbeat = setInterval(() => send({type: "heartbeat"}), 5000);
      try { send({type: "result", ...await job(send, signal)}); }
      catch (error) { send({type: "error", error: error instanceof Error ? error.message : "Fehlgeschlagen."}); }
      finally {
        clearInterval(heartbeat); busy = false;
        try { controller.close(); } catch { /* Client already disconnected. */ }
      }
    },
    cancel() { abort.abort(); },
  }), {headers: {"Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Accel-Buffering": "no"}});
}

/** Runs the pipeline into output/<run>: {type:"progress",step,message} per RunEvent, then {type:"result",run,themes}. */
export async function generate(request: Request, deps: Deps = {}): Promise<Response> {
  const {input, theme, title, instructions} = await body(request, generateSchema);
  return stream(request, async (send, signal) => {
    const {loadConfig, llmChat, runPipeline, unloadModels} = engine(), config = deps.config ?? loadConfig();
    const run = runName(title), runDir = path.join(outputDir, run);
    mkdirSync(runDir, {recursive: true});
    const log = runLog(runDir); // same log as the CLI (scripts/generate.ts): every model call with its full answer
    const results = await runPipeline({
      input, instructions, runDir, config, themes: theme === "all" ? themeNames : [theme], chat: deps.chat ?? llmChat(config, log, signal), freeMemory: deps.chat ? undefined : () => unloadModels(config.llm.base_url),
      // Throwing here stops a cancelled run at its next step, also between model calls.
      onEvent: e => { signal.throwIfAborted(); log("event", e); send({type: "progress", ...e}); },
    }).catch(error => {
      // The log is the only trace of a run whose browser tab is gone (a reload or a discarded tab cancels the run).
      log(request.signal.aborted ? "aborted" : "error", {message: request.signal.aborted ? "Verbindung zum Browser getrennt (Seite neu geladen oder Tab geschlossen)" : error instanceof Error ? error.message : String(error)});
      throw error;
    });
    return {run, themes: results.map(r => r.theme)};
  });
}

/** Questions to the user before a run: {type:"result",questions}. */
export async function clarify(request: Request, deps: Deps = {}): Promise<Response> {
  const {input, instructions} = await body(request, generateSchema.pick({input: true, instructions: true}));
  return stream(request, async (_send, signal) => {
    const e = engine(), config = deps.config ?? e.loadConfig();
    return {questions: await e.clarify(input, instructions, deps.chat ?? e.llmChat(config, undefined, signal), config)};
  });
}

const reviseSchema = targetSchema.extend({slide: slideSchema, message: z.string().trim().min(1).max(2000), issues: z.array(z.object({rule: z.string().max(40), element: z.string().max(200), message: z.string().max(600)})).max(30).default([])});
/** Correction chat: one slide rewritten to the user's wish, {type:"result",slide,warnings}. Nothing is saved; the editor shows the result. */
export async function revise(request: Request, deps: Deps = {}): Promise<Response> {
  const {run, theme, slide, message, issues} = await body(request, reviseSchema);
  readDeck(run, theme); // 404 for an unknown run
  return stream(request, async (_send, signal) => {
    const e = engine(), config = deps.config ?? e.loadConfig(), runDir = path.join(outputDir, run), kept = path.join(runDir, "00-input.md"), log = runLog(runDir);
    log("chat", {slide: slide.id, message});
    return e.revise(slide, message, existsSync(kept) ? readFileSync(kept, "utf8") : "", issues, deps.chat ?? e.llmChat(config, log, signal), config);
  });
}
