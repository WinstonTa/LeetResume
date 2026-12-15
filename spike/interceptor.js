// MAIN world. Deliberately tiny: it only *observes* LeetCode's own traffic and
// forwards the submission id. It never alters a request or response.
(() => {
  const TAG = "[spike:main]";
  const CHANNEL = "leetresume-spike";
  const CHECK_RE = /\/submissions\/detail\/(\d+)\/check\/?/;
  const SUBMIT_RE = /\/problems\/([^/]+)\/submit\/?/;
  const seenTerminal = new Set();

  const urlOf = (input) => {
    try {
      if (typeof input === "string") return input;
      if (input instanceof URL) return input.href;
      return input && input.url ? input.url : String(input);
    } catch {
      return "";
    }
  };

  const post = (type, payload) =>
    window.postMessage({ channel: CHANNEL, type, payload }, window.location.origin);

  const handleCheck = (id, body) => {
    // Pending polls have state PENDING/STARTED; only a terminal SUCCESS carries a verdict.
    console.log(TAG, "check poll", id, body && body.state, body && body.status_msg);
    if (!body || body.state !== "SUCCESS") return;
    if (seenTerminal.has(id)) return;
    seenTerminal.add(id);
    post("verdict", {
      submissionId: id,
      statusMsg: body.status_msg,
      accepted: body.status_msg === "Accepted",
      // Extra keys are logged so we learn what the check payload really contains.
      checkKeys: Object.keys(body),
      statusRuntime: body.status_runtime,
      statusMemory: body.status_memory,
      lang: body.lang,
      totalCorrect: body.total_correct,
      totalTestcases: body.total_testcases,
    });
  };

  // ---- fetch wrapper -------------------------------------------------------
  const origFetch = window.fetch;
  window.fetch = function (...args) {
    const url = urlOf(args[0]);
    const promise = origFetch.apply(this, args);
    try {
      const check = CHECK_RE.exec(url);
      const submit = SUBMIT_RE.exec(url);
      if (check || submit) {
        promise
          .then((res) => res.clone().json())
          .then((body) => {
            if (check) handleCheck(check[1], body);
            else console.log(TAG, "submit response", url, body);
          })
          .catch(() => {});
      }
      if (/\/graphql/.test(url)) {
        console.log(TAG, "graphql via fetch");
      }
    } catch (err) {
      console.warn(TAG, "wrapper error (swallowed)", err);
    }
    return promise;
  };

  // ---- XHR probe: tells us whether LeetCode uses XHR for any of this --------
  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    try {
      if (CHECK_RE.test(String(url)) || SUBMIT_RE.test(String(url))) {
        console.warn(TAG, "XHR used for", method, url, "- fetch wrapper alone is NOT enough");
      }
    } catch {}
    return origOpen.call(this, method, url, ...rest);
  };

  console.log(TAG, "installed");
})();
