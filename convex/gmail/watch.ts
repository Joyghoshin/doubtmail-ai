"use node";
// Renews the Gmail watch() registration. Gmail watches expire after ~7 days
// (per Google's docs, always check current value), so a cron calls this
// well before expiry. See convex/crons.ts.
// Mutation lives in watchModel.ts — "use node" files may only export actions.
import { internalAction } from "../_generated/server";
import { getGmailClient } from "../lib/gmailClient";
import { internal } from "../_generated/api";

export const renewWatch = internalAction({
  args: {},
  handler: async (ctx) => {
    const gmail = getGmailClient();

    const res = await gmail.users.watch({
      userId: "me",
      requestBody: {
        topicName: process.env.GMAIL_WATCH_TOPIC,
        // Watching only the DoubtmailAI label (not INBOX) so ordinary
        // personal mail doesn't trigger the pipeline — only messages a
        // Gmail filter has tagged as actual student doubts (e.g. sent to
        // the joyghoshin+doubts@gmail.com alias).
        labelIds: ["Label_8164163516928326811"],
        labelFilterAction: "include",
      },
    });

    await ctx.runMutation(internal.gmail.watchModel.storeWatchState, {
      historyId: String(res.data.historyId),
      // Gmail returns expiration as epoch ms string.
      watchExpiration: Number(res.data.expiration),
    });
  },
});