import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";

// TODO: add convex/threads.ts with a `listRecent` query exposed via `api`
// (not `internal`) for this dashboard to read from. Left as a stub so the
// scaffold compiles conceptually — wire up once the pipeline is running.
export default function ThreadList() {
  // const threads = useQuery(api.threads.listRecent, {});
  const threads: any[] | undefined = undefined;

  if (!threads) return <p>Wire up convex/threads.ts:listRecent to populate this.</p>;

  return (
    <ul>
      {threads.map((t) => (
        <li key={t._id}>
          <strong>{t.senderEmail}</strong> — {t.subjectLine} — {t.status}
        </li>
      ))}
    </ul>
  );
}
