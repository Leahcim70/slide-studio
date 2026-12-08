import { execFile, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import type { Config } from "./config";
import type { Deck, SlideType } from "./deck/schema";
import { getTheme, type ThemeName } from "./deck/theme";
import type { Issue } from "./qa";

// Optional generated images for title slides. Off by default; every failure ends in "no image", so the SVG illustration stays.
type ImageConfig = Config["images"];
export type ImageRequest = {prompt: string; width: number; height: number; seed: number};
/** The one interface the pipeline sees. Cached: the same request never reaches the provider twice. */
export type GenerateImage = (request: ImageRequest) => Promise<{path: string; hash: string}>;
/** A provider writes one PNG to `out`. Hashing and caching sit in front of it (createImageGenerator). */
export type ImageProvider = (request: ImageRequest, out: string) => Promise<void>;
export type ImageOptions = {provider?: ImageProvider; cacheDir?: string};

export const IMAGE_CACHE = path.join(process.cwd(), ".cache", "images");
export const MFLUX_BIN = path.join(process.cwd(), "tools", "mflux-venv", "bin");
export const MFLUX_MODELS: Record<ImageConfig["model"], {command: string; repo: string}> = {
  "flux2-klein-4b": {command: "mflux-generate-flux2", repo: "black-forest-labs/FLUX.2-klein-4B"},
  "z-image-turbo": {command: "mflux-generate-z-image-turbo", repo: "Tongyi-MAI/Z-Image-Turbo"},
};
// Weights are only ever downloaded by `npm run images:setup`; everywhere else Hugging Face access is switched off.
const offline = () => ({...process.env, HF_HUB_OFFLINE: "1"});

/** Runs a program without a shell; kills it after timeoutS seconds. */
export const run = (file: string, args: string[], timeoutS: number, env: NodeJS.ProcessEnv = process.env) => new Promise<string>((resolve, reject) =>
  execFile(file, args, {timeout: timeoutS * 1000, killSignal: "SIGKILL", env, maxBuffer: 64 << 20}, (error, stdout, stderr) => {
    if (!error) return resolve(stdout);
    reject(new Error(error.killed ? `Zeitüberschreitung nach ${timeoutS} s` : (stderr.trim().split("\n").at(-1) || error.message).slice(-300)));
  }));

/** True when the model's weights are complete in the local Hugging Face cache (asks mflux-check, never downloads). */
export const weightsReady = (model: ImageConfig["model"]) => {
  const check = path.join(MFLUX_BIN, "mflux-check");
  return existsSync(check) && spawnSync(check, ["model", MFLUX_MODELS[model].repo], {env: offline(), timeout: 60_000}).status === 0;
};

// mflux rounds sizes down to multiples of 16 (1080 is not one) and both models are tuned for about one megapixel.
// So the image is generated in exact 16:9 at up to 1280×720; the slide scales it with CSS (object-fit: cover) – that is the upscaling.
export const modelSize = (width: number, height: number): [number, number] => {
  const k = Math.max(1, Math.min(5, Math.floor(width / 256), Math.floor(height / 144)));
  return [256 * k, 144 * k];
};

export const mfluxProvider = (cfg: ImageConfig): ImageProvider => async (request, out) => {
  const bin = path.join(MFLUX_BIN, MFLUX_MODELS[cfg.model].command);
  if (!existsSync(bin)) throw new Error("mflux ist nicht installiert (npm run images:setup)");
  if (!weightsReady(cfg.model)) throw new Error(`Die Modellgewichte für ${cfg.model} fehlen (npm run images:setup)`);
  const [width, height] = modelSize(request.width, request.height);
  await run(bin, ["--model", cfg.model, "--prompt", request.prompt, "--seed", String(request.seed), "--steps", String(cfg.steps),
    ...(cfg.quantize ? ["--quantize", String(cfg.quantize)] : []), "--width", String(width), "--height", String(height), "--output", out], cfg.timeout_s, offline());
  // mflux exits with 0 when it stops early (e.g. battery limit), so the file is the proof.
  if (!existsSync(out)) throw new Error("mflux hat kein Bild geschrieben");
};
const unavailable = (message: string) => (): ImageProvider => async () => { throw new Error(message); };
const providers: Record<ImageConfig["provider"], (cfg: ImageConfig) => ImageProvider> = {
  mflux: mfluxProvider,
  // Stub: switch here once Ollama serves image models over its API.
  ollama: unavailable("Der Bild-Provider „ollama“ wird noch nicht unterstützt"),
  none: unavailable("Kein Bild-Provider eingestellt (images.provider: none)"),
};

export const imageHash = (request: ImageRequest, cfg: Pick<ImageConfig, "model" | "steps" | "quantize">) =>
  createHash("sha256").update(JSON.stringify([request.prompt, cfg.model, request.seed, request.width, request.height, cfg.steps, cfg.quantize])).digest("hex").slice(0, 32);

export function createImageGenerator(cfg: ImageConfig, opts: ImageOptions = {}): GenerateImage {
  const dir = opts.cacheDir ?? IMAGE_CACHE, provider = opts.provider ?? providers[cfg.provider](cfg);
  return async request => {
    const hash = imageHash(request, cfg), file = path.join(dir, `${hash}.png`);
    if (!existsSync(file)) {
      // Written under a temporary name first: a killed run must not leave a half-written cache entry.
      const tmp = path.join(dir, `${hash}.tmp.png`);
      mkdirSync(dir, {recursive: true});
      rmSync(tmp, {force: true});
      await provider(request, tmp);
      renameSync(tmp, file);
    }
    return {path: file, hash};
  };
}

// The image model draws whatever looks like copy: a title sentence or a hex code in the prompt came back as garbled lettering.
// So colours go in as words and the slide's statement as its nouns only.
export const colourName = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d < 0.12) return l < 0.25 ? "Schwarz" : l > 0.8 ? "Weiß" : "Grau";
  const h = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  const name = h < 20 || h >= 340 ? "Rot" : h < 45 ? "Orange" : h < 70 ? "Gelb" : h < 165 ? "Grün" : h < 200 ? "Türkis" : h < 255 ? "Blau" : h < 290 ? "Violett" : "Magenta";
  return l < 0.25 ? `sehr dunkles ${name}` : l > 0.8 ? `sehr helles ${name}` : name;
};

/** Prompt from the nouns of the slide's title and the theme colours. The German phrase is mandatory. */
export function imagePrompt(slide: {title: string}, themeName: ThemeName) {
  const t = getTheme(themeName), colours = [...new Set([t.bg, t.accent, ...t.cat].map(colourName))].join(", ");
  // ponytail: nouns = capitalised words after the first one (German); a noun in first position is missed.
  const nouns = [...new Set(slide.title.split(/[^\p{L}-]+/u).slice(1).filter(w => /^\p{Lu}/u.test(w)))].join(", ");
  const style = parseInt(t.bg.slice(1, 3), 16) < 128 ? "Dunkler Hintergrund, leuchtende geometrische Formen" : "Heller Hintergrund, ruhige flächige Formen";
  return `Abstrakte Illustration${nouns ? ` zu den Begriffen ${nouns}` : ""}. ${style}, abstrakt, keine Personen, kein Text, keine Schrift, keine Logos, Farbpalette ${colours}.`;
}

// Slide types that get a generated image. Chapter slides belong here once such a type exists.
const IMAGE_SLIDES: SlideType[] = ["title"];

/** Data URIs by slide id for renderSlides(). Never throws: a slide without an image keeps its SVG illustration and gets a warning. */
export async function generateDeckImages(deck: Deck, themeName: ThemeName, config: Config, opts: ImageOptions = {}): Promise<{images: Record<string, string>; warnings: Issue[]}> {
  const images: Record<string, string> = {}, warnings: Issue[] = [];
  if (!config.images.enabled) return {images, warnings};
  const {size: [width, height], seed} = config.images;
  // One after the other: the model needs the memory for itself.
  for (const slide of deck.slides.filter(s => IMAGE_SLIDES.includes(s.type))) {
    try {
      const prompt = imagePrompt(slide, themeName);
      const {path: file} = await createImageGenerator(config.images, opts)({prompt, width, height, seed});
      images[slide.id] = `data:image/png;base64,${readFileSync(file).toString("base64")}`;
    } catch (error) {
      warnings.push({slideId: slide.id, rule: "image", element: "illustration", by: "images",
        message: `Kein Bild erzeugt, die SVG-Illustration bleibt: ${error instanceof Error ? error.message : String(error)}`});
    }
  }
  return {images, warnings};
}

/** Unloads every model llama-server has in memory so the image model gets the RAM. Failures are ignored. */
export async function unloadModels(baseUrl: string) {
  try {
    const {data = []} = await (await fetch(`${baseUrl}/v1/models`, {signal: AbortSignal.timeout(5_000)})).json() as {data?: {id: string; status?: {value: string}}[]};
    await Promise.all(data.filter(m => m.status?.value !== "unloaded").map(m => fetch(`${baseUrl}/models/unload`, {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify({model: m.id}), signal: AbortSignal.timeout(30_000)}).catch(() => {})));
  } catch { /* server not running: nothing to unload */ }
}
