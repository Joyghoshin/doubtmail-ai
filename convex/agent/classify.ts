"use node";
// Step 1 of the pipeline: cheap classification pass on subject + body to
// tag the stream/subject and extract a clean question. Reuses the same
// subject taxonomy as pcmace-ai (Physics / Chemistry / Maths / B.Tech domains).
// Query/mutation live in classifyModel.ts — "use node" files may only export actions.
import { internalAction } from "../_generated/server";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { callNemotron, lastCallUsage } from "./nemotron";
import { logUsage } from "../lib/usageTracker";

const CLASSIFY_SYSTEM_PROMPT = `You are a classifier for a student doubt-solving inbox.
Given an email subject and body, return ONLY a JSON object:
{
  "stream": "PCM-12" | "BTech",
  "subject": "Physics" | "Chemistry" | "Maths" | "<BTech domain e.g. Data Structures, Thermodynamics>",
  "cleanQuestion": "<the student's question, rewritten clearly and concisely>",
  "topic": "<chapter/topic if identifiable, else empty string>"
}`;

const MAX_CLASSIFY_RETRIES = 3;
const CLASSIFY_BASE_DELAY_MS = 1000;

export const classifyThread = internalAction({
  args: { threadId: v.id("threads") },
  handler: async (ctx, { threadId }) => {
    const thread = await ctx.runQuery(internal.agent.classifyModel.getThread, {
      threadId,
    });
    if (!thread) return;

    const latestMessage = thread.messages[thread.messages.length - 1];

    let parsed: {
      stream: string;
      subject: string;
      cleanQuestion: string;
      topic: string;
    } | null = null;
    let classifyLatencyMs = 0;
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= MAX_CLASSIFY_RETRIES; attempt++) {
      if (attempt > 0) {
        await new Promise((r) => setTimeout(r, CLASSIFY_BASE_DELAY_MS * 2 ** (attempt - 1)));
      }

      const classifyStartedAt = Date.now();
      try {
        const raw = await callNemotron(
          [
            { role: "system", content: CLASSIFY_SYSTEM_PROMPT },
            {
              role: "user",
              content: `Subject: ${thread.subjectLine}\n\nBody:\n${latestMessage.content}`,
            },
          ],
          { jsonMode: true }
        );
        classifyLatencyMs = Date.now() - classifyStartedAt;

        parsed = JSON.parse(raw) as {
          stream: string;
          subject: string;
          cleanQuestion: string;
          topic: string;
        };

        if (parsed.cleanQuestion && parsed.cleanQuestion.trim() !== "") {
          break;
        }

        lastError = new Error(
          `Nemotron returned empty cleanQuestion (attempt ${attempt + 1}/${MAX_CLASSIFY_RETRIES + 1})`
        );
      } catch (err) {
        classifyLatencyMs = Date.now() - classifyStartedAt;
        lastError = err as Error;
      }
    }

    if (!parsed || !parsed.cleanQuestion || parsed.cleanQuestion.trim() === "") {
      await logUsage({
        threadId: String(threadId),
        model: process.env.NVIDIA_NEMOTRON_MODEL ?? "unknown",
        promptTokens: lastCallUsage.promptTokens,
        completionTokens: lastCallUsage.completionTokens,
        totalTokens: lastCallUsage.promptTokens + lastCallUsage.completionTokens,
        latencyMs: classifyLatencyMs,
        step: "classify",
      });
      throw lastError ?? new Error(
        "classifyThread: Nemotron returned an empty cleanQuestion after retries — likely a flaky/overloaded response. Not proceeding to router."
      );
    }

    await logUsage({
      threadId: String(threadId),
      model: process.env.NVIDIA_NEMOTRON_MODEL ?? "unknown",
      promptTokens: lastCallUsage.promptTokens,
      completionTokens: lastCallUsage.completionTokens,
      totalTokens: lastCallUsage.promptTokens + lastCallUsage.completionTokens,
      latencyMs: classifyLatencyMs,
      step: "classify",
    });

    await ctx.runMutation(internal.agent.classifyModel.saveClassification, {
      threadId,
      stream: parsed.stream,
      subject: parsed.subject,
    });

    await ctx.scheduler.runAfter(0, internal.agent.router.routeThread, {
      threadId,
      cleanQuestion: parsed.cleanQuestion,
    });
  },
});
