"use node";
// Step 1 of the pipeline: cheap classification pass on subject + body to
// tag the stream/subject and extract a clean question. Reuses the same
// subject taxonomy as pcmace-ai (Physics / Chemistry / Maths / B.Tech domains).
// Query/mutation live in classifyModel.ts — "use node" files may only export actions.
import { internalAction } from "../_generated/server";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { callNemotron } from "./nemotron";

const CLASSIFY_SYSTEM_PROMPT = `You are a classifier for a student doubt-solving inbox.
Given an email subject and body, return ONLY a JSON object:
{
  "stream": "PCM-12" | "BTech",
  "subject": "Physics" | "Chemistry" | "Maths" | "<BTech domain e.g. Data Structures, Thermodynamics>",
  "cleanQuestion": "<the student's question, rewritten clearly and concisely>",
  "topic": "<chapter/topic if identifiable, else empty string>"
}`;

export const classifyThread = internalAction({
  args: { threadId: v.id("threads") },
  handler: async (ctx, { threadId }) => {
    const thread = await ctx.runQuery(internal.agent.classifyModel.getThread, {
      threadId,
    });
    if (!thread) return;

    const latestMessage = thread.messages[thread.messages.length - 1];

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

    const parsed = JSON.parse(raw) as {
      stream: string;
      subject: string;
      cleanQuestion: string;
      topic: string;
    };

    // Guard: a flaky/overloaded Nemotron call can return technically-valid
    // but empty JSON. Fail loudly here rather than letting an empty
    // question flow into the embedding call downstream (which errors
    // opaquely on blank input).
    if (!parsed.cleanQuestion || parsed.cleanQuestion.trim() === "") {
      throw new Error(
        "classifyThread: Nemotron returned an empty cleanQuestion — likely a flaky/overloaded response. Not proceeding to router."
      );
    }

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