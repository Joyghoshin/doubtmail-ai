// Non-node file: query + mutation for ingest.ts's action to call.
import { internalMutation, internalQuery } from "../_generated/server";
import { v } from "convex/values";
import { internal } from "../_generated/api";

export const readState = internalQuery({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("gmailState").first();
  },
});

export const upsertThread = internalMutation({
  args: {
    gmailThreadId: v.string(),
    senderEmail: v.string(),
    subjectLine: v.string(),
    body: v.string(),
    gmailMessageId: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("threads")
      .withIndex("by_gmail_thread", (q) =>
        q.eq("gmailThreadId", args.gmailThreadId)
      )
      .first();

    // Dedupe: Pub/Sub can (and did, during earlier debugging) redeliver
    // the same notification multiple times. Without this check, retries
    // kept appending duplicate copies of the same message, eventually
    // blowing past Convex's 1 MiB per-document limit.
    if (
      existing &&
      existing.messages.some((m) => m.gmailMessageId === args.gmailMessageId)
    ) {
      return; // already processed this exact Gmail message, skip entirely
    }

    const newMessage = {
      role: "student" as const,
      content: args.body,
      gmailMessageId: args.gmailMessageId,
      ts: Date.now(),
    };

    let threadId;
    if (existing) {
      await ctx.db.patch(existing._id, {
        messages: [...existing.messages, newMessage],
        status: "received" as const,
        lastActiveAt: Date.now(),
      });
      threadId = existing._id;
    } else {
      threadId = await ctx.db.insert("threads", {
        gmailThreadId: args.gmailThreadId,
        senderEmail: args.senderEmail,
        subjectLine: args.subjectLine,
        messages: [newMessage],
        status: "received",
        lastActiveAt: Date.now(),
      });
    }

    // Hand off to the agent pipeline.
    await ctx.scheduler.runAfter(0, internal.agent.classify.classifyThread, {
      threadId,
    });
  },
});