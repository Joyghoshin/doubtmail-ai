"use node";
// Long-term memory recall + write-back. Embeds the current question,
// vector-searches doubtMemory scoped to this sender (and optionally
// subject), and later persists the answered doubt for future recall.
// Query/mutation live in memoryModel.ts — "use node" files may only export actions.
import { internalAction } from "../_generated/server";
import { v } from "convex/values";
import { embedText, lastEmbedUsage } from "./nemotron";
import { internal } from "../_generated/api";
import { logUsage } from "../lib/usageTracker";
import type { Doc } from "../_generated/dataModel";

export const recallRelatedDoubts = internalAction({
  args: { 
    senderEmail: v.string(), 
    subject: v.string(), 
    questionText: v.string(),
    threadId: v.optional(v.string()),
  },
  handler: async (
    ctx,
    { senderEmail, subject, questionText, threadId }
  ): Promise<{ embedding: number[]; relatedDoubts: Doc<"doubtMemory">[] }> => {
    const embedStartedAt = Date.now();
    let embedding: number[];
    try {
      embedding = await embedText(questionText);
    } catch (err) {
      const embedLatencyMs = Date.now() - embedStartedAt;
      await logUsage({
        threadId: threadId ?? "unknown",
        model: process.env.EMBEDDING_MODEL ?? "unknown",
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        latencyMs: embedLatencyMs,
        step: "embed",
      });
      throw err;
    }
    const embedLatencyMs = Date.now() - embedStartedAt;

    await logUsage({
      threadId: threadId ?? "unknown",
      model: process.env.EMBEDDING_MODEL ?? "unknown",
      promptTokens: lastEmbedUsage.promptTokens,
      completionTokens: lastEmbedUsage.completionTokens,
      totalTokens: lastEmbedUsage.promptTokens + lastEmbedUsage.completionTokens,
      latencyMs: embedLatencyMs,
      step: "embed",
    });

    const results = await ctx.vectorSearch("doubtMemory", "by_embedding", {
      vector: embedding,
      limit: 5,
      filter: (q) => q.eq("senderEmail", senderEmail),
    });

    // Keep only reasonably similar hits; tune this threshold empirically.
    const relevant = results.filter((r) => r._score > 0.82);

    const docs: Doc<"doubtMemory">[] = await ctx.runQuery(
      internal.agent.memoryModel.fetchByIds,
      { ids: relevant.map((r) => r._id) }
    );

    return { embedding, relatedDoubts: docs };
  },
});
