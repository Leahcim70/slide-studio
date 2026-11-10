import { z } from "zod";
import { deckSchema } from "./schema";
import type { Log } from "./log";

export function providerConfig() {
  const base = new URL(process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434");
  if (!["127.0.0.1", "localhost", "[::1]"].includes(base.hostname) || !["http:", "https:"].includes(base.protocol)) throw new Error("Ollama muss auf diesem Mac laufen.");
  return {base: base.origin, model: process.env.OLLAMA_MODEL || "llama3.2:3b"};
}
export type LocalModel = {name: string; runner: string};
export async function localModels(): Promise<LocalModel[]> {
  const {base} = providerConfig();
  const response = await fetch(`${base}/api/tags`, {signal: AbortSignal.timeout(5000), redirect: "error"});
  if (!response.ok) throw new Error("Ollama ist nicht erreichbar.");
  const data = await response.json();
  return (data.models ?? []).filter((m: {remote_host?: string; name: string; capabilities?: string[]}) => !m.remote_host && !m.name.includes("cloud") && (!m.capabilities || m.capabilities.includes("completion"))).map((m: {name: string; details?: {runner?: string}}) => ({name: m.name, runner: m.details?.runner || "lokal"}));
}
// Local inference is slow but steady: abort only when Ollama goes silent, not after a fixed total.
// The total is bounded by maxTokens (num_predict) instead.
const IDLE_MS = 180_000;
export type CompleteOptions = {signal?: AbortSignal; maxTokens?: number; onTokens?: (count: number, thinking: boolean) => void; log?: Log};
export async function complete(model: string, messages: {role: string; content: string}[], {signal, maxTokens = 6500, onTokens, log = () => {}}: CompleteOptions = {}) {
  const {base} = providerConfig();
  // Ollama cloud aliases would send private material off this Mac.
  if (!(await localModels()).some(m => m.name === model)) throw new Error("Bitte ein installiertes lokales Ollama-Textmodell auswählen.");
  // 40k: prompt + up to ~13k output, plus the first answer again during the repair pass.
  const options = {temperature: 0.3, num_ctx: 40960, num_predict: maxTokens};
  const body = {model, messages, stream: true, format: z.toJSONSchema(deckSchema), options};
  const idle = new AbortController();
  let timer = setTimeout(() => idle.abort(), IDLE_MS);
  let content = "", thinking = "", tokens = 0;
  const t0 = Date.now(); let lastChunk = t0, firstContentAt = 0;
  const secs = (ms: number) => Math.round(ms / 100) / 10;
  const tail = () => (content || thinking).slice(-200);
  log("ollama.request", {model, ...options, messages: messages.length, promptChars: messages.reduce((n, m) => n + m.content.length, 0)});
  const watch = setInterval(() => {
    const silent = Date.now() - lastChunk;
    log(silent > 15_000 ? "ollama.silent" : "ollama.progress", {elapsedS: secs(Date.now() - t0), silentS: secs(silent), chunks: tokens, thinkingChars: thinking.length, contentChars: content.length, chunksPerS: tokens ? Math.round(tokens / secs(Date.now() - t0) * 10) / 10 : 0, tail: tail()});
  }, 30_000);
  try {
    const response = await fetch(`${base}/api/chat`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, idle.signal]) : idle.signal, redirect: "error"});
    log("ollama.response", {status: response.status, afterS: secs(Date.now() - t0)});
    if (!response.ok || !response.body) throw new Error(`Ollama meldet HTTP ${response.status}. Modellnamen und Serverprotokoll prüfen.`);
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let pending = "";
    for (;;) {
      const {done, value} = await reader.read();
      clearTimeout(timer); timer = setTimeout(() => idle.abort(), IDLE_MS);
      const lines = (pending + (value ?? "")).split("\n");
      pending = done ? "" : lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        const chunk = JSON.parse(line);
        const now = Date.now();
        if (now - lastChunk > 15_000) log("ollama.gap", {gapS: secs(now - lastChunk), atS: secs(now - t0), chunks: tokens, tailBeforeGap: tail(), chunkAfterGap: JSON.stringify(chunk.message ?? chunk).slice(0, 200)});
        if (!tokens) log("ollama.first_chunk", {afterS: secs(now - t0), thinking: !chunk.message?.content});
        lastChunk = now;
        if (chunk.error) throw new Error(`Ollama meldet: ${String(chunk.error).slice(0, 300)}`);
        content += chunk.message?.content ?? "";
        thinking += chunk.message?.thinking ?? "";
        if (chunk.message?.content && !firstContentAt) { firstContentAt = now; log("ollama.first_content", {afterS: secs(now - t0), thinkingChars: thinking.length}); }
        if (content.length > 100000) throw new Error("Das Modell hat keine gültige Textantwort geliefert.");
        if (chunk.done) {
          const ns = (v?: number) => v ? Math.round(v / 1e8) / 10 : null;
          log("ollama.done", {doneReason: chunk.done_reason, evalCount: chunk.eval_count, promptEvalCount: chunk.prompt_eval_count, loadS: ns(chunk.load_duration), promptEvalS: ns(chunk.prompt_eval_duration), evalS: ns(chunk.eval_duration), tokPerS: chunk.eval_count && chunk.eval_duration ? Math.round(chunk.eval_count / chunk.eval_duration * 1e10) / 10 : null, totalS: secs(now - t0), chunks: tokens, thinkingChars: thinking.length, contentChars: content.length});
          if (chunk.done_reason === "length") log("ollama.truncated", {maxTokens, hint: "Antwort am Token-Budget abgeschnitten; JSON vermutlich unvollständig."});
        } else onTokens?.(++tokens, !chunk.message?.content);
      }
      if (done) return content;
    }
  } catch (error) {
    const reason = signal?.aborted ? "client_abort" : idle.signal.aborted ? "idle_timeout" : error instanceof TypeError ? "network" : "error";
    log("ollama.failed", {reason, message: error instanceof Error ? error.message : String(error), elapsedS: secs(Date.now() - t0), silentS: secs(Date.now() - lastChunk), chunks: tokens, tail: tail()});
    if (signal?.aborted) throw error;
    if (idle.signal.aborted) throw new Error(`Ollama hat ${IDLE_MS / 60000} Minuten lang kein neues Token geliefert. Server, Modell und freien Speicher prüfen.`);
    if (error instanceof TypeError) throw new Error("Ollama antwortet nicht. Server, Modell und verfügbaren Speicher prüfen.");
    throw error;
  } finally {
    clearTimeout(timer); clearInterval(watch);
    if (thinking || content) log("ollama.output", {dump: `### thinking (${thinking.length} Zeichen)\n${thinking}\n\n### content (${content.length} Zeichen)\n${content}`});
  }
}
