import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { deckSchema } from "@/lib/deck/schema";
import { errorResponse, HttpError } from "@/lib/http";
import { body, deckFile, query, readDeck, targetSchema, themeDir } from "../shared";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const {run, theme} = query(request, targetSchema), deck = readDeck(run, theme);
    const report = path.join(themeDir(run, theme), "qa-report.json");
    const issues = existsSync(report) ? JSON.parse(readFileSync(report, "utf8")).issues : [];
    return Response.json({deck, issues: Array.isArray(issues) ? issues : []});
  } catch (error) { return errorResponse(error); }
}
// Saves an edited deck. Only existing decks can be overwritten; new runs come from the generator.
export async function PUT(request: Request) {
  try {
    const {run, theme, deck} = await body(request, targetSchema.extend({deck: deckSchema}));
    if (!existsSync(deckFile(run, theme))) throw new HttpError("Diese Präsentation gibt es nicht.", 404);
    writeFileSync(deckFile(run, theme), JSON.stringify(deck, null, 2));
    return Response.json({ok: true});
  } catch (error) { return errorResponse(error); }
}
