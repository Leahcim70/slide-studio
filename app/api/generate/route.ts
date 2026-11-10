import { briefingSchema } from "@/lib/schema";
import { boundedRequest, errorResponse, HttpError } from "@/lib/http";
import { readUploads } from "@/lib/uploads";
import { research } from "@/lib/research";
import { runAgent } from "@/lib/agent";
import { complete } from "@/lib/providers";
import { createLog } from "@/lib/log";
export const runtime = "nodejs";
let busy = false;
export async function POST(request: Request) {
  let acquired = false;
  try {
    if (busy) throw new HttpError("Ein Entwurf wird bereits erstellt. Bitte warten.", 429);
    busy = true; acquired = true;
    const input = await boundedRequest(request, 26 * 1024 * 1024);
    const form = await input.formData();
    const briefing = briefingSchema.parse({brief: form.get("brief"), model: form.get("model"), count: form.get("count"), research: form.get("research") === "true", query: form.get("query") || ""});
    const files = form.getAll("files");
    if (files.some(f => !(f instanceof File))) throw new HttpError("Ungültiger Datei-Upload.");
    const abort = new AbortController();
    const signal = AbortSignal.any([request.signal, abort.signal]);
    const log = createLog(), t0 = Date.now();
    log("generate.start", {model: briefing.model, count: briefing.count, briefChars: briefing.brief.length, research: briefing.research, query: briefing.query, files: (files as File[]).map(f => ({name: f.name, type: f.type, bytes: f.size})), dump: briefing.brief});
    signal.addEventListener("abort", () => log("generate.client_abort", {afterS: Math.round((Date.now() - t0) / 1000)}), {once: true});
    const stream = new ReadableStream({
      async start(controller) {
        const encoder = new TextEncoder();
        const send = (event: object) => { if (!signal.aborted) { try {controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));} catch {abort.abort();} } };
        let phase = "", lastTokenUpdate = 0;
        const progress = (message: string) => { phase = message; send({type: "progress", message}); };
        const tokenProgress = (count: number, thinking: boolean) => {
          if (Date.now() - lastTokenUpdate < 1000) return;
          lastTokenUpdate = Date.now();
          send({type: "progress", message: `${phase} ${count.toLocaleString("de-DE")} Tokens${thinking ? " (denkt nach)" : ""}`});
        };
        const heartbeat = setInterval(() => send({type: "heartbeat"}), 5000);
        try {
          progress("Briefing geprüft. Quelldateien werden vorbereitet …");
          const {evidence, warnings} = await readUploads(files as File[], progress);
          log("uploads.done", {evidence: evidence.map(e => ({id: e.id, title: e.title, chars: e.text.length})), warnings});
          signal.throwIfAborted();
          if (briefing.research) {
            progress("Websuche läuft. Suchauszüge werden gesammelt …");
            const results = await research(briefing.query, signal);
            log("research.done", {results: results.map(r => ({id: r.id, title: r.title}))});
            evidence.push(...results);
            warnings.push(results.length ? "Webquellen sind Suchauszüge. Originalseiten vor Verwendung prüfen." : "Die Websuche hat keine Treffer geliefert.");
          }
          signal.throwIfAborted();
          const {warnings: agentWarnings, ...result} = await runAgent(briefing, evidence, (model, messages) => complete(model, messages, {signal, maxTokens: 8000 + 1000 * briefing.count /* thinking alone took ~9.500 tokens for a 10-slide plan */, onTokens: tokenProgress, log}), progress, log);
          log("generate.result", {totalS: Math.round((Date.now() - t0) / 1000), slides: result.deck.slides.length, steps: result.steps});
          warnings.push(...agentWarnings);
          send({type: "result", ...result, sources: evidence.map(({text: _text, ...source}) => source), warnings});
        } catch (error) {
          log("generate.error", {totalS: Math.round((Date.now() - t0) / 1000), message: error instanceof Error ? error.message : String(error), stack: error instanceof Error ? error.stack?.split("\n").slice(0, 4).join(" | ") : undefined});
          send({type: "error", error: error instanceof Error ? error.message : "Erstellung fehlgeschlagen."});
        } finally {
          clearInterval(heartbeat); busy = false;
          try {controller.close();} catch { /* Client already disconnected. */ }
        }
      },
      cancel() {abort.abort();},
    });
    return new Response(stream, {headers: {"Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Accel-Buffering": "no"}});
  } catch (error) {if (acquired) busy = false; return errorResponse(error);}
}
