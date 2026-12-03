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

    try {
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

      const expiresAt = new Date(Number(res.data.expiration)).toISOString();
      console.log(`[watch] renewed, expires ${expiresAt}`);
    } catch (err: any) {
      const status = err?.response?.status ?? err?.code ?? "unknown";
      const message = err?.response?.data?.error?.message ?? err?.message ?? String(err);
      console.error(`[watch] RENEWAL FAILED: HTTP ${status} - ${message}`);

      if (status === 400 || status === 401) {
        const errorDetails = err?.response?.data?.error?.errors ?? [];
        const isInvalidGrant = errorDetails.some((e: any) => e.reason === "invalid_grant") ||
          message.includes("invalid_grant");
        if (isInvalidGrant) {
          console.error("[watch] Gmail refresh token is invalid or expired. Re-authorize and update GMAIL_REFRESH_TOKEN.");
        }
      }
      throw err;
    }
  },
});

export const checkWatchHealth = internalAction({
  args: {},
  handler: async (ctx) => {
    const state = await ctx.runQuery(internal.gmail.watchModel.readState, {});
    if (!state) {
      console.error("[watch] No watch state found — watch may never have been established");
      return;
    }

    const now = Date.now();
    const expiration = state.watchExpiration;
    const hoursUntilExpiry = (expiration - now) / (1000 * 60 * 60);

    if (expiration < now) {
      console.error("[watch] EXPIRED");
    } else if (hoursUntilExpiry <= 36) {
      console.error(`[watch] EXPIRING SOON (${hoursUntilExpiry.toFixed(1)} hours remaining)`);
    }
  },
});
