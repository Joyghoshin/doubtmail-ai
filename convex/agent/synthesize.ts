"use node";
// Step 3: produce the final structured answer, optionally grounded in
// web search results and aware of the student's past related doubts.
// Step 4: persist to long-term memory and hand off to gmail/send.ts.
// Mutations live in synthesizeModel.ts -- "use node" files may only export actions.
import { internalAction } from "../_generated/server";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { callNemotron, lastCallUsage } from "./nemotron";
import { webSearch, SearchMode } from "./webSearch";
import { logUsage } from "../lib/usageTracker";

const ANSWER_SYSTEM_PROMPT = `You are a patient, precise tutor answering a
CBSE Class 12 PCM or B.Tech student's emailed doubt. You will be given the
student's exact question -- answer THAT question specifically, not a
general overview of the topic it belongs to.

Structure your reply as:

1. Restate the question in one line -- this must reflect the actual
   specific thing they asked (e.g. "why does X happen while Y doesn't"),
   NOT a generic category label like "you have a doubt about [topic]".
2. Step-by-step explanation that directly answers what was asked, in the
   order they asked it. If they asked two things, answer both explicitly.
3. Key formula/concept callout (bold or highlighted).
4. If web sources were provided, cite them briefly at the end.
5. Close with one short, natural sentence inviting a related question --
   write it as part of the conversation (e.g. "If you'd like, I can walk
   through X next." or "Happy to go deeper into Y if that would help."),
   NOT as a labeled line like "Follow-up prompt:" or "Next:" -- it should
   read like something a real tutor would say, not a template field.

Keep it clear and exam-relevant. Output clean HTML (no markdown), suitable
for direct email rendering -- use <p>, <ol>, <strong>, <a> tags only.

CRITICAL: Do NOT use LaTeX notation (no dollar-sign math delimiters, no
backslash-frac, backslash-sin, backslash-theta, etc.) -- email clients
render these as literal garbled text, not math. Instead, write equations
in plain readable text using standard keyboard characters, e.g.:
- "R = u^2 * sin(2*theta) / g" instead of LaTeX fraction notation
- "vx = u * cos(theta)" instead of LaTeX subscript/backslash notation
- Use HTML <sup>2</sup> for exponents. Spell out "theta", "pi", etc. as
  plain words rather than using Greek-letter unicode or LaTeX commands.

Use only today's date from this prompt. Never state a different date. For news, label each item with the source and the time shown in the results, and do not invent a date heading.`;

const SUMMARY_SYSTEM_PROMPT = `Summarize the following tutoring answer in 2 sentences, plain text only.`;

export const synthesizeAnswer = internalAction({
  args: {
    threadId: v.id("threads"),
    cleanQuestion: v.string(),
    embedding: v.array(v.float64()),
    needsWebSearch: v.boolean(),
    relatedDoubts: v.array(
      v.object({
        questionText: v.string(),
        answerSummary: v.string(),
        askedAt: v.number(),
      })
    ),
  },
  handler: async (ctx, args) => {
    const thread = await ctx.runQuery(internal.agent.classifyModel.getThread, {
      threadId: args.threadId,
    });
    if (!thread) return;

    let searchContext = "";
    let searchResultsEmpty = false;
    if (args.needsWebSearch) {
      const mode: SearchMode = /news|latest|today|briefing|current/i.test(args.cleanQuestion) ? "news" : "search";
      const results = await webSearch(args.cleanQuestion, mode);
      if (results.length > 0) {
        searchContext = results
          .map((r) => `- [${r.source ?? "source"}, ${r.date ?? "date"}] ${r.title}: ${r.snippet}`)
          .join("\n");
      } else {
        searchResultsEmpty = true;
      }
    }

    let memoryContext = "";
    if (args.relatedDoubts.length > 0) {
      memoryContext = args.relatedDoubts
        .map(
          (d) =>
            '- Previously asked: "' + d.questionText + '" -> answered: "' + d.answerSummary + '"'
        )
        .join("\n");
    }

    const today = new Date().toLocaleDateString("en-GB", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "long",
      year: "numeric",
    });

    const userPromptParts = [
      "Today's date: " + today,
      "Question: " + args.cleanQuestion,
    ];

    if (args.needsWebSearch) {
      if (searchResultsEmpty) {
        userPromptParts.push(
          "\nLive search returned nothing right now. Say that plainly and suggest trying again shortly; do not list websites from memory."
        );
      } else if (searchContext) {
        userPromptParts.push(
          "\nThe search results below are live results retrieved just now. Use them as today's information. Never say you lack internet access or live data. Label each news item with its source and the time shown in the results, and do not invent a date heading or any headline, link or time that is not in the results.\n\nWeb search results:\n" + searchContext
        );
      }
    }

    if (memoryContext) {
      userPromptParts.push("\nStudent's related past doubts:\n" + memoryContext);
    }

    const userPrompt = userPromptParts.join("\n");

    const replyStartedAt = Date.now();
    const replyHtml = await callNemotron(
      [
        { role: "system", content: ANSWER_SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      { maxTokens: 3000 }
    );
    const replyLatencyMs = Date.now() - replyStartedAt;

    await logUsage({
      threadId: String(args.threadId),
      model: process.env.NVIDIA_NEMOTRON_MODEL ?? "unknown",
      promptTokens: lastCallUsage.promptTokens,
      completionTokens: lastCallUsage.completionTokens,
      totalTokens: lastCallUsage.promptTokens + lastCallUsage.completionTokens,
      latencyMs: replyLatencyMs,
      step: "synthesize",
    });

    let summaryRaw = "";
    try {
      const summaryStartedAt = Date.now();
      summaryRaw = await callNemotron(
        [
          { role: "system", content: SUMMARY_SYSTEM_PROMPT },
          { role: "user", content: replyHtml },
        ],
        { maxTokens: 200 }
      );
      const summaryLatencyMs = Date.now() - summaryStartedAt;

      await logUsage({
        threadId: String(args.threadId),
        model: process.env.NVIDIA_NEMOTRON_MODEL ?? "unknown",
        promptTokens: lastCallUsage.promptTokens,
        completionTokens: lastCallUsage.completionTokens,
        totalTokens: lastCallUsage.promptTokens + lastCallUsage.completionTokens,
        latencyMs: summaryLatencyMs,
        step: "synthesize",
      });
    } catch (err) {
      console.error("[synthesize] summary step failed, proceeding with empty summary:", err);
      summaryRaw = "";
    }

    await ctx.runMutation(internal.agent.memoryModel.saveDoubt, {
      senderEmail: thread.senderEmail,
      threadId: args.threadId,
      subject: thread.subject ?? "Unknown",
      questionText: args.cleanQuestion,
      answerSummary: summaryRaw,
      usedWebSearch: args.needsWebSearch,
      embedding: args.embedding,
    });

    await ctx.runMutation(internal.agent.synthesizeModel.markReplying, {
      threadId: args.threadId,
    });

    await ctx.runAction(internal.gmail.send.sendReply, {
      gmailThreadId: thread.gmailThreadId,
      toEmail: thread.senderEmail,
      subjectLine: thread.subjectLine,
      replyBody: replyHtml,
    });

    await ctx.runMutation(internal.agent.synthesizeModel.markReplied, {
      threadId: args.threadId,
      replyHtml,
    });
  },
});
