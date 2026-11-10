import type { Evidence } from "./schema";
export async function research(query: string, signal?: AbortSignal): Promise<Evidence[]> {
  const key = process.env.BRAVE_SEARCH_API_KEY;
  if (!key) throw new Error("Für Webrecherche fehlt BRAVE_SEARCH_API_KEY in .env.local.");
  const url = new URL("https://api.search.brave.com/res/v1/web/search");
  url.searchParams.set("q", query); url.searchParams.set("count", "5"); url.searchParams.set("search_lang", "de");
  const response = await fetch(url, {headers: {"X-Subscription-Token": key, Accept: "application/json"}, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000), redirect: "error"});
  if (!response.ok) throw new Error(`Websuche fehlgeschlagen (HTTP ${response.status}). API-Schlüssel und Kontingent prüfen.`);
  const data = await response.json();
  return (data.web?.results ?? []).slice(0, 5).filter((item: {url: string}) => /^https?:\/\//.test(item.url)).map((item: {title: string; url: string; description?: string}, i: number) => ({id: `W${i + 1}`, title: item.title.slice(0, 300), url: item.url, text: (item.description || "").replace(/<[^>]*>/g, "").slice(0, 1500)}));
}
