"use node";
// One-off helper to look up your Gmail label IDs. Run this once via CLI
// after creating the DoubtmailAI label, then hardcode the ID into
// watch.ts's labelIds — delete this file afterward if you like, it's
// not part of the ongoing pipeline.
import { internalAction } from "../_generated/server";
import { getGmailClient } from "../lib/gmailClient";

export const listLabels = internalAction({
  args: {},
  handler: async () => {
    const gmail = getGmailClient();
    const res = await gmail.users.labels.list({ userId: "me" });
    return (res.data.labels ?? []).map((l) => ({ id: l.id, name: l.name }));
  },
});