// The deck engine as the /api routes use it. This file is NOT bundled by Next: lib/deck/render.tsx imports
// react-dom/server, which Next rejects in route handler bundles (Turbopack and webpack alike). shared.ts loads
// this module at runtime through tsx, exactly like the npm scripts run the same libraries.
export { loadConfig } from "../../lib/config";
export { renderPlayer } from "../../lib/deck/player";
export { renderDocument, renderSlides, styles } from "../../lib/deck/render";
export { exportPdf, exportPptx } from "../../lib/export";
export { ollamaChat } from "../../lib/pipeline/llm";
export { runPipeline } from "../../lib/pipeline/run";
export { clarify, revise } from "../../lib/pipeline/steps";
export { unloadModels } from "../../lib/images";
export { lint, withPage } from "../../lib/qa";
