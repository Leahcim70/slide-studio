import { errorResponse } from "@/lib/http";
import { body, engine, renderSchema } from "../shared";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    const {deck, theme} = await body(request, renderSchema);
    const {lint, loadConfig, renderDocument, withPage} = engine();
    const issues = await withPage(renderDocument(deck, theme), page => lint(page, deck, loadConfig().qa.max_words));
    return Response.json(issues.map(issue => ({...issue, by: "lint"})));
  } catch (error) { return errorResponse(error); }
}
