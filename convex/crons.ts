import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Gmail watch() expires periodically (check current Google-stated duration
// at renewal time) — renew daily to stay safely ahead of it.
crons.interval(
  "renew gmail watch",
  { hours: 24 },
  internal.gmail.watch.renewWatch
);

export default crons;
