// ISOLATED world. Receives only a submission id from the page, then does the
// GraphQL lookups itself so nothing the page says is trusted for solution data.
(() => {
  // Mirror every log line into a hidden <pre> shared with the MAIN-world script.
  const console = (() => {
    const real = window.console;
    const sink = () => {
      let el = document.getElementById("__spike_log");
      if (!el) {
        el = document.createElement("pre");
        el.id = "__spike_log";
        el.hidden = true;
        document.documentElement.appendChild(el);
      }
      return el;
    };
    const fmt = (a) =>
      a
        .map((x) => {
          if (typeof x === "string") return x;
          try {
            return JSON.stringify(x);
          } catch {
            return String(x);
          }
        })
        .join(" ");
    const rec = (a) => {
      try {
        sink().textContent += fmt(a) + "\n";
      } catch {}
    };
    return {
      log: (...a) => (real.log(...a), rec(a)),
      warn: (...a) => (real.warn(...a), rec(a)),
      error: (...a) => (real.error(...a), rec(a)),
      group: (...a) => (real.group(...a), rec(a)),
      groupEnd: () => real.groupEnd(),
    };
  })();
  const TAG = "[spike:bridge]";
  const CHANNEL = "leetresume-spike";
  // Terminal verdicts (10 = Accepted). Round 2 showed statusCode 16 arrives ~130ms
  // after submit for both a wrong and an accepted solution, so it must mean
  // "still judging": keep polling through it.
  const TERMINAL = new Set([10, 11, 12, 13, 14, 15, 20]);

  const csrf = () => (document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/) || [])[1] || "";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function gql(operationName, query, variables) {
    const res = await fetch("https://leetcode.com/graphql", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", "x-csrftoken": csrf() },
      body: JSON.stringify({ operationName, query, variables }),
    });
    return { httpStatus: res.status, json: await res.json().catch(() => null) };
  }

  const SUBMISSION_QUERY = `
    query submissionDetails($submissionId: Int!) {
      submissionDetails(submissionId: $submissionId) {
        code
        timestamp
        statusCode
        runtimeDisplay
        memoryDisplay
        lang { name verboseName }
        question { questionId titleSlug }
      }
    }`;

  const QUESTION_QUERY = `
    query questionData($titleSlug: String!) {
      question(titleSlug: $titleSlug) {
        questionId
        questionFrontendId
        title
        titleSlug
        difficulty
        isPaidOnly
        topicTags { name slug }
      }
    }`;

  async function report(details, slugFromPage) {
    console.log("  lang:", details.lang, "| timestamp:", details.timestamp, "(check unit: seconds vs ms)");
    console.log("  runtime/memory:", details.runtimeDisplay, details.memoryDisplay);
    console.log("  code length:", (details.code || "").length);
    console.log("  question stub:", details.question);
    const slug = (details.question && details.question.titleSlug) || slugFromPage;
    if (slug) {
      const q = await gql("questionData", QUESTION_QUERY, { titleSlug: slug });
      console.log("  question HTTP", q.httpStatus, "errors:", q.json && q.json.errors);
      console.log("  question:", q.json && q.json.data && q.json.data.question);
    }
  }

  // Our own polling: independent of how LeetCode delivers the verdict to the page.
  async function poll(submissionId, slug) {
    console.group(TAG, "polling submissionDetails for", submissionId);
    const t0 = performance.now();
    let lastSummary = "";
    for (let i = 0; i < 40; i++) {
      const r = await gql("submissionDetails", SUBMISSION_QUERY, { submissionId: Number(submissionId) });
      const d = r.json && r.json.data && r.json.data.submissionDetails;
      const errors = r.json && r.json.errors && r.json.errors.map((e) => e.message);
      const summary = JSON.stringify({ http: r.httpStatus, hasDetails: !!d, statusCode: d && d.statusCode, errors });
      if (summary !== lastSummary) {
        console.log(`+${Math.round(performance.now() - t0)}ms`, summary);
        lastSummary = summary;
      }
      if (d && TERMINAL.has(d.statusCode)) {
        console.log("TERMINAL statusCode", d.statusCode, d.statusCode === 10 ? "(Accepted)" : "(not accepted)");
        if (d.statusCode === 10) await report(d, slug);
        console.groupEnd();
        return;
      }
      if (errors && errors.length) break; // schema problem: retrying will not help
      await sleep(1000);
    }
    console.log("gave up without a terminal status");
    console.groupEnd();
  }

  window.addEventListener("message", (event) => {
    // Same-window only: ignore frames and other origins.
    if (event.source !== window || event.origin !== location.origin) return;
    const d = event.data;
    if (!d || d.channel !== CHANNEL) return;
    if (d.type === "submitted") {
      poll(d.payload.submissionId, d.payload.slug).catch((err) => console.error(TAG, err));
    } else if (d.type === "verdict") {
      console.log(TAG, "verdict seen via check endpoint:", d.payload.statusMsg, d.payload.submissionId);
    }
  });

  // On-page copy button: a real click gives clipboard permission, unlike DevTools copy().
  const button = document.createElement("button");
  button.textContent = "Copy spike log";
  button.style.cssText =
    "position:fixed;right:12px;bottom:12px;z-index:2147483647;padding:8px 12px;background:#111;color:#fff;" +
    "border:1px solid #888;border-radius:6px;font:12px sans-serif;cursor:pointer";
  button.addEventListener("click", async () => {
    const el = document.getElementById("__spike_log");
    const text = el ? el.textContent : "(log is empty)";
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = `Copied ${text.split("\n").length - 1} lines`;
    } catch {
      // Fallback: show the text selected so Ctrl+C works.
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;right:12px;bottom:56px;width:460px;height:260px;z-index:2147483647";
      document.documentElement.appendChild(ta);
      ta.select();
      button.textContent = "Press Ctrl+C now";
    }
  });
  document.documentElement.appendChild(button);

  console.log(TAG, "ready");
})();
