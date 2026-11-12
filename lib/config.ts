import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { themeNames, type ThemeName } from "./deck/theme";

// config.yaml → validated settings. Every value has a default, so a missing file or key still works.
// think: true/false, or a level the model supports (qwen: low | medium | xhigh).
const step = (temperature: number, think: boolean | string, retries: number, num_ctx: number, max_tokens: number) => z.object({
  temperature: z.number().min(0).max(2).default(temperature), think: z.union([z.boolean(), z.string()]).default(think),
  timeout_s: z.number().positive().default(600), retries: z.number().int().min(0).max(5).default(retries),
  keep_alive: z.union([z.string(), z.number()]).default("30m"), num_ctx: z.number().int().default(num_ctx), max_tokens: z.number().int().default(max_tokens),
}).prefault({});
export const IMAGE_MODELS = ["flux2-klein-4b", "z-image-turbo"] as const; // Apache 2.0 only

export const configSchema = z.object({
  theme: z.enum(themeNames as [ThemeName, ...ThemeName[]]).default("dark-tech"),
  ollama: z.object({base_url: z.string().default("http://127.0.0.1:11434")}).prefault({}),
  models: z.object({
    storyline: z.string().default("qwen3.8:27b-mlx"), art_director: z.string().default("qwen3.8:27b-mlx"),
    spec: z.string().default("nemotron-3.5-lightning:30b-mlx"), fix: z.string().default("nemotron-3.5-lightning:30b-mlx"),
    vision_qa: z.string().default("qwen3.8:27b-mlx"),
    clarify: z.string().default("qwen3.8:27b-mlx"), // same model as storyline: it is loaded next anyway
  }).prefault({}),
  steps: z.object({
    // Tuned for quality, not speed: thinking on, budgets large enough for the models to finish (see config.yaml).
    storyline: step(0.7, true, 2, 40960, 24000), art_director: step(0.7, true, 2, 40960, 24000),
    spec: step(0.2, true, 3, 32768, 20000), fix: step(0.2, true, 3, 32768, 20000), vision_qa: step(0, false, 1, 8192, 1500),
    clarify: step(0.2, false, 1, 16384, 1500),
  }).prefault({}),
  qa: z.object({vision: z.boolean().default(true), fix_rounds: z.number().int().min(0).max(5).default(2), max_words: z.number().int().positive().default(40)}).prefault({}),
  images: z.object({
    enabled: z.boolean().default(false), provider: z.enum(["none", "mflux", "ollama"]).default("mflux"),
    model: z.enum(IMAGE_MODELS).default("flux2-klein-4b"), quantize: z.number().int().default(4), steps: z.number().int().positive().default(4),
    size: z.tuple([z.number().int().positive(), z.number().int().positive()]).default([1920, 1080]),
    seed: z.number().int().default(42), timeout_s: z.number().positive().default(300),
  }).prefault({}),
});
export type Config = z.infer<typeof configSchema>;
export type StepName = keyof Config["steps"];

export function loadConfig(file = path.join(process.cwd(), "config.yaml")): Config {
  return configSchema.parse(existsSync(file) ? parse(readFileSync(file, "utf8")) ?? {} : {});
}
