"use node";
// Thin wrapper around the NVIDIA NIM / build.nvidia.com OpenAI-compatible
// endpoint for Nemotron. Reused by classify, router, and synthesize.

interface NemotronMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

// Tracks the most recent successful chat call's token usage, so callers
// that want to log usage (e.g. synthesize.ts -> llm-usage-tracker) can
// read it right after calling callNemotron() without needing every call
// site to change its return type. Single-threaded-per-action in Convex,
// so this is safe as long as you read it immediately after the matching
// call (do not fire multiple callNemotron() calls concurrently and then
// read this once at the end - read/log after each individual call).
export const lastCallUsage = { promptTokens: 0, completionTokens: 0 };

// Same idea, but for embedText() calls, kept separate from
// lastCallUsage so an embed call right after a chat call (or vice
// versa) can't silently clobber the other's numbers before it's logged.
export const lastEmbedUsage = { promptTokens: 0, completionTokens: 0 };

export async function callNemotron(
  messages: NemotronMessage[],
  opts: { jsonMode?: boolean; maxTokens?: number; reasoning?: boolean } = {}
): Promise<string> {
  const maxRetries = 5;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
    }

    try {
      const res = await fetch(
        "https://integrate.api.nvidia.com/v1/chat/completions",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${process.env.NVIDIA_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: process.env.NVIDIA_NEMOTRON_MODEL,
            messages,
            max_tokens: opts.maxTokens ?? 1024,
            temperature: 0.3,
            chat_template_kwargs: { thinking: opts.reasoning ?? false },
            ...(opts.jsonMode
              ? { response_format: { type: "json_object" } }
              : {}),
          }),
        }
      );

      if (res.status === 429 || res.status === 503 || res.status === 500 || res.status === 502 || res.status === 504) {
        lastError = new Error(
          `Nemotron API error ${res.status} (attempt ${attempt + 1}/${maxRetries + 1}): ${await res.text()}`
        );
        continue;
      }

      if (!res.ok) {
        throw new Error(`Nemotron API error ${res.status}: ${await res.text()}`);
      }

      const data = await res.json();

      // --- TEMP DEBUG: remove once usage logging is confirmed working ---
      console.log("[nemotron] raw usage object:", JSON.stringify(data.usage));
      console.log("[nemotron] finish_reason:", data.choices?.[0]?.finish_reason);
      // --- END TEMP DEBUG ---

      const content = data.choices?.[0]?.message?.content ?? "";

      if (content.trim() === "") {
        lastError = new Error(
          `Nemotron returned empty content on a 200 OK (attempt ${attempt + 1}/${maxRetries + 1})`
        );
        continue;
      }

      lastCallUsage.promptTokens = data.usage?.prompt_tokens ?? 0;
      lastCallUsage.completionTokens = data.usage?.completion_tokens ?? 0;

      return content;
    } catch (err) {
      lastError = err as Error;
    }
  }

  throw lastError ?? new Error("Nemotron API failed after retries");
}

export async function embedText(
  text: string,
  inputType: "query" | "passage" = "query"
): Promise<number[]> {
  const res = await fetch(
    "https://integrate.api.nvidia.com/v1/embeddings",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.EMBEDDING_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.EMBEDDING_MODEL,
        input: text,
        input_type: inputType,
      }),
    }
  );

  if (!res.ok) {
    throw new Error(`Embedding API error ${res.status}: ${await res.text()}`);
  }

  const data = await res.json();

  // NVIDIA's embeddings endpoint returns a usage block too (prompt_tokens
  // only - no completion for embeddings). Capture it so embed calls show
  // up in llmUsage as well, not just chat completions.
  lastEmbedUsage.promptTokens = data.usage?.prompt_tokens ?? 0;
  lastEmbedUsage.completionTokens = 0;

  return data.data[0].embedding;
}
