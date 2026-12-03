"use node";
// Minimal web search wrapper using Serper.dev (Google SERP results,
// 2,500 free queries, no credit card required). Swap providers without
// touching the callers — they only care about the string[] result shape.
export type SearchMode = "search" | "news";

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  source?: string;
  date?: string;
}

export async function webSearch(
  query: string,
  mode: SearchMode = "search"
): Promise<SearchResult[]> {
  const endpoint = mode === "news" ? "https://google.serper.dev/news" : "https://google.serper.dev/search";
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "X-API-KEY": process.env.WEB_SEARCH_API_KEY ?? "",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ q: query, num: 5 }),
  });

  if (!res.ok) {
    console.warn(`Web search (${mode}) error ${res.status}: ${await res.text()}`);
    return [];
  }

  const data = await res.json();
  const items = mode === "news" ? (data.news ?? []) : (data.organic ?? []);
  return items.map((r: any) => ({
    title: r.title,
    url: r.link,
    snippet: r.snippet ?? "",
    source: r.source,
    date: r.date,
  }));
}
