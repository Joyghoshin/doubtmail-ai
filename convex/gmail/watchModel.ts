// Non-node file: holds the mutation for watch.ts's action to call.
// (Convex rule: files marked "use node" may only contain actions —
// queries/mutations must live in a regular file.)
import { internalMutation } from "../_generated/server";
import { v } from "convex/values";

export const storeWatchState = internalMutation({
  args: { historyId: v.string(), watchExpiration: v.number() },
  handler: async (ctx, { historyId, watchExpiration }) => {
    const existing = await ctx.db.query("gmailState").first();
    if (existing) {
      await ctx.db.patch(existing._id, {
        historyId,
        watchExpiration,
        updatedAt: Date.now(),
      });
    } else {
      await ctx.db.insert("gmailState", {
        historyId,
        watchExpiration,
        updatedAt: Date.now(),
      });
    }
  },
});
