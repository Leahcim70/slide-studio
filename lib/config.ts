import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { themeNames, type ThemeName } from "./deck/theme";

// config.yaml → validated settings. Every value has a default, so a missing file or key still works.
// think: true/false, or a reasoning effort the model supports (low | medium | high | xhigh).
// The context size is not set here: llama-server takes it from its models preset (ctx-size).
const step = (temperature: number, think: boolean | string, retries: number, max_tokens: number) => z.object({
  temperature: z.number().min(0).max(2).default(temperature), think: z.union([z.boolean(), z.string()]).default(think),
  timeout_s: z.number().positive().default(600), retries: z.number().int().min(0).max(5).default(retries), max_tokens: z.number().int().default(max_tokens),
}).prefault({});
export const IMAGE_MODELS = ["flux2-klein-4b", "z-image-turbo"] as const; // Apache 2.0 only

export const configSchema = z.object({
  theme: z.enum(themeNames as [ThemeName, ...ThemeName[]]).default("dark-tech"),
  llm: z.object({base_url: z.string().default("http://127.0.0.1:8080")}).prefault({}), // llama-server; LLM_BASE_URL overrides
  models: z.object({
    storyline: z.string().default("qwen4"), art_director: z.string().default("qwen4"),
    spec: z.string().default("nemotron-3.5-lightning-30b"), fix: z.string().default("nemotron-3.5-lightning-30b"),
    vision_qa: z.string().default("qwen4"),
    clarify: z.string().default("qwen4"),
    review: z.string().default("qwen4"), // LLM_MODEL_REVIEW: a second model sees what the author model does not
  }).prefault({}),
  steps: z.object({
    // Tuned for quality, not speed: thinking on, budgets large enough for the models to finish (see config.yaml).
    storyline: step(0.7, true, 2, 24000), art_director: step(0.7, true, 2, 24000),
    spec: step(0.2, true, 3, 20000), fix: step(0.2, true, 3, 20000), vision_qa: step(0, false, 1, 1500),
    clarify: step(0.2, false, 1, 1500), review: step(0.2, true, 2, 12000),
  }).prefault({}),
  qa: z.object({review: z.boolean().default(true), vision: z.boolean().default(true), fix_rounds: z.number().int().min(0).max(5).default(2), max_words: z.number().int().positive().default(40)}).prefault({}),
  images: z.object({
    enabled: z.boolean().default(false), provider: z.enum(["none", "mflux", "ollama"]).default("mflux"),
    model: z.enum(IMAGE_MODELS).default("flux2-klein-4b"), quantize: z.number().int().default(4), steps: z.number().int().positive().default(4),
    size: z.tuple([z.number().int().positive(), z.number().int().positive()]).default([1920, 1080]),
    seed: z.number().int().default(42), timeout_s: z.number().positive().default(300),
  }).prefault({}),
});
export type Config = z.infer<typeof configSchema>;
export type StepName = keyof Config["steps"];

const STEPS = ["storyline", "art_director", "spec", "fix", "vision_qa", "clarify", "review"] as const;

/**
 * The environment wins over config.yaml: LLM_BASE_URL is the server, LLM_MODEL the model for every step,
 * LLM_MODEL_<STEP> (e.g. LLM_MODEL_VISION_QA) the model for one step.
 */
export function loadConfig(file = path.join(process.cwd(), "config.yaml"), env: Record<string, string | undefined> = process.env): Config {
  const raw = (existsSync(file) ? parse(readFileSync(file, "utf8")) : undefined) ?? {};
  if (env.LLM_BASE_URL) raw.llm = {...raw.llm, base_url: env.LLM_BASE_URL};
  for (const s of STEPS) {
    const model = env[`LLM_MODEL_${s.toUpperCase()}`] || env.LLM_MODEL;
    if (model) raw.models = {...raw.models, [s]: model};
  }
  return configSchema.parse(raw);
}
