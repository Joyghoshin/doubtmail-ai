import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";

const http = httpRouter();

// Decodes standard base64 to a UTF-8 string without relying on Node's
// Buffer — this file runs in Convex's default (non-Node) runtime, where
// Buffer isn't available. atob/TextDecoder are Web APIs and work fine here.
function base64ToUtf8(base64: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder("utf-8").decode(bytes);
}

// Pub/Sub push endpoint. Google POSTs a base64-encoded payload containing
// { emailAddress, historyId } whenever the watched inbox changes.
// Configure this URL (https://<your-deployment>.convex.site/gmail/push)
// as the Pub/Sub subscription's push endpoint.
http.route({
  path: "/gmail/push",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const body = await request.json();
    const dataB64 = body?.message?.data;
    if (!dataB64) {
      return new Response("no data", { status: 400 });
    }

    const decoded = JSON.parse(base64ToUtf8(dataB64)) as {
      emailAddress: string;
      historyId: string | number;
    };

    // Kick off ingestion async; ack Pub/Sub immediately so it doesn't retry.
    // Gmail sends historyId as a JSON number, but processHistory expects a
    // string (matching Gmail API's own convention elsewhere) — coerce here.
    await ctx.scheduler.runAfter(0, internal.gmail.ingest.processHistory, {
      newHistoryId: String(decoded.historyId),
    });

    return new Response("ok", { status: 200 });
  }),
});

export default http;