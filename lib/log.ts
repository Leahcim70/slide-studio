import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

// PoC diagnostics: every generation gets an id; lines go to the server terminal and outputs/logs/generation.log.
// A string `dump` field is written to its own file (brief, thinking, raw model output) and replaced by the file name.
export type Log = (event: string, data?: Record<string, unknown>) => void;
const dir = path.join(process.cwd(), "outputs", "logs");

// Local time ("sv-SE" = YYYY-MM-DD HH:MM:SS) so lines match Ollama's server.log.
const localTime = () => new Date().toLocaleString("sv-SE");

export function createLog(id = localTime().replace(" ", "_").replaceAll(":", "-")): Log {
  let files = 0;
  return (event, data = {}) => {
    if (process.env.NODE_TEST_CONTEXT) return; // keep test runs out of the diagnostics
    const {dump, ...rest} = data;
    try {
      mkdirSync(dir, {recursive: true});
      if (typeof dump === "string") {
        const file = `${id}-${++files}-${event}.txt`;
        writeFileSync(path.join(dir, file), dump);
        rest.file = `outputs/logs/${file}`;
      }
      const line = `${localTime()} [${id}] ${event} ${JSON.stringify(rest)}`;
      console.log(line);
      appendFileSync(path.join(dir, "generation.log"), line + "\n");
    } catch (error) { console.error("Logging fehlgeschlagen:", error); }
  };
}
