// Non-node file: query + mutation for classify.ts's action to call.
import { internalMutation, internalQuery } from "../_generated/server";
import { v } from "convex/values";

export const getThread = internalQuery({
  args: { threadId: v.id("threads") },
  handler: async (ctx, { threadId }) => ctx.db.get(threadId),
});

export const saveClassification = internalMutation({
  args: { threadId: v.id("threads"), stream: v.string(), subject: v.string() },
  handler: async (ctx, { threadId, stream, subject }) => {
    await ctx.db.patch(threadId, { stream, subject, status: "routing" });
  },
});
