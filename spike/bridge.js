// ISOLATED world. Receives only a submission id from the page, then does the
// GraphQL lookups itself so nothing the page says is trusted for solution data.
(() => {
  const TAG = "[spike:bridge]";
  const CHANNEL = "leetresume-spike";

  const csrf = () => (document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/) || [])[1] || "";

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

  async function onVerdict(v) {
    console.group(TAG, "verdict", v.statusMsg, "submission", v.submissionId);
    console.log("check payload keys:", v.checkKeys);
    console.log("check summary:", v);
    if (!v.accepted) {
      console.groupEnd();
      return;
    }
    const sub = await gql("submissionDetails", SUBMISSION_QUERY, {
      submissionId: Number(v.submissionId),
    });
    const details = sub.json && sub.json.data && sub.json.data.submissionDetails;
    console.log("submissionDetails HTTP", sub.httpStatus, "errors:", sub.json && sub.json.errors);
    if (details) {
      console.log("  lang:", details.lang, "timestamp:", details.timestamp, "(unit: check magnitude)");
      console.log("  runtime/memory:", details.runtimeDisplay, details.memoryDisplay);
      console.log("  code length:", (details.code || "").length);
      console.log("  question stub:", details.question);
    }
    const slug =
      (details && details.question && details.question.titleSlug) ||
      (location.pathname.match(/\/problems\/([^/]+)/) || [])[1];
    if (slug) {
      const q = await gql("questionData", QUESTION_QUERY, { titleSlug: slug });
      console.log("question HTTP", q.httpStatus, "errors:", q.json && q.json.errors);
      console.log("  question:", q.json && q.json.data && q.json.data.question);
    }
    console.groupEnd();
  }

  window.addEventListener("message", (event) => {
    // Same-window only: ignore frames and other origins.
    if (event.source !== window || event.origin !== location.origin) return;
    const d = event.data;
    if (!d || d.channel !== CHANNEL || d.type !== "verdict") return;
    onVerdict(d.payload).catch((err) => console.error(TAG, err));
  });

  console.log(TAG, "ready");
})();
