"use node";
// Step 2: decide whether this question needs live web search, pure
// Nemotron reasoning, or both — and check long-term memory for repeats.
// Mirrors the tool-use decision scaffolding from rootcause-ai.
// Mutation lives in routerModel.ts — "use node" files may only export actions.
import { internalAction } from "../_generated/server";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { callNemotron, lastCallUsage } from "./nemotron";
import { logUsage } from "../lib/usageTracker";

const ROUTER_SYSTEM_PROMPT = `You decide how to answer a student's question.
Return ONLY JSON:
{
  "needsWebSearch": boolean,   // true for current events, specific citations, recent syllabus/exam changes
  "reasoning": "<one sentence>"
}
Pure concept explanations and numericals almost never need web search.
Any request for news, headlines, politics, current events, or recent updates must have needsWebSearch true.`;

export const routeThread = internalAction({
  args: { threadId: v.id("threads"), cleanQuestion: v.string() },
  handler: async (ctx, { threadId, cleanQuestion }) => {
    const thread = await ctx.runQuery(internal.agent.classifyModel.getThread, {
      threadId,
    });
    if (!thread || !thread.subject) return;

    // Check long-term memory first — repeat/related doubts change how
    // we frame the answer even if we still need fresh reasoning.
    const { embedding, relatedDoubts } = await ctx.runAction(
      internal.agent.memory.recallRelatedDoubts,
      { senderEmail: thread.senderEmail, subject: thread.subject, questionText: cleanQuestion, threadId: String(threadId) }
    );

    const routeStartedAt = Date.now();
    const decisionRaw = await callNemotron(
      [
        { role: "system", content: ROUTER_SYSTEM_PROMPT },
        { role: "user", content: cleanQuestion },
      ],
      { jsonMode: true }
    );
    const routeLatencyMs = Date.now() - routeStartedAt;

    const decision = JSON.parse(decisionRaw) as {
      needsWebSearch: boolean;
      reasoning: string;
    };

    // Force web search for news/current events queries
    const newsKeywords = /\b(news|headlines?|breaking|current affairs|latest|recent|this week|today's|briefing)\b/i;
    if (newsKeywords.test(cleanQuestion)) {
      decision.needsWebSearch = true;
    }

    console.log('[router] needsWebSearch=' + decision.needsWebSearch + ' reasoning=' + decision.reasoning);

    await logUsage({
      threadId: String(threadId),
      model: process.env.NVIDIA_NEMOTRON_MODEL ?? "unknown",
      promptTokens: lastCallUsage.promptTokens,
      completionTokens: lastCallUsage.completionTokens,
      totalTokens: lastCallUsage.promptTokens + lastCallUsage.completionTokens,
      latencyMs: routeLatencyMs,
      step: "route",
    });

    await ctx.runMutation(internal.agent.routerModel.logDecision, {
      threadId,
      usedWebSearch: decision.needsWebSearch,
      usedNemotron: true,
      isRepeatDoubt: relatedDoubts.length > 0,
      relatedMemoryIds: relatedDoubts.map((d: any) => d._id),
      reasoning: decision.reasoning,
    });

    await ctx.scheduler.runAfter(0, internal.agent.synthesize.synthesizeAnswer, {
      threadId,
      cleanQuestion,
      embedding,
      needsWebSearch: decision.needsWebSearch,
      relatedDoubts: relatedDoubts.map((d: any) => ({
        questionText: d.questionText,
        answerSummary: d.answerSummary,
        askedAt: d.askedAt,
      })),
    });
  },
});
