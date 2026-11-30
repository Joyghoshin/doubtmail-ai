import { internalMutation } from "../_generated/server";
import { v } from "convex/values";

// Internal mutation that actually writes to the llmUsage table.
// Node actions ("use node" files like nemotron.ts, classify.ts,
// router.ts, synthesize.ts) cannot call ctx.db directly, so they must
// call this via ctx.runMutation(internal.agent.usage.logUsage, {...})
// right after reading nemotron.lastCallUsage (or embedding usage).
export const logUsage = internalMutation({
  args: {
    app: v.optional(v.string()),
    model: v.string(),
    source: v.string(), // "classify" | "router" | "synthesize" | "embed"
    promptTokens: v.number(),
    completionTokens: v.number(),
    threadId: v.optional(v.id("threads")),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("llmUsage", {
      app: args.app ?? "doubtmail-ai",
      model: args.model,
      source: args.source,
      promptTokens: args.promptTokens,
      completionTokens: args.completionTokens,
      totalTokens: args.promptTokens + args.completionTokens,
      threadId: args.threadId,
      ts: Date.now(),
    });
  },
});
