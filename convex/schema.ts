import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  // Tracks Gmail watch() renewal + last processed historyId so the
  // Pub/Sub webhook knows where to resume from.
  gmailState: defineTable({
    historyId: v.string(),
    watchExpiration: v.number(), // epoch ms; renew before this via cron
    updatedAt: v.number(),
  }),

  // Short-term memory: the live email thread. One row per Gmail thread.
  threads: defineTable({
    gmailThreadId: v.string(),
    senderEmail: v.string(),
    subjectLine: v.string(),
    subject: v.optional(v.string()), // classified: Physics / Chemistry / Maths / B.Tech domain
    stream: v.optional(v.string()), // "PCM-12" | "BTech"
    messages: v.array(
      v.object({
        role: v.union(v.literal("student"), v.literal("agent")),
        content: v.string(),
        gmailMessageId: v.optional(v.string()),
        ts: v.number(),
      })
    ),
    status: v.union(
      v.literal("received"),
      v.literal("classifying"),
      v.literal("routing"),
      v.literal("researching"),
      v.literal("replying"),
      v.literal("replied"),
      v.literal("needs_review"), // HITL, mirrors rootcause-ai pattern
      v.literal("error")
    ),
    lastActiveAt: v.number(),
  })
    .index("by_gmail_thread", ["gmailThreadId"])
    .index("by_sender", ["senderEmail"])
    .index("by_status", ["status"]),

  // Long-term memory: durable per-question record per sender, embedded
  // for semantic recall of repeat/related doubts.
  doubtMemory: defineTable({
    senderEmail: v.string(),
    threadId: v.id("threads"),
    subject: v.string(), // Physics / Chemistry / Maths / B.Tech domain
    questionText: v.string(),
    answerSummary: v.string(),
    usedWebSearch: v.boolean(),
    embedding: v.array(v.float64()),
    askedAt: v.number(),
  }).vectorIndex("by_embedding", {
    vectorField: "embedding",
    dimensions: 2048, // must match EMBEDDING_DIMENSIONS in .env (nemotron-3-embed-1b)
    filterFields: ["senderEmail", "subject"],
  }),

  // Router agent decisions, kept for eval/debugging (feeds llm-usage-tracker too).
  routingDecisions: defineTable({
    threadId: v.id("threads"),
    usedWebSearch: v.boolean(),
    usedNemotron: v.boolean(),
    isRepeatDoubt: v.boolean(),
    relatedMemoryIds: v.array(v.id("doubtMemory")),
    reasoning: v.string(),
    ts: v.number(),
  }).index("by_thread", ["threadId"]),

  // LLM usage tracking — mirrors the table used by other apps so the
  // shared usage dashboard/tracker can read from this app too.
  llmUsage: defineTable({
    app: v.optional(v.string()), // e.g. "doubtmail-ai" — set if your other apps tag by app name
    model: v.string(), // e.g. process.env.NVIDIA_NEMOTRON_MODEL or "embedding"
    source: v.string(), // which call site: "classify" | "router" | "synthesize" | "embed"
    promptTokens: v.number(),
    completionTokens: v.number(),
    totalTokens: v.number(),
    threadId: v.optional(v.id("threads")),
    ts: v.number(),
  })
    .index("by_ts", ["ts"])
    .index("by_source", ["source"])
    .index("by_thread", ["threadId"]),
});