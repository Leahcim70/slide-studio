// Sets up optional image generation: venv, mflux and the weights of the model in config.yaml.
// npm run images:setup            → install if needed, then download the weights (many GB)
// npm run images:setup -- --check → only report the status, nothing is installed or downloaded
// This is the only place that downloads weights; presentation runs work offline (HF_HUB_OFFLINE=1).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { IMAGE_MODELS, loadConfig } from "../lib/config";
import { IMAGE_CACHE, MFLUX_BIN, MFLUX_MODELS, modelSize, weightsReady } from "../lib/images";

const venv = path.dirname(MFLUX_BIN), python = path.join(MFLUX_BIN, "python");
const downloadGb = {"flux2-klein-4b": 16, "z-image-turbo": 33}; // files mflux fetches from Hugging Face, as of 2026-11
const sh = (file: string, args: string[]) => {
  const status = spawnSync(file, args, {stdio: "inherit"}).status;
  if (status !== 0) throw new Error(`${path.basename(file)} ${args[0]} ist fehlgeschlagen (Exit-Code ${status}).`);
};
const out = (file: string, args: string[]) => spawnSync(file, args, {encoding: "utf8"}).stdout?.trim() ?? "";

async function main() {
  const check = process.argv.includes("--check"), {images} = loadConfig();
  if (!existsSync(python) && !check) {
    const uv = existsSync("/opt/homebrew/bin/uv") ? "/opt/homebrew/bin/uv" : "uv";
    sh(uv, ["venv", "--python", "3.12", venv]);
    sh(uv, ["pip", "install", "--python", python, "-r", path.join("tools", "mflux-requirements.txt")]);
  }
  const version = existsSync(python) ? out(python, ["-c", "import importlib.metadata as m; print(m.version('mflux'))"]) : "";
  console.log(`venv:    ${existsSync(python) ? venv : "fehlt"}`);
  console.log(`mflux:   ${version || "nicht installiert"}`);
  for (const model of IMAGE_MODELS) {
    const bin = path.join(MFLUX_BIN, MFLUX_MODELS[model].command);
    const supported = existsSync(bin) && out(bin, ["--help"]).includes(model);
    console.log(`modell:  ${model} – ${supported ? `unterstützt (${MFLUX_MODELS[model].command})` : "von diesem mflux nicht unterstützt"}, Gewichte ${weightsReady(model) ? "vorhanden" : `fehlen (Download etwa ${downloadGb[model]} GB)`}${model === images.model ? "  ← config.yaml" : ""}`);
  }
  if (check) return;
  if (!version) throw new Error("mflux ließ sich nicht installieren.");
  if (weightsReady(images.model)) return console.log(`Die Gewichte für ${images.model} sind bereits vorhanden.`);

  // mflux has no plain download command (mflux-save would write a second, quantized copy), so one tiny generation fetches the weights.
  console.log(`Lade die Gewichte für ${images.model} (etwa ${downloadGb[images.model]} GB) in den Hugging-Face-Cache …`);
  const probe = path.join(IMAGE_CACHE, "setup-probe.png"), [width, height] = modelSize(256, 144);
  mkdirSync(IMAGE_CACHE, {recursive: true});
  rmSync(probe, {force: true});
  sh(path.join(MFLUX_BIN, MFLUX_MODELS[images.model].command), ["--model", images.model, "--prompt", "abstract geometric shapes", "--seed", String(images.seed), "--steps", "1",
    ...(images.quantize ? ["--quantize", String(images.quantize)] : []), "--width", String(width), "--height", String(height), "--output", probe]);
  rmSync(probe, {force: true});
  if (!weightsReady(images.model)) throw new Error(`Die Gewichte für ${images.model} sind nach dem Download nicht vollständig.`);
  console.log(`Fertig. Bilder einschalten mit images.enabled: true in config.yaml.`);
}
main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
