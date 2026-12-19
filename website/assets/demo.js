/*
  LockIn demo engine.

  This page is static, so it carries a small copy of the rules the desktop app
  keeps in packages/core: weighted categories, missing work as zero, pending
  work excluded until it is scored, a credit-weighted GPA on the 60/70/80/90
  thresholds, the priority queue and the planner. If a rule changes in
  @lockin/core, change it here too.

  Every course, name and score below is invented. Nothing is stored or sent.
*/
(function () {
  var THRESHOLDS = [60, 70, 80, 90];
  var ASSESSMENT = /test|exam|quiz|midterm|final|assessment/i;
  var HEAVY = /essay|paper|lab|project/i;

  var DESK = [
    {
      id: "algebra",
      title: "Algebra II",
      credits: 1,
      weights: { practice: 40, tests: 60 },
      assignments: [
        {
          id: "linear",
          title: "Linear equations",
          category: "tests",
          possible: 100,
          status: "graded",
          earned: 85,
          dueDays: null,
        },
        {
          id: "graphing",
          title: "Graphing lines",
          category: "practice",
          possible: 10,
          status: "missing",
          dueDays: null,
        },
        {
          id: "quadratic",
          title: "Quadratic functions",
          category: "practice",
          possible: 20,
          status: "pending",
          dueDays: 1,
        },
      ],
    },
    {
      id: "biology",
      title: "Biology",
      credits: 1,
      weights: { labs: 30, tests: 50, homework: 20 },
      assignments: [
        {
          id: "osmosis",
          title: "Osmosis lab report",
          category: "labs",
          possible: 20,
          status: "graded",
          earned: 18,
          dueDays: null,
        },
        {
          id: "photosynthesis",
          title: "Photosynthesis quiz",
          category: "tests",
          possible: 40,
          status: "pending",
          dueDays: 3,
        },
        {
          id: "transport",
          title: "Cell transport worksheet",
          category: "homework",
          possible: 10,
          status: "missing",
          dueDays: null,
        },
      ],
    },
    {
      id: "english",
      title: "English 11",
      credits: 1,
      weights: { essays: 60, participation: 40 },
      assignments: [
        {
          id: "close-reading",
          title: "Close reading draft",
          category: "essays",
          possible: 100,
          status: "pending",
          dueDays: 0,
        },
        {
          id: "seminar",
          title: "Seminar notes",
          category: "participation",
          possible: 40,
          status: "graded",
          earned: 34,
          dueDays: null,
        },
      ],
    },
  ];

  var state = { scores: {}, session: 25, budget: 120 };
  var rows = {};

  function key(courseId, assignmentId) {
    return courseId + "\t" + assignmentId;
  }

  function withScores(course, scores) {
    return {
      ...course,
      assignments: course.assignments.map(function (assignment) {
        return Object.prototype.hasOwnProperty.call(scores, assignment.id)
          ? { ...assignment, status: "graded", earned: scores[assignment.id] }
          : assignment;
      }),
    };
  }

  function localScores(course) {
    var scores = {};
    course.assignments.forEach(function (assignment) {
      var id = key(course.id, assignment.id);
      if (Object.prototype.hasOwnProperty.call(state.scores, id)) {
        scores[assignment.id] = state.scores[id];
      }
    });
    return scores;
  }

  function scored(course) {
    return withScores(course, localScores(course));
  }

  function grade(course) {
    var totals = new Map();
    course.assignments.forEach(function (assignment) {
      if (assignment.status === "pending" || assignment.status === "submitted")
        return;
      var total = totals.get(assignment.category) || {
        earned: 0,
        possible: 0,
      };
      if (assignment.status !== "bonus") total.possible += assignment.possible;
      if (typeof assignment.earned === "number")
        total.earned += assignment.earned;
      totals.set(assignment.category, total);
    });
    var weighted = 0;
    var weight = 0;
    totals.forEach(function (total, category) {
      if (!total.possible) return;
      var categoryWeight = course.weights[category];
      weighted += (categoryWeight * total.earned) / total.possible;
      weight += categoryWeight;
    });
    return weight ? (100 * weighted) / weight : null;
  }

  function pointsFor(percent) {
    return THRESHOLDS.filter(function (mark) {
      return percent + 1e-10 >= mark;
    }).length;
  }

  function gpa(courses) {
    var points = 0;
    var credits = 0;
    courses.forEach(function (course) {
      var percent = grade(course);
      if (percent === null) return;
      credits += course.credits;
      points += course.credits * pointsFor(percent);
    });
    return credits ? points / credits : null;
  }

  function scenario(courses, mode) {
    return courses.map(function (course) {
      var scores = {};
      course.assignments.forEach(function (assignment) {
        if (
          assignment.status === "pending" ||
          assignment.status === "missing"
        ) {
          scores[assignment.id] = mode === "full" ? assignment.possible : 0;
        }
      });
      return Object.keys(scores).length ? withScores(course, scores) : course;
    });
  }

  function estimateMinutes(assignment) {
    if (
      assignment.status === "graded" ||
      assignment.status === "bonus" ||
      assignment.status === "submitted"
    )
      return 0;
    var heavy =
      ASSESSMENT.test(assignment.category + " " + assignment.title) ||
      HEAVY.test(assignment.category + " " + assignment.title);
    var stepped = Math.round((assignment.possible * (heavy ? 1.5 : 2)) / 5) * 5;
    return Math.max(15, Math.min(180, stepped || 15));
  }

  function prioritize(courses) {
    var queue = [];
    courses.forEach(function (course) {
      course.assignments.forEach(function (assignment) {
        if (assignment.status !== "pending" && assignment.status !== "missing")
          return;
        var days = assignment.dueDays === null ? Infinity : assignment.dueDays;
        var full =
          grade(withScores(course, { [assignment.id]: assignment.possible })) ||
          0;
        var zero = grade(withScores(course, { [assignment.id]: 0 })) || 0;
        queue.push({
          assignment: assignment,
          courseId: course.id,
          courseTitle: course.title,
          impact: full - zero,
          priority:
            full -
            zero +
            (assignment.status === "missing" ? 30 : 0) +
            60 / (1 + Math.max(0, days)),
        });
      });
    });
    return queue.sort(function (a, b) {
      return (
        b.priority - a.priority ||
        a.assignment.id.localeCompare(b.assignment.id)
      );
    });
  }

  function planBlocks(queue, session, budget) {
    var blocks = [];
    var left = Math.max(0, Math.round(budget));
    queue.forEach(function (item) {
      if (left <= 0) return;
      var remaining = estimateMinutes(item.assignment);
      while (remaining > 0 && left > 0) {
        var minutes = Math.min(left, session, remaining);
        blocks.push({
          title: item.assignment.title,
          courseTitle: item.courseTitle,
          minutes: minutes,
        });
        remaining -= minutes;
        left -= minutes;
      }
    });
    return blocks;
  }

  function scoreNeeded(course, assignmentId, target) {
    var item = course.assignments.find(function (assignment) {
      return assignment.id === assignmentId;
    });
    if (!item || item.status === "bonus") return null;
    var at = function (score) {
      return grade(withScores(course, { [item.id]: score }));
    };
    var full = at(item.possible);
    if (full === null || full + 1e-9 < target) return null;
    if ((at(0) || -1) + 1e-9 >= target) return 0;
    var low = 0;
    var high = item.possible;
    for (var step = 0; step < 48; step += 1) {
      var middle = (low + high) / 2;
      var value = at(middle);
      if (value !== null && value + 1e-9 >= target) high = middle;
      else low = middle;
    }
    var rounded = Math.ceil(high * 100 - 1e-9) / 100;
    var candidate = Math.min(item.possible, Math.max(0, rounded));
    var check = at(candidate);
    if (check !== null && check + 1e-9 >= target) return candidate;
    return item.possible;
  }

  function formatPercent(value) {
    if (value === null || !Number.isFinite(value)) return "Not graded";
    var whole = Math.abs(value - Math.round(value)) < 1e-6;
    return whole ? Math.round(value) + "%" : value.toFixed(1) + "%";
  }

  function formatGpa(value) {
    return value === null || !Number.isFinite(value) ? "—" : value.toFixed(2);
  }

  function formatScore(value) {
    return String(Math.round(value * 100) / 100);
  }

  function formatWhen(assignment) {
    if (assignment.dueDays === null) return "No date";
    if (assignment.dueDays === 0) return "Due today";
    if (assignment.dueDays === 1) return "Due tomorrow";
    return "Due in " + assignment.dueDays + " days";
  }

  function categoryRows(course) {
    var view = scored(course);
    return Object.keys(course.weights).map(function (category) {
      var earned = 0;
      var possible = 0;
      view.assignments.forEach(function (assignment) {
        if (
          assignment.category !== category ||
          assignment.status === "pending" ||
          assignment.status === "submitted"
        )
          return;
        if (assignment.status !== "bonus") possible += assignment.possible;
        if (typeof assignment.earned === "number") earned += assignment.earned;
      });
      return {
        category: category,
        weight: course.weights[category],
        earned: earned,
        possible: possible,
        percent: possible ? (100 * earned) / possible : null,
      };
    });
  }

  /* Build ------------------------------------------------------------ */

  var courseHost = document.getElementById("courses");
  var gpaHost = document.getElementById("gpa");
  var queueHost = document.getElementById("queue");
  var queueCount = document.getElementById("queue-count");
  var blocksHost = document.getElementById("blocks");
  var planTotal = document.getElementById("plan-total");
  var budgetInput = document.getElementById("budget");

  function buildCourse(course) {
    var card = document.createElement("article");
    card.className = "panel";
    card.style.display = "grid";
    card.style.gap = "10px";
    card.dataset.course = course.id;
    card.innerHTML =
      '<div class="course-head">' +
      "<h3>" +
      course.title +
      "</h3>" +
      '<span class="percent" data-percent>—</span>' +
      "</div>" +
      '<div class="meter" role="img" data-meter-wrap><span data-meter style="width:0%"></span></div>' +
      '<div class="course-meta"><span data-open>—</span><span data-minutes>—</span></div>' +
      '<div class="table-scroll"><table><caption class="sr">Weighted categories for ' +
      course.title +
      '</caption><thead><tr><th scope="col">Category</th><th class="num" scope="col">Weight</th><th class="num" scope="col">Earned</th><th class="num" scope="col">Possible</th><th class="num" scope="col">Percent</th></tr></thead><tbody data-categories></tbody></table></div>' +
      "<div data-items></div>";
    var items = card.querySelector("[data-items]");

    course.assignments.forEach(function (assignment) {
      var row = document.createElement("div");
      row.className = "item";
      var open =
        assignment.status === "pending" || assignment.status === "missing";
      if (!open) {
        row.innerHTML =
          '<div><div class="item-title">' +
          assignment.title +
          ' <span class="pill">' +
          assignment.status +
          "</span></div>" +
          '<div class="item-meta">' +
          assignment.category +
          " · " +
          assignment.earned +
          " / " +
          assignment.possible +
          " pts</div></div>" +
          '<span class="readout">' +
          formatPercent((100 * assignment.earned) / assignment.possible) +
          "</span>";
        items.appendChild(row);
        return;
      }

      var id = key(course.id, assignment.id);
      var step = assignment.possible >= 20 ? 1 : 0.5;
      row.innerHTML =
        '<div><div class="item-title">' +
        assignment.title +
        ' <span class="pill">' +
        assignment.status +
        "</span></div>" +
        '<div class="item-meta">' +
        assignment.category +
        " · " +
        assignment.possible +
        " pts · " +
        formatWhen(assignment) +
        " · about " +
        estimateMinutes(assignment) +
        " min<span data-needed></span></div></div>" +
        '<div class="item-controls">' +
        '<label class="sr" for="score-' +
        id.replace(/\t/g, "-") +
        '">Hypothetical score for ' +
        assignment.title +
        " out of " +
        assignment.possible +
        "</label>" +
        '<input id="score-' +
        id.replace(/\t/g, "-") +
        '" type="range" min="0" max="' +
        assignment.possible +
        '" step="' +
        step +
        '" value="0" data-score="' +
        id +
        '">' +
        '<span class="readout" data-readout>Not scored</span>' +
        '<button class="button" type="button" data-clear="' +
        id +
        '" hidden>Clear</button>' +
        "</div>";
      items.appendChild(row);
      rows[id] = {
        course: course,
        assignment: assignment,
        readout: row.querySelector("[data-readout]"),
        needed: row.querySelector("[data-needed]"),
        clear: row.querySelector("[data-clear]"),
        input: row.querySelector("[data-score]"),
      };
    });

    return card;
  }

  DESK.forEach(function (course) {
    courseHost.appendChild(buildCourse(course));
  });

  /* Update ----------------------------------------------------------- */

  function statCard(label, value, note) {
    return (
      '<div class="stat"><span class="kicker">' +
      label +
      "</span><strong>" +
      value +
      '</strong><span class="small muted">' +
      note +
      "</span></div>"
    );
  }

  function refresh() {
    var courses = DESK.map(scored);

    DESK.forEach(function (course, index) {
      var card = courseHost.querySelector('[data-course="' + course.id + '"]');
      var view = courses[index];
      var percent = grade(view);
      card.querySelector("[data-percent]").textContent = formatPercent(percent);
      card.querySelector("[data-meter]").style.width =
        (percent === null ? 0 : Math.max(0, Math.min(100, percent))) + "%";
      card
        .querySelector("[data-meter-wrap]")
        .setAttribute(
          "aria-label",
          course.title + " is at " + formatPercent(percent),
        );

      var open = view.assignments.filter(function (assignment) {
        return (
          assignment.status === "pending" || assignment.status === "missing"
        );
      });
      var minutes = open.reduce(function (sum, assignment) {
        return sum + estimateMinutes(assignment);
      }, 0);
      card.querySelector("[data-open]").textContent =
        open.length +
        " open · " +
        open.filter(function (assignment) {
          return assignment.status === "missing";
        }).length +
        " missing";
      card.querySelector("[data-minutes]").textContent = minutes + " min open";

      card.querySelector("[data-categories]").innerHTML = categoryRows(view)
        .map(function (row) {
          return (
            '<tr><th scope="row">' +
            row.category +
            '</th><td class="num">' +
            row.weight +
            '</td><td class="num">' +
            formatScore(row.earned) +
            '</td><td class="num">' +
            formatScore(row.possible) +
            '</td><td class="num">' +
            (row.percent === null ? "—" : formatPercent(row.percent)) +
            "</td></tr>"
          );
        })
        .join("");
    });

    Object.keys(rows).forEach(function (id) {
      var row = rows[id];
      var set = Object.prototype.hasOwnProperty.call(state.scores, id);
      row.clear.hidden = !set;
      if (set) {
        var next = grade(scored(row.course));
        row.readout.textContent = "Course " + formatPercent(next);
      } else {
        row.readout.textContent = "Not scored";
      }
      var needed = scoreNeeded(row.course, row.assignment.id, 90);
      row.needed.textContent =
        needed === null
          ? " · 90% not reachable from here"
          : needed === 0
            ? " · 90% already secure"
            : " · needs " +
              formatScore(needed) +
              " of " +
              row.assignment.possible +
              " for 90%";
    });

    var current = gpa(courses);
    gpaHost.innerHTML =
      statCard("Current GPA", formatGpa(current), "On the 60/70/80/90 scale") +
      statCard(
        "If open work scores zero",
        formatGpa(gpa(scenario(courses, "zero"))),
        "Pending work scored at zero",
      ) +
      statCard(
        "If open work is perfect",
        formatGpa(gpa(scenario(courses, "full"))),
        "Every open item at full credit",
      );

    var queue = prioritize(courses);
    queueCount.textContent =
      queue.length + " open · " + formatGpa(current) + " GPA";
    queueHost.innerHTML = queue
      .map(function (item, index) {
        return (
          '<li><span class="rank">' +
          (index + 1) +
          '</span><div><div class="queue-title">' +
          item.assignment.title +
          '</div><div class="queue-meta">' +
          item.courseTitle +
          " · " +
          item.assignment.status +
          " · " +
          formatWhen(item.assignment) +
          " · impact +" +
          item.impact.toFixed(1) +
          " pts</div></div></li>"
        );
      })
      .join("");

    var blocks = planBlocks(queue, state.session, state.budget);
    var total = blocks.reduce(function (sum, block) {
      return sum + block.minutes;
    }, 0);
    planTotal.textContent = total + " min";
    blocksHost.innerHTML = blocks.length
      ? blocks
          .map(function (block) {
            return (
              '<li><span class="block-time">' +
              block.minutes +
              " min</span><span>" +
              block.title +
              ' <span class="muted">· ' +
              block.courseTitle +
              "</span></span></li>"
            );
          })
          .join("")
      : '<li><span class="muted">Nothing open fits this budget.</span></li>';
  }

  /* Events ----------------------------------------------------------- */

  document.addEventListener("input", function (event) {
    var target = event.target;
    if (target.matches("[data-score]")) {
      state.scores[target.dataset.score] = Number(target.value);
      refresh();
    }
    if (target.id === "budget") {
      var value = Number(target.value);
      state.budget = Number.isFinite(value) ? Math.max(0, value) : 0;
      refresh();
    }
  });

  document.addEventListener("click", function (event) {
    var clear = event.target.closest("[data-clear]");
    if (clear) {
      var id = clear.dataset.clear;
      delete state.scores[id];
      if (rows[id]) rows[id].input.value = "0";
      refresh();
      return;
    }

    var session = event.target.closest("[data-session]");
    if (session) {
      state.session = Number(session.dataset.session);
      document.querySelectorAll("[data-session]").forEach(function (button) {
        button.setAttribute("aria-pressed", String(button === session));
      });
      refresh();
      return;
    }

    if (event.target.closest("[data-reset]")) {
      state.scores = {};
      state.session = 25;
      state.budget = 120;
      budgetInput.value = "120";
      Object.keys(rows).forEach(function (id) {
        rows[id].input.value = "0";
      });
      document.querySelectorAll("[data-session]").forEach(function (button) {
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.session === "25"),
        );
      });
      refresh();
    }
  });

  refresh();
})();
