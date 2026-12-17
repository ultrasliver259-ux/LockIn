/*
  Builds the bug-report and feature-request text in the page, shows it, and
  opens it as a GitHub issue only when the reader presses the button.

  Nothing is fetched, posted or stored: the link is a normal GitHub issue URL
  with the title and body in its query string.
*/
(function () {
  var NEW_ISSUE = "https://github.com/ultrasliver259-ux/LockIn/issues/new";

  function value(id) {
    var field = document.getElementById(id);
    return field ? String(field.value || "").trim() : "";
  }

  function checked(id) {
    var field = document.getElementById(id);
    return Boolean(field && field.checked);
  }

  function firstLine(text, fallback) {
    var line = (text.split("\n")[0] || "").trim();
    if (!line) return fallback;
    return line.length > 72 ? line.slice(0, 69).trimEnd() + "…" : line;
  }

  function bugBody() {
    return [
      "### What happened",
      value("bug-what") || "_Not described._",
      "",
      "### What I expected instead",
      value("bug-expected") || "_Not described._",
      "",
      "### Steps to reproduce",
      value("bug-steps") || "_Not described._",
      "",
      "### Environment",
      "- LockIn version or commit: " + (value("bug-version") || "not given"),
      "- Operating system: " + (value("bug-os") || "not given"),
      "- Running: " + value("bug-run"),
      "- AI provider involved: " + value("bug-provider"),
      "",
      "### Privacy check",
      "- [x] No credentials, school records, cookies, traces or database files are included.",
      "",
      "_Filed with the LockIn website portal._",
    ].join("\n");
  }

  function featureBody() {
    return [
      "### Problem",
      value("feature-problem") || "_Not described._",
      "",
      "### Proposed solution",
      value("feature-solution") || "_Not described._",
      "",
      "### Who this helps",
      value("feature-who") || "_Not described._",
      "",
      "### Alternatives tried",
      value("feature-alternatives") || "_Not described._",
      "",
      "### Where it belongs",
      value("feature-scope"),
      "",
      "### Privacy check",
      "- [x] No credentials, school records or other personal data are included.",
      "",
      "_Filed with the LockIn website portal._",
    ].join("\n");
  }

  function wire(options) {
    var submit = document.getElementById(options.submit);
    var copy = document.getElementById(options.copy);
    var preview = document.getElementById(options.preview);
    var warning = document.getElementById(options.warning);
    var status = document.getElementById(options.status);
    var form = document.getElementById(options.form);

    function build() {
      var body = options.body();
      var title =
        options.prefix + firstLine(value(options.required), "no title");
      var ready = Boolean(value(options.required)) && checked(options.privacy);

      preview.textContent = title + "\n\n" + body;
      warning.hidden = checked(options.privacy) || !value(options.required);

      var url = new URL(NEW_ISSUE);
      url.searchParams.set("labels", options.label);
      url.searchParams.set("title", title);
      url.searchParams.set("body", body);
      submit.href = url.toString();
      submit.setAttribute("aria-disabled", String(!ready));
      return { title: title, body: body, ready: ready };
    }

    function update() {
      status.textContent = "";
      build();
    }

    form.addEventListener("input", update);
    form.addEventListener("change", update);
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      build();
    });

    submit.addEventListener("click", function (event) {
      var state = build();
      if (state.ready) return;
      event.preventDefault();
      warning.hidden = false;
      status.textContent =
        "Fill in the required field and confirm the privacy check first.";
    });

    copy.addEventListener("click", function () {
      var state = build();
      var text = state.title + "\n\n" + state.body;
      if (!navigator.clipboard || !navigator.clipboard.writeText) {
        status.textContent =
          "This browser will not copy automatically — select the text above.";
        return;
      }
      navigator.clipboard.writeText(text).then(
        function () {
          status.textContent = "Copied. Paste it into a new GitHub issue.";
        },
        function () {
          status.textContent = "Copy failed — select the text above instead.";
        },
      );
    });

    build();
  }

  wire({
    form: "bug-form",
    submit: "bug-submit",
    copy: "bug-copy",
    preview: "bug-preview",
    warning: "bug-warning",
    status: "bug-status",
    privacy: "bug-privacy",
    required: "bug-what",
    label: "bug",
    prefix: "Bug: ",
    body: bugBody,
  });

  wire({
    form: "feature-form",
    submit: "feature-submit",
    copy: "feature-copy",
    preview: "feature-preview",
    warning: "feature-warning",
    status: "feature-status",
    privacy: "feature-privacy",
    required: "feature-problem",
    label: "enhancement",
    prefix: "Feature: ",
    body: featureBody,
  });
})();
