import { z } from "zod";
import type { Config, StepName } from "../config";
export type Log = (event: string, data?: Record<string, unknown>) => void;

// One chat call per pipeline step against llama-server (llama.cpp, OpenAI-compatible API). Server and models come from the
// environment (LLM_BASE_URL, LLM_MODEL), temperature, thinking and timeout from config.yaml.
export type ChatRequest = {system: string; user: string; schema?: object; images?: string[]};
export type Chat = (step: StepName, req: ChatRequest) => Promise<string>;

export function llmChat(config: Config, log: Log = () => {}, signal?: AbortSignal): Chat {
  const base = new URL(config.llm.base_url);
  // Raw data must not leave this machine.
  if (!["127.0.0.1", "localhost", "[::1]"].includes(base.hostname)) throw new Error("Der LLM-Server muss auf diesem Rechner laufen (LLM_BASE_URL).");
  const call = async (step: StepName, req: ChatRequest, think: boolean | string, retry = true): Promise<string> => {
    const s = config.steps[step], model = config.models[step], t0 = Date.now();
    // The context size is set on the server (ctx-size in the models preset), not per request.
    const body = {
      model, stream: true, temperature: s.temperature, max_tokens: s.max_tokens,
      chat_template_kwargs: {enable_thinking: think !== false}, reasoning_effort: typeof think === "string" ? think : undefined,
      response_format: req.schema && {type: "json_schema", json_schema: {name: step, schema: req.schema}},
      messages: [{role: "system", content: req.system}, {role: "user", content: req.images?.length
        ? [{type: "text", text: req.user}, ...req.images.map(png => ({type: "image_url", image_url: {url: `data:image/png;base64,${png}`}}))] : req.user}],
    };
    // The timeout is an idle timeout: local inference is slow but steady, so abort only when no token arrives.
    // Once the answer has begun, tokens come every second or two. A long silence then means the model is stuck: a straight quote
    // inside a text ends the JSON string, the grammar then allows only whitespace, and Ollama did not stream that whitespace
    // (measured: 713 s of silence up to max_tokens). After `stall_s` the partial answer goes back to structured() as a failed attempt.
    const idle = new AbortController(), stall_s = 60;
    let timer = setTimeout(() => idle.abort(), s.timeout_s * 1000), content = "", thinking = 0, reason = "", last = t0;
    log(`${step}.request`, {model, promptChars: req.system.length + req.user.length, images: req.images?.length ?? 0});
    try {
      const response = await fetch(new URL("/v1/chat/completions", base), {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, idle.signal]) : idle.signal, redirect: "error"});
      if (!response.ok || !response.body) throw new Error(`Der LLM-Server meldet HTTP ${response.status} für ${model}: ${(await response.text()).slice(0, 300)}`);
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      for (let pending = ""; ;) {
        const {done, value} = await reader.read();
        last = Date.now(); clearTimeout(timer); timer = setTimeout(() => idle.abort(), (content ? stall_s : s.timeout_s) * 1000);
        const lines = (pending + (value ?? "")).split("\n");
        pending = done ? "" : lines.pop() ?? "";
        for (const line of lines) {
          // Server-sent events: "data: {…}" per token, "data: [DONE]" at the end.
          const data = line.replace(/^data:/, "").trim();
          if (!data || data === "[DONE]" || line.startsWith(":")) continue;
          const chunk = JSON.parse(data), choice = chunk.choices?.[0];
          if (chunk.error) throw new Error(`Der LLM-Server meldet: ${String(chunk.error.message ?? JSON.stringify(chunk.error)).slice(0, 300)}`);
          content += choice?.delta?.content ?? "";
          thinking += (choice?.delta?.reasoning_content ?? "").length;
          reason = choice?.finish_reason ?? reason;
        }
        if (done) break;
      }
      log(`${step}.response`, {model, seconds: Math.round((Date.now() - t0) / 1000), contentChars: content.length, thinkingChars: thinking, doneReason: reason, dump: content});
      if (reason === "length") {
        // Thinking used up the budget before the answer was complete: answer once more without thinking instead of losing the run.
        if (think !== false) { log(`${step}.fallback`, {model, reason: "Token-Budget beim Nachdenken verbraucht, Wiederholung ohne Thinking"}); return call(step, req, false); }
        throw new Error(`${step}: Antwort am Token-Budget abgeschnitten (steps.${step}.max_tokens erhöhen).`);
      }
      return content;
    } catch (error) {
      if (idle.signal.aborted && content) {
        log(`${step}.stalled`, {model, seconds: Math.round((Date.now() - t0) / 1000), contentChars: content.length, thinkingChars: thinking, dump: content.slice(-500)});
        return content;
      }
      if (idle.signal.aborted) throw new Error(`${step}: ${model} hat ${s.timeout_s} s lang kein Token geliefert (steps.${step}.timeout_s).`);
      if (error instanceof TypeError) {
        // A dropped connection in the middle of a long answer must not cost a run of several hours: try once more.
        const cause = String((error.cause as Error | undefined)?.message ?? error.message);
        log(`${step}.connection`, {model, seconds: Math.round((Date.now() - t0) / 1000), quietSeconds: Math.round((Date.now() - last) / 1000), contentChars: content.length, thinkingChars: thinking, cause, retry, dump: content.slice(-500)});
        if (retry && !signal?.aborted) return call(step, req, think, false);
        throw new Error(`Der LLM-Server antwortet nicht unter ${base.origin} (${cause}). Läuft der Server?`);
      }
      throw error;
    } finally { clearTimeout(timer); }
  };
  return (step, req) => call(step, req, config.steps[step].think);
}

const quoteRule = "In allen Texten Anführungszeichen nur als „…“ schreiben, nie als gerades \" – das beendet den JSON-Text.";

/**
 * Structured output: the JSON Schema goes to the server as "response_format", the answer is validated here again
 * (schema + extra checks). On failure the errors go back to the model, up to `attempts` times.
 * A schema-valid answer that still fails the extra checks after the last attempt is returned with warnings.
 */
export async function structured<T>(chat: Chat, step: StepName, req: ChatRequest, schema: z.ZodType<T>, attempts: number, check: (value: T) => string[] = () => []): Promise<{value: T; warnings: string[]}> {
  // The server turns maxLength into a hard grammar limit and the model then stops mid-word ("… in Germany", "weichen desh").
  // So length limits are not sent; they are checked here and too-long texts go back to the model to be shortened.
  const format = JSON.parse(JSON.stringify(z.toJSONSchema(schema), (key, value) => key === "maxLength" ? undefined : value));
  let feedback = "", best: {value: T; warnings: string[]} | undefined, errors: string[] = [];
  for (let attempt = 1; attempt <= Math.max(1, attempts); attempt++) {
    const raw = await chat(step, {...req, system: `${req.system}\n\n${quoteRule}`, user: req.user + feedback, schema: format});
    try {
      const json = JSON.parse(raw.replace(/<think>[\s\S]*?<\/think>/g, "").trim().replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, ""));
      const parsed = schema.safeParse(json);
      if (parsed.success) {
        errors = check(parsed.data);
        if (!errors.length) return {value: parsed.data, warnings: []};
        best = {value: parsed.data, warnings: errors};
      } else errors = parsed.error.issues.map(i => {
        // The path counts from 0 ("slides.2" is the third slide) and the model reads it as nr: quote the text so it shortens the right one.
        const value = i.path.reduce<unknown>((o, k) => (o as Record<PropertyKey, unknown> | undefined)?.[k], json);
        const quote = typeof value === "string" ? ` („${value}“, ${[...value].length} Zeichen)` : "";
        return `${i.path.join(".") || "Antwort"}${quote}: ${i.code === "too_big" ? `zu lang, höchstens ${i.maximum} Zeichen bzw. Einträge. Kürzen, nicht abschneiden` : i.message}`;
      });
    } catch {
      // A stalled answer (see llmChat) ends mid-text, usually right after the straight quote that ended the string.
      errors = [!/^\s*\{/.test(raw) || /\}\s*$/.test(raw) ? "Die Antwort war kein gültiges JSON." : `Die Antwort brach mitten im Text ab, am Ende: „${raw.slice(-80)}“. Vermutlich ein gerades Anführungszeichen (") im Text. ${quoteRule}`];
    }
    // The end of a long answer matters more than its start: that is where it broke off.
    feedback = `\n\n## Korrektur nötig (Versuch ${attempt + 1})\nDeine letzte Antwort hatte diese Fehler:\n${errors.map(e => `- ${e}`).join("\n")}\n\nDeine letzte Antwort:\n${raw.length > 8000 ? `…${raw.slice(-8000)}` : raw}\n\nAntworte erneut vollständig und behebe genau diese Fehler.`;
  }
  if (best) return best;
  throw new Error(`${step}: nach ${attempts} Versuchen keine gültige Antwort. Letzte Fehler: ${errors.join("; ").slice(0, 600)}`);
}
