import { errorResponse, requireLocal } from "@/lib/http";
import { listRuns } from "../shared";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try { requireLocal(request); return Response.json({runs: listRuns()}); }
  catch (error) { return errorResponse(error); }
}
