import { errorResponse } from "@/lib/http";
import { guard, listRuns } from "../shared";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try { guard(request); return Response.json({runs: listRuns()}); }
  catch (error) { return errorResponse(error); }
}
