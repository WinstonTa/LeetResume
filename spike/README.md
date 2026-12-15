# Interception spike (throwaway)

Answers one question before we build anything: **does the planned capture path work on live LeetCode?**

## Findings so far

- **Round 1:** the submit request (`POST /problems/<slug>/submit/`) goes through `window.fetch` and returns `{ submission_id }`, so a MAIN-world wrapper can detect the moment of submission. No `/submissions/detail/<id>/check/` traffic was seen, so the original "watch the check endpoint" plan is unreliable.

## Round 2 verifies

1. How the verdict reaches the page: v2 logs same-origin fetch paths, GraphQL operation names, and creation of Workers, WebSockets and EventSources.
2. Whether polling `submissionDetails` ourselves after the submit response works, how long until a terminal `statusCode` appears, and what a pending submission looks like.
3. `submissionDetails` fields: code, timestamp (and its unit), runtime, memory, language.
4. `question(titleSlug)` fields: frontend id, title, difficulty, tags.

## Run it

1. Chrome → `chrome://extensions` → enable Developer mode → **Load unpacked** (or press the reload icon if already loaded) → select this `spike/` folder.
2. Open `https://leetcode.com/problems/two-sum/` while signed in, **reload the page once**, open DevTools → Console, filter on `[spike`.
3. Submit a wrong solution, then an accepted one. Use **Submit**, not Run.
4. Copy the whole run to your clipboard by pasting this into the DevTools console, then paste the result to Claude:

   ```js
   copy(document.getElementById('__spike_log').textContent)
   ```

   (If `copy` is unavailable, use `console.log(document.getElementById('__spike_log').textContent)` and select the output.) The spike logs code length only, never your code.

Delete this folder once the findings are folded into the real extension.
