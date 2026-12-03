"use node";
// Web search wrapper using Serper.dev. News questions use the /news endpoint
// with a last-24-hours filter, so briefings are about today, not old pages.

export type SearchResult = {
  title: string;
  url: string;
  snippet: string;
  source?: string;
  date?: string;
};

export type SearchMode = "search" | "news";

const NEWS_RE =
  /\b(news|headlines?|breaking|current affairs|latest|recent|this week|today'?s|briefing)\b/i;
const FILLER_RE =
  /\b(give|me|please|a|an|the|for|of|to|today|todays|today's|now|briefing|brief|summary|headlines?|top|latest|current|recent|share|show|tell|about|and|some|news|india|indian|world|global|international)\b/gi;

function topicOf(question: string): string {
  const t = question
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .replace(/\b\d+(-\d+)?\b/g, " ")
    .replace(FILLER_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t || "politics";
}

function buildNewsCalls(question: string): { q: string; gl: string }[] {
  const topic = topicOf(question);
  const hasIndia = /\b(india|indian|delhi|modi|lok sabha|rajya sabha|bjp|congress)\b/i.test(question);
  const hasWorld = /\b(world|global|international)\b/i.test(question);
  if (hasIndia) return [{ q: `India ${topic} news`, gl: "in" }];
  if (hasWorld) return [{ q: `world ${topic} news`, gl: "us" }];
  return [
    { q: `India ${topic} news`, gl: "in" },
    { q: `world ${topic} news`, gl: "us" },
  ];
}

async function serper(path: string, body: Record<string, unknown>): Promise<any> {
  const res = await fetch("https://google.serper.dev/" + path, {
    method: "POST",
    headers: {
      "X-API-KEY": process.env.WEB_SEARCH_API_KEY ?? "",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error("Web search error " + res.status + ": " + (await res.text()));
  }
  return res.json();
}

async function newsCall(q: string, gl: string): Promise<SearchResult[]> {
  for (const tbs of ["qdr:d", "qdr:w"]) {
    const data = await serper("news", { q, gl, hl: "en", tbs });
    const items: SearchResult[] = (data.news ?? []).slice(0, 5).map((r: any) => ({
      title: r.title ?? "",
      url: r.link ?? "",
      snippet: r.snippet ?? "",
      source: r.source ?? "",
      date: r.date ?? "",
    }));
    console.log("[webSearch] news q=" + q + " gl=" + gl + " tbs=" + tbs + " results=" + items.length);
    if (items.length > 0) return items;
  }
  return [];
}

export async function webSearch(query: string, mode: SearchMode = "search"): Promise<SearchResult[]> {
  try {
    if (mode === "news" || NEWS_RE.test(query)) {
      const merged: SearchResult[] = [];
      const seen = new Set<string>();
      for (const c of buildNewsCalls(query)) {
        for (const r of await newsCall(c.q, c.gl)) {
          if (r.url && !seen.has(r.url)) {
            seen.add(r.url);
            merged.push(r);
          }
        }
      }
      return merged;
    }
    const data = await serper("search", { q: query, num: 5 });
    console.log("[webSearch] search q=" + query + " results=" + (data.organic ?? []).length);
    return (data.organic ?? []).map((r: any) => ({
      title: r.title ?? "",
      url: r.link ?? "",
      snippet: r.snippet ?? "",
    }));
  } catch (err) {
    console.warn("[webSearch] failed, continuing without results: " + String(err));
    return [];
  }
}