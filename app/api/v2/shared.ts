import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { Config } from "@/lib/config";
import { deckSchema, type Deck } from "@/lib/deck/schema";
import { themeNames, type ThemeName } from "@/lib/deck/theme";
import { boundedRequest, HttpError, requireLocal } from "@/lib/http";
import type { Chat } from "@/lib/pipeline/llm";

// Shared by the /api/v2 routes: where runs live, how names are validated, and the generation stream.
// Renderer, QA, exports and pipeline (see engine.ts) are loaded unbundled: a plain Node require through tsx, resolved from the project root.
// process.getBuiltinModule keeps createRequire out of the bundlers' sight (webpack tries to rewrite an imported createRequire and breaks it).
type Engine = typeof import("./engine");
const root = path.join(process.cwd(), "package.json");
export const engine = (): Engine => process.getBuiltinModule("node:module").createRequire(root)("tsx/cjs/api").require(path.join(process.cwd(), "app/api/v2/engine.ts"), root);
const outputDir = path.join(process.cwd(), "output");
// No dots, no slashes: a run name can never point outside output/.
export const runSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);
export const themeSchema = z.enum(themeNames as [ThemeName, ...ThemeName[]]);
export const targetSchema = z.object({run: runSchema, theme: themeSchema});
export const renderSchema = z.object({deck: deckSchema, theme: themeSchema, run: runSchema.optional()});

export const themeDir = (run: string, theme: ThemeName) => path.join(outputDir, run, theme);
export const deckFile = (run: string, theme: ThemeName) => path.join(themeDir(run, theme), "deck.json");
export function readDeck(run: string, theme: ThemeName): Deck {
  if (!existsSync(deckFile(run, theme))) throw new HttpError("Diese Präsentation gibt es nicht.", 404);
  return deckSchema.parse(JSON.parse(readFileSync(deckFile(run, theme), "utf8")));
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

const generateSchema = z.object({input: z.string().trim().min(1).max(500_000), theme: z.union([z.literal("all"), themeSchema]), title: z.string().trim().max(120).default("")});
// The title names the run directory; without a title or when that name is taken, the timestamp does.
export function runName(title: string, taken: (name: string) => boolean = name => existsSync(path.join(outputDir, name))) {
  const stamp = new Date().toLocaleString("sv-SE").replace(" ", "_").replaceAll(":", "-");
  const slug = title.toLowerCase().replace(/[äöüß]/g, c => ({ä: "ae", ö: "oe", ü: "ue", ß: "ss"})[c]!).normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  return !slug ? stamp : taken(slug) ? `${slug}-${stamp}` : slug;
}
let busy = false;
/**
 * Runs the pipeline into output/<timestamp> and streams NDJSON: {type:"progress",step,message} per RunEvent,
 * {type:"heartbeat"} every 5 s, then {type:"result",run,themes} or {type:"error",error}. config and chat are injectable for tests.
 */
export async function generate(request: Request, deps: {config?: Config; chat?: Chat} = {}): Promise<Response> {
  if (busy) throw new HttpError("Es wird bereits eine Präsentation erstellt. Bitte warten oder abbrechen.", 429);
  busy = true;
  try {
    const {input: raw, theme, title} = await body(request, generateSchema);
    // The title goes to the model as the heading of the raw data: it sets the topic, the slide titles stay statements.
    const input = title ? `# ${title}\n\n${raw}` : raw;
    const {loadConfig, ollamaChat, runPipeline, unloadModels} = engine(), config = deps.config ?? loadConfig();
    const run = runName(title), runDir = path.join(outputDir, run);
    const abort = new AbortController(), signal = AbortSignal.any([request.signal, abort.signal]);
    const stream = new ReadableStream({
      async start(controller) {
        const encoder = new TextEncoder();
        const send = (event: object) => { if (!signal.aborted) { try { controller.enqueue(encoder.encode(JSON.stringify(event) + "\n")); } catch { abort.abort(); } } };
        const heartbeat = setInterval(() => send({type: "heartbeat"}), 5000);
        try {
          mkdirSync(runDir, {recursive: true});
          // Same log as the CLI (scripts/generate.ts): every model call with its full answer.
          const log = (event: string, data: Record<string, unknown> = {}) => appendFileSync(path.join(runDir, "pipeline.log"), JSON.stringify({time: new Date().toLocaleString("sv-SE"), event, ...data}) + "\n");
          const results = await runPipeline({
            input, runDir, config, themes: theme === "all" ? themeNames : [theme], chat: deps.chat ?? ollamaChat(config, log, signal), freeMemory: deps.chat ? undefined : () => unloadModels(config.ollama.base_url),
            // Throwing here stops a cancelled run at its next step, also between model calls.
            onEvent: e => { signal.throwIfAborted(); log("event", e); send({type: "progress", ...e}); },
          });
          send({type: "result", run, themes: results.map(r => r.theme)});
        } catch (error) {
          send({type: "error", error: error instanceof Error ? error.message : "Erstellung fehlgeschlagen."});
        } finally {
          clearInterval(heartbeat); busy = false;
          try { controller.close(); } catch { /* Client already disconnected. */ }
        }
      },
      cancel() { abort.abort(); },
    });
    return new Response(stream, {headers: {"Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Accel-Buffering": "no"}});
  } catch (error) { busy = false; throw error; }
}
