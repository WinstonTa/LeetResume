// MAIN world. Deliberately tiny: it only *observes* LeetCode's own traffic and
// forwards the submission id. It never alters a request or response.
(() => {
  // Mirror every log line into a hidden <pre> (the DOM is shared between worlds)
  // so one console command can copy the whole run. See spike/README.md.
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
  const TAG = "[spike:main]";
  const CHANNEL = "leetresume-spike";
  // LeetCode now polls /submissions/detail/<id>/v2/check/ (older: .../check/).
  const CHECK_RE = /\/submissions\/detail\/(\d+)\/(?:v2\/)?check\/?/;
  const SUBMIT_RE = /\/problems\/([^/]+)\/submit\/?/;
  const seenTerminal = new Set();
  const seenPaths = new Set();
  const seenOps = new Set();

  // Probe other channels a verdict could arrive on (workers, sockets, SSE).
  for (const name of ["Worker", "SharedWorker", "WebSocket", "EventSource"]) {
    const Orig = window[name];
    if (!Orig) continue;
    window[name] = new Proxy(Orig, {
      construct(target, args, newTarget) {
        console.log(TAG, name, "created:", String(args[0]).slice(0, 200));
        return Reflect.construct(target, args, newTarget);
      },
    });
  }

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
    // Learn the v2 payload shape (truncated; contains verdict data, not your code).
    try {
      console.log(TAG, "check body", JSON.stringify(body).slice(0, 700));
    } catch {}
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
            else {
              console.log(TAG, "submit response", url, body);
              if (body && body.submission_id) {
                post("submitted", { submissionId: String(body.submission_id), slug: submit[1] });
              }
            }
          })
          .catch(() => {});
      }
      // Traffic probe: which same-origin paths and GraphQL operations does the page use?
      const path = url.split("?")[0];
      if ((url.startsWith("/") || url.startsWith(location.origin)) && !seenPaths.has(path)) {
        seenPaths.add(path);
        console.log(TAG, "fetch path", path);
      }
      if (/\/graphql/.test(url) && args[1] && typeof args[1].body === "string") {
        try {
          const op = JSON.parse(args[1].body);
          const name = Array.isArray(op) ? op.map((o) => o.operationName).join(",") : op.operationName;
          if (!seenOps.has(name)) {
            seenOps.add(name);
            console.log(TAG, "graphql op", name);
          }
        } catch {}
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
