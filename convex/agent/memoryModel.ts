// Non-node file: query + mutation for memory.ts's action to call.
import { internalMutation, internalQuery } from "../_generated/server";
import { v } from "convex/values";

export const fetchByIds = internalQuery({
  args: { ids: v.array(v.id("doubtMemory")) },
  handler: async (ctx, { ids }) => {
    const docs = await Promise.all(ids.map((id) => ctx.db.get(id)));
    return docs.filter((d): d is NonNullable<typeof d> => d !== null);
  },
});

export const saveDoubt = internalMutation({
  args: {
    senderEmail: v.string(),
    threadId: v.id("threads"),
    subject: v.string(),
    questionText: v.string(),
    answerSummary: v.string(),
    usedWebSearch: v.boolean(),
    embedding: v.array(v.float64()),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("doubtMemory", { ...args, askedAt: Date.now() });
  },
});
