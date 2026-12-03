"use node";
// Same pattern as your other apps: POST usage + eval events to the
// centralized llm-usage-tracker Convex project.
//
// IMPORTANT: the central tracker's http.ts (llm-usage-tracker project)
// expects the JSON body to use "appName" (not "app") and "feature"
// (not "step") - field names must match its handler exactly, otherwise
// every request fails with a 400. It also only accepts appName values
// present in its VALID_APPS allowlist.
export async function logUsage(event: {
  threadId: string;
  model: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number; // if omitted, we compute it below from prompt+completion
  latencyMs?: number;
  step: "classify" | "route" | "synthesize" | "embed";
}) {
  try {
    const url = process.env.USAGE_TRACKER_URL;
    if (!url) {
      console.error("usage tracker log skipped: USAGE_TRACKER_URL is not set on this deployment");
      return;
    }

    const { step, promptTokens, completionTokens, totalTokens, ...rest } = event;

    // The central tracker's schema stores totalTokens as its own column.
    // If a caller didn't compute/pass it explicitly, derive it here so it
    // never silently lands as 0 in the dashboard.
    const resolvedTotalTokens =
      totalTokens ?? (promptTokens ?? 0) + (completionTokens ?? 0);

    const res = await fetch(`${url}/logUsage`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-usage-secret": process.env.USAGE_TRACKER_SECRET ?? "",
      },
      body: JSON.stringify({
        appName: process.env.USAGE_TRACKER_APP_NAME ?? "doubtmail-ai",
        feature: step,
        promptTokens,
        completionTokens,
        totalTokens: resolvedTotalTokens,
        ...rest,
      }),
    });

    if (!res.ok) {
      console.error(
        `usage tracker log failed: ${res.status} ${res.statusText} - ${await res.text()}`
      );
    }
  } catch (err) {
    console.error("usage tracker log failed", err);
  }
}

export async function logEval(event: {
  threadId: string;
  verdict: "thumbs_up" | "thumbs_down" | "judge_pass" | "judge_fail";
  judgeScore?: number;
  notes?: string;
}) {
  try {
    const url = process.env.USAGE_TRACKER_URL;
    if (!url) {
      console.error("usage tracker eval skipped: USAGE_TRACKER_URL is not set on this deployment");
      return;
    }

    const res = await fetch(`${url}/logEval`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-usage-secret": process.env.USAGE_TRACKER_SECRET ?? "",
      },
      body: JSON.stringify({
        appName: process.env.USAGE_TRACKER_APP_NAME ?? "doubtmail-ai",
        ...event,
      }),
    });

    if (!res.ok) {
      console.error(
        `usage tracker eval failed: ${res.status} ${res.statusText} - ${await res.text()}`
      );
    }
  } catch (err) {
    console.error("usage tracker log failed", err);
  }
}
