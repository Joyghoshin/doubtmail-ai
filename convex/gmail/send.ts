"use node";
// Sends the structured reply back on the same Gmail thread.
import { internalAction } from "../_generated/server";
import { v } from "convex/values";
import { getGmailClient } from "../lib/gmailClient";

export const sendReply = internalAction({
  args: {
    gmailThreadId: v.string(),
    toEmail: v.string(),
    subjectLine: v.string(),
    replyBody: v.string(), // pre-formatted plain text / simple HTML
  },
  handler: async (ctx, { gmailThreadId, toEmail, subjectLine, replyBody }) => {
    const gmail = getGmailClient();

    const subject = subjectLine.startsWith("Re:")
      ? subjectLine
      : `Re: ${subjectLine}`;

    const rawMessage = [
      `To: ${toEmail}`,
      `Subject: ${subject}`,
      "Content-Type: text/html; charset=utf-8",
      // Identifies this message as agent-generated so ingest.ts can skip
      // it if it ever lands back in the monitored inbox (e.g. when the
      // sender and monitored inbox are the same address during testing,
      // or via any CC/forwarding setup) — without this, the agent can
      // reply to its own reply in an infinite loop.
      "X-Doubtmail-Agent: true",
      "",
      replyBody,
    ].join("\r\n");

    const encoded = Buffer.from(rawMessage)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

    await gmail.users.messages.send({
      userId: "me",
      requestBody: {
        raw: encoded,
        threadId: gmailThreadId,
      },
    });
  },
});