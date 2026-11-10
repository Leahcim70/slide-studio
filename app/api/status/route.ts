import { localModels, providerConfig } from "@/lib/providers";
import { requireLocal, errorResponse } from "@/lib/http";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    requireLocal(request);
    const models = await localModels().catch(() => null);
    return Response.json({online: models !== null, models: models || [], defaultModel: providerConfig().model, research: Boolean(process.env.BRAVE_SEARCH_API_KEY)});
  } catch (error) { return errorResponse(error); }
}
