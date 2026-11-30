"use node";
// Minimal web search wrapper using Serper.dev (Google SERP results,
// 2,500 free queries, no credit card required). Swap providers without
// touching the callers — they only care about the string[] result shape.
export async function webSearch(query: string): Promise<
  { title: string; url: string; snippet: string }[]
> {
  const res = await fetch("https://google.serper.dev/search", {
    method: "POST",
    headers: {
      "X-API-KEY": process.env.WEB_SEARCH_API_KEY ?? "",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ q: query, num: 5 }),
  });

  if (!res.ok) {
    throw new Error(`Web search error ${res.status}: ${await res.text()}`);
  }

  const data = await res.json();
  return (data.organic ?? []).map((r: any) => ({
    title: r.title,
    url: r.link,
    snippet: r.snippet ?? "",
  }));
}
