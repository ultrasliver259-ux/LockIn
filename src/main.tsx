import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { isTauri } from "@tauri-apps/api/core";
import { demo, grade, prioritize, recover, type Course } from "@lockin/core";
import { desktop } from "./ipc";
import "./style.css";
function App() {
  const [courses, set] = useState<Course[]>([]);
  const [score, project] = useState(8);
  const [error, fail] = useState(false);
  useEffect(() => {
    if (isTauri())
      desktop
        .list()
        .then(set)
        .catch(() => fail(true));
  }, []);
  if (error) return <p role="alert">Couldn’t open local courses.</p>;
  const data = courses.length ? courses : demo;
  return (
    <>
      <header>
        LockIn{" "}
        <small>{courses.length ? "Local courses" : "Synthetic demo"}</small>
      </header>
      <h1>Study queue</h1>
      {prioritize(data).map((a) => (
        <article key={JSON.stringify([a.courseId, a.id])}>
          <div>
            <small>{data.find((c) => c.id === a.courseId)?.title}</small>
            <h2>{a.title}</h2>
          </div>
          <strong>{a.status}</strong>
        </article>
      ))}
      {!courses.length && (
        <section>
          <h2>What if I turn in Graphing lines?</h2>
          <label>
            Projected score · {score}/10
            <input
              type="range"
              min="0"
              max="10"
              value={score}
              onChange={(e) => project(+e.target.value)}
            />
          </label>
          <output>
            Algebra II · {grade(demo[0])}% →{" "}
            {recover(demo[0], "2", score)?.toFixed(1)}%
          </output>
        </section>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
