"use node";
// Handles an incoming Pub/Sub notification: diffs Gmail history since the
// last known historyId, pulls new messages, upserts a thread, and kicks
// off the agent pipeline (classify -> route -> research -> reply).
// Query/mutation live in ingestModel.ts — "use node" files may only export actions.
import { internalAction } from "../_generated/server";
import { v } from "convex/values";
import { getGmailClient } from "../lib/gmailClient";
import { internal } from "../_generated/api";

const DOUBTMAIL_LABEL_ID = "Label_8164163516928326811"; // "DoubtmailAI" label

export const processHistory = internalAction({
  args: { newHistoryId: v.string() },
  handler: async (ctx, { newHistoryId }) => {
    const gmail = getGmailClient();
    const state = await ctx.runQuery(internal.gmail.ingestModel.readState, {});
    const startHistoryId = state?.historyId ?? newHistoryId;

    let history;
    try {
      history = await gmail.users.history.list({
        userId: "me",
        startHistoryId,
        historyTypes: ["messageAdded"],
        // Critical: watch()'s labelIds only controls whether a push
        // notification fires at all — it does NOT filter what
        // history.list() returns once triggered. Without this param,
        // every new email in the time window comes back, not just
        // DoubtmailAI-labeled ones. This is what was filtering.
        labelId: DOUBTMAIL_LABEL_ID,
      });
    } catch (err: any) {
      if (err?.code === 404 || err?.response?.status === 404) {
        await ctx.runMutation(internal.gmail.watchModel.storeWatchState, {
          historyId: newHistoryId,
          watchExpiration:
            state?.watchExpiration ?? Date.now() + 6 * 24 * 60 * 60 * 1000,
        });
        console.warn(
          `processHistory: startHistoryId ${startHistoryId} expired, resynced to ${newHistoryId}. Any messages in the gap were missed this one time.`
        );
        return;
      }
      throw new Error(`gmail.users.history.list failed: ${err?.message ?? err}`);
    }

    const addedMessageIds = new Set<string>();
    for (const h of history.data.history ?? []) {
      for (const m of h.messagesAdded ?? []) {
        if (m.message?.id) addedMessageIds.add(m.message.id);
      }
    }

    for (const messageId of addedMessageIds) {
      let full;
      try {
        full = await gmail.users.messages.get({
          userId: "me",
          id: messageId,
          format: "full",
        });
      } catch (err: any) {
        console.warn(
          `gmail.users.messages.get failed for ${messageId}, skipping: ${err?.message ?? err}`
        );
        continue;
      }

      const headers = full.data.payload?.headers ?? [];
      const from = headers.find((h) => h.name === "From")?.value ?? "";
      const subjectLine = headers.find((h) => h.name === "Subject")?.value ?? "";
      const threadId = full.data.threadId!;

      const isOwnReply = headers.some(
        (h) => h.name === "X-Doubtmail-Agent" && h.value === "true"
      );
      if (isOwnReply) {
        console.warn(
          `processHistory: skipping message ${messageId} — it's our own agent-sent reply (X-Doubtmail-Agent header present).`
        );
        continue;
      }

      const body = extractPlainText(full.data.payload);

      await ctx.runMutation(internal.gmail.ingestModel.upsertThread, {
        gmailThreadId: threadId,
        senderEmail: parseEmail(from),
        subjectLine,
        body,
        gmailMessageId: messageId,
      });
    }

    await ctx.runMutation(internal.gmail.watchModel.storeWatchState, {
      historyId: newHistoryId,
      watchExpiration:
        state?.watchExpiration ?? Date.now() + 6 * 24 * 60 * 60 * 1000,
    });
  },
});

function parseEmail(fromHeader: string): string {
  const match = fromHeader.match(/<(.+)>/);
  return match ? match[1] : fromHeader.trim();
}

function extractPlainText(payload: any): string {
  if (!payload) return "";
  if (payload.mimeType === "text/plain" && payload.body?.data) {
    return Buffer.from(payload.body.data, "base64").toString("utf-8");
  }
  for (const part of payload.parts ?? []) {
    const text = extractPlainText(part);
    if (text) return text;
  }
  return "";
}