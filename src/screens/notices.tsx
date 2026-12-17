import { buildNotices } from "../model/academic.ts";
import { useSession } from "../session.tsx";
import { EmptyState, PageTitle } from "../ui/primitives.tsx";

export function Notices() {
  const { courses, prefs, usage } = useSession();
  const notices = buildNotices({
    courses,
    now: Date.now(),
    targetGpa: prefs.targetGpa,
    unconfirmed: usage?.unconfirmed ?? 0,
  });
  return (
    <>
      <PageTitle
        title="Notices"
        lede="These are on-device reminders from the loaded courses. LockIn does not send push notifications."
      />
      {notices.length ? (
        <div className="stack">
          {notices.map((notice) => (
            <article key={notice.id} className="panel">
              <p className="kicker">
                {notice.tone === "attention" ? "Needs a look" : "Note"}
              </p>
              <h2>{notice.title}</h2>
              <p>{notice.detail}</p>
              <p>
                <a href={notice.href}>Open</a>
              </p>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState
          title="Nothing needs attention"
          detail="Missing work, items due today, and unconfirmed tutoring reservations will show up here."
        />
      )}
    </>
  );
}
