import {
  grade,
  gpa,
  prioritize,
  type Assignment,
  type Course,
} from "@lockin/core";

export const thresholds = [60, 70, 80, 90] as const;

export function itemKey(courseId: string, assignmentId: string) {
  return `${courseId}\t${assignmentId}`;
}

export function pointsFor(percent: number) {
  return thresholds.filter((mark) => percent + 1e-10 >= mark).length;
}

export function applyScore(course: Course, id: string, score: number): Course {
  const target = course.assignments.find((assignment) => assignment.id === id);
  if (!target || target.status === "bonus") throw Error("Invalid projection");
  if (!Number.isFinite(score) || score < 0 || score > target.possible) {
    throw Error("Invalid projection");
  }
  return {
    ...course,
    assignments: course.assignments.map((assignment) =>
      assignment.id === id
        ? { ...assignment, status: "graded" as const, earned: score }
        : assignment,
    ),
  };
}

export function projectCourse(
  course: Course,
  scores: Readonly<Record<string, number>>,
) {
  return Object.entries(scores).reduce(
    (next, [id, score]) => applyScore(next, id, score),
    course,
  );
}

export function scoreNeeded(course: Course, id: string, targetPercent: number) {
  const item = course.assignments.find((assignment) => assignment.id === id);
  if (!item || item.status === "bonus" || !Number.isFinite(targetPercent))
    return null;
  const at = (score: number) => {
    try {
      return grade(applyScore(course, id, score));
    } catch {
      return null;
    }
  };
  const full = at(item.possible);
  if (full === null || full + 1e-9 < targetPercent) return null;
  if ((at(0) ?? -1) + 1e-9 >= targetPercent) return 0;
  let lo = 0;
  let hi = item.possible;
  for (let step = 0; step < 48; step += 1) {
    const mid = (lo + hi) / 2;
    const value = at(mid);
    if (value !== null && value + 1e-9 >= targetPercent) hi = mid;
    else lo = mid;
  }
  const rounded = Math.ceil(hi * 100 - 1e-9) / 100;
  const candidate = Math.min(item.possible, Math.max(0, rounded));
  const check = at(candidate);
  if (check !== null && check + 1e-9 >= targetPercent) return candidate;
  return item.possible;
}

export function localDayBounds(now: number) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start: start.getTime(), end: end.getTime() };
}

export function atHour(now: number, dayOffset: number, hour: number) {
  const date = new Date(now);
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hour, 0, 0, 0);
  return date.getTime();
}

const assessmentPattern = /test|exam|quiz|midterm|final|assessment/i;

export function isAssessment(assignment: Assignment) {
  return assessmentPattern.test(`${assignment.category} ${assignment.title}`);
}

export type OpenItem = Assignment & { courseId: string; courseTitle: string };

function openItems(courses: readonly Course[], status?: Assignment["status"]) {
  return courses.flatMap((course) =>
    course.assignments
      .filter((assignment) =>
        status ? assignment.status === status : assignment.status !== "bonus",
      )
      .map((assignment) => ({
        ...assignment,
        courseId: course.id,
        courseTitle: course.title,
      })),
  );
}

export function missingAssignments(courses: readonly Course[]) {
  return openItems(courses, "missing");
}

export function dueToday(courses: readonly Course[], now: number) {
  const { start, end } = localDayBounds(now);
  return openItems(courses).filter(
    (assignment) =>
      (assignment.status === "pending" || assignment.status === "missing") &&
      assignment.due !== null &&
      assignment.due >= start &&
      assignment.due < end,
  );
}

export function upcomingAssessments(courses: readonly Course[], now: number) {
  return openItems(courses, "pending").filter(
    (assignment) =>
      isAssessment(assignment) &&
      (assignment.due === null || assignment.due >= now),
  );
}

export function estimateMinutes(assignment: Assignment, override?: number) {
  if (
    assignment.status === "graded" ||
    assignment.status === "bonus" ||
    assignment.status === "submitted"
  )
    return 0;
  if (override !== undefined && Number.isFinite(override) && override > 0) {
    return Math.min(24 * 60, Math.round(override));
  }
  const heavy =
    isAssessment(assignment) ||
    /essay|paper|lab|project/i.test(
      `${assignment.category} ${assignment.title}`,
    );
  const stepped = Math.round((assignment.possible * (heavy ? 1.5 : 2)) / 5) * 5;
  return Math.max(15, Math.min(180, stepped || 15));
}

export function workload(
  courses: readonly Course[],
  estimates: Readonly<Record<string, number>>,
) {
  const items = courses.flatMap((course) =>
    course.assignments
      .filter(
        (assignment) =>
          assignment.status === "pending" || assignment.status === "missing",
      )
      .map((assignment) => ({
        courseId: course.id,
        courseTitle: course.title,
        assignment,
        minutes: estimateMinutes(
          assignment,
          estimates[itemKey(course.id, assignment.id)],
        ),
      })),
  );
  return {
    items,
    minutes: items.reduce((sum, item) => sum + item.minutes, 0),
  };
}

export function formatDuration(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
}

export type PlanBlock = {
  courseId: string;
  assignmentId: string;
  title: string;
  courseTitle: string;
  minutes: number;
};

export function planBlocks(
  courses: readonly Course[],
  estimates: Readonly<Record<string, number>>,
  sessionMinutes: number,
  budgetMinutes: number,
  now = Date.now(),
) {
  const ranked = prioritize([...courses], now);
  const blocks: PlanBlock[] = [];
  let left = Math.max(0, Math.round(budgetMinutes));
  const session = Math.max(5, Math.round(sessionMinutes));
  for (const item of ranked) {
    const course = courses.find((entry) => entry.id === item.courseId);
    if (!course || left <= 0) continue;
    let remaining = estimateMinutes(
      item,
      estimates[itemKey(item.courseId, item.id)],
    );
    while (remaining > 0 && left > 0) {
      const minutes = Math.min(left, session, remaining);
      blocks.push({
        courseId: item.courseId,
        assignmentId: item.id,
        title: item.title,
        courseTitle: course.title,
        minutes,
      });
      remaining -= minutes;
      left -= minutes;
    }
  }
  return blocks;
}

export function dailyBriefing(options: {
  courses: readonly Course[];
  now: number;
  targetGpa: number;
  estimates: Readonly<Record<string, number>>;
}) {
  const date = new Date(options.now).toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  if (!options.courses.length) {
    return `${date}. No courses are loaded, so there is no academic briefing yet.`;
  }
  const current = gpa([...options.courses]);
  const today = dueToday(options.courses, options.now).length;
  const missing = missingAssignments(options.courses).length;
  const upcoming = upcomingAssessments(options.courses, options.now).length;
  const minutes = workload(options.courses, options.estimates).minutes;
  const [first] = prioritize([...options.courses], options.now);
  const courseTitle = first
    ? options.courses.find((course) => course.id === first.courseId)?.title
    : undefined;
  const gpaText = current === null ? "not available yet" : current.toFixed(2);
  const focus = first
    ? `First in the priority queue: ${first.title}${courseTitle ? ` in ${courseTitle}` : ""}.`
    : "The priority queue is clear.";
  return [
    `${date}. Current GPA is ${gpaText} on the 4-point scale. The target on this desk is ${options.targetGpa.toFixed(1)}.`,
    `${today} assignment${today === 1 ? "" : "s"} due today, ${missing} missing, and ${upcoming} upcoming assessment${upcoming === 1 ? "" : "s"}.`,
    `Estimated open work is ${formatDuration(minutes)}. That estimate is local and is not a time from a school export.`,
    focus,
  ].join(" ");
}

export type GradeChange = {
  courseId: string;
  courseTitle: string;
  assignmentId: string;
  title: string;
  before: number | null;
  after: number | null;
};

export function diffGrades(
  before: readonly Course[],
  after: readonly Course[],
): GradeChange[] {
  const prior = new Map<string, number | null>();
  for (const course of before) {
    for (const assignment of course.assignments) {
      prior.set(
        itemKey(course.id, assignment.id),
        "earned" in assignment ? assignment.earned : null,
      );
    }
  }
  const changes: GradeChange[] = [];
  for (const course of after) {
    for (const assignment of course.assignments) {
      const key = itemKey(course.id, assignment.id);
      if (!prior.has(key)) continue;
      const was = prior.get(key) ?? null;
      const earned = "earned" in assignment ? assignment.earned : null;
      if (was !== earned) {
        changes.push({
          courseId: course.id,
          courseTitle: course.title,
          assignmentId: assignment.id,
          title: assignment.title,
          before: was,
          after: earned,
        });
      }
    }
  }
  return changes;
}

export function scenarioGpa(courses: readonly Course[], mode: "zero" | "full") {
  const next = courses.map((course) => {
    const scores: Record<string, number> = {};
    for (const assignment of course.assignments) {
      if (assignment.status === "pending" || assignment.status === "missing") {
        scores[assignment.id] = mode === "full" ? assignment.possible : 0;
      }
    }
    return Object.keys(scores).length ? projectCourse(course, scores) : course;
  });
  return gpa(next);
}

export function hypotheticalGpa(
  courses: readonly Course[],
  scores: Readonly<Record<string, number>>,
) {
  const next = courses.map((course) => {
    const local: Record<string, number> = {};
    for (const assignment of course.assignments) {
      const key = itemKey(course.id, assignment.id);
      if (key in scores && assignment.status !== "bonus")
        local[assignment.id] = scores[key];
    }
    return Object.keys(local).length ? projectCourse(course, local) : course;
  });
  return gpa(next);
}

export type CategoryLine = {
  category: string;
  weight: number;
  earned: number;
  possible: number;
  percent: number | null;
};

export function categoryLines(course: Course): CategoryLine[] {
  return Object.entries(course.weights).map(([category, weight]) => {
    let earned = 0;
    let possible = 0;
    for (const assignment of course.assignments) {
      if (
        assignment.category !== category ||
        assignment.status === "pending" ||
        assignment.status === "submitted"
      )
        continue;
      if (assignment.status !== "bonus") possible += assignment.possible;
      if ("earned" in assignment) earned += assignment.earned;
    }
    return {
      category,
      weight,
      earned,
      possible,
      percent: possible ? (100 * earned) / possible : null,
    };
  });
}

export type Notice = {
  id: string;
  title: string;
  detail: string;
  href: string;
  tone: "info" | "attention";
};

export function buildNotices(options: {
  courses: readonly Course[];
  now: number;
  targetGpa: number;
  unconfirmed: number;
}) {
  const notices: Notice[] = [];
  const missing = missingAssignments(options.courses);
  if (missing.length) {
    notices.push({
      id: "missing",
      tone: "attention",
      title: `${missing.length} missing assignment${missing.length === 1 ? "" : "s"}`,
      detail: `${missing[0].title} in ${missing[0].courseTitle} is open. Makeup rules still come from the teacher, not from LockIn.`,
      href: "#/assignments?status=missing",
    });
  }
  for (const item of dueToday(options.courses, options.now).slice(0, 5)) {
    notices.push({
      id: `today-${item.courseId}-${item.id}`,
      tone: "attention",
      title: `Due today: ${item.title}`,
      detail: `${item.courseTitle} · ${item.category}`,
      href: `#/assignments?course=${encodeURIComponent(item.courseId)}&item=${encodeURIComponent(item.id)}`,
    });
  }
  const soon = upcomingAssessments(options.courses, options.now).filter(
    (item) => item.due !== null && item.due - options.now <= 2 * 86400000,
  );
  for (const item of soon.slice(0, 4)) {
    notices.push({
      id: `soon-${item.courseId}-${item.id}`,
      tone: "info",
      title: `Assessment ahead: ${item.title}`,
      detail: item.courseTitle,
      href: "#/calendar",
    });
  }
  const current = options.courses.length ? gpa([...options.courses]) : null;
  if (current !== null && current + 1e-9 < options.targetGpa) {
    notices.push({
      id: "gpa",
      tone: "info",
      title: "Current GPA is below the desk target",
      detail: `${current.toFixed(2)} now, target ${options.targetGpa.toFixed(1)}. The gradebook can test the scores that would move a course.`,
      href: "#/gradebook",
    });
  }
  if (options.unconfirmed > 0) {
    notices.push({
      id: "unconfirmed",
      tone: "attention",
      title: `${options.unconfirmed} tutoring reservation${options.unconfirmed === 1 ? "" : "s"} still unconfirmed`,
      detail:
        "Compare these with the provider before releasing them. LockIn does not retry an uncertain request.",
      href: "#/providers",
    });
  }
  return notices;
}

export function formatGrade(value: number | null) {
  if (value === null || !Number.isFinite(value)) return "Not graded";
  const whole = Math.abs(value - Math.round(value)) < 1e-6;
  return whole ? `${Math.round(value)}%` : `${value.toFixed(1)}%`;
}

export function formatProjected(value: number | null) {
  if (value === null || !Number.isFinite(value)) return "Not graded";
  return `${value.toFixed(1)}%`;
}

export function formatGpa(value: number | null) {
  return value === null || !Number.isFinite(value) ? "—" : value.toFixed(2);
}

export function formatWhen(due: number | null, now = Date.now()) {
  if (due === null) return "No date";
  const date = new Date(due);
  const sameDay = localDayBounds(now);
  const label = date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  if (due >= sameDay.start && due < sameDay.end)
    return `Today, ${date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
  if (due < now) return `Past due · ${label}`;
  return label;
}
