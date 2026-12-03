"use node";
// Long-term memory recall + write-back. Embeds the current question,
// vector-searches doubtMemory scoped to this sender (and optionally
// subject), and later persists the answered doubt for future recall.
// Query/mutation live in memoryModel.ts — "use node" files may only export actions.
import { internalAction } from "../_generated/server";
import { v } from "convex/values";
import { embedText, lastEmbedUsage } from "./nemotron";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { logUsage } from "../lib/usageTracker";

export const recallRelatedDoubts = internalAction({
  args: { senderEmail: v.string(), subject: v.string(), questionText: v.string() },
  handler: async (
    ctx,
    { senderEmail, subject, questionText }
  ): Promise<{ embedding: number[]; relatedDoubts: Doc<"doubtMemory">[] }> => {
    const embedding = await embedText(questionText);

    await logUsage({
      threadId: questionText, // Using questionText as a proxy since we don't have threadId here
      model: process.env.EMBEDDING_MODEL ?? "unknown",
      promptTokens: lastEmbedUsage.promptTokens,
      completionTokens: lastEmbedUsage.completionTokens,
      totalTokens: lastEmbedUsage.promptTokens + lastEmbedUsage.completionTokens,
      latencyMs: 0, // Embedding latency not tracked separately
      step: "classify", // Embedding is part of the classify/recall step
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
