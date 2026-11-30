// Non-node file: mutation for router.ts's action to call.
import { internalMutation } from "../_generated/server";
import { v } from "convex/values";

export const logDecision = internalMutation({
  args: {
    threadId: v.id("threads"),
    usedWebSearch: v.boolean(),
    usedNemotron: v.boolean(),
    isRepeatDoubt: v.boolean(),
    relatedMemoryIds: v.array(v.id("doubtMemory")),
    reasoning: v.string(),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("routingDecisions", { ...args, ts: Date.now() });
    await ctx.db.patch(args.threadId, { status: "researching" });
  },
});
