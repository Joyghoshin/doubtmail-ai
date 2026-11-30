// Non-node file: mutations for synthesize.ts's action to call.
import { internalMutation } from "../_generated/server";
import { v } from "convex/values";

export const markReplying = internalMutation({
  args: { threadId: v.id("threads") },
  handler: async (ctx, { threadId }) => {
    await ctx.db.patch(threadId, { status: "replying" });
  },
});

export const markReplied = internalMutation({
  args: { threadId: v.id("threads"), replyHtml: v.string() },
  handler: async (ctx, { threadId, replyHtml }) => {
    const thread = await ctx.db.get(threadId);
    if (!thread) return;
    await ctx.db.patch(threadId, {
      status: "replied",
      messages: [
        ...thread.messages,
        { role: "agent" as const, content: replyHtml, ts: Date.now() },
      ],
      lastActiveAt: Date.now(),
    });
  },
});
