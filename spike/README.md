# Interception spike (throwaway)

Answers one question before we build anything: **does the planned capture path still work on live LeetCode?**

It verifies:

1. LeetCode's `/submissions/detail/<id>/check/` calls go through `window.fetch` (not XHR) so a MAIN-world wrapper sees them.
2. The terminal `SUCCESS` response carries `status_msg` (`Accepted`, `Wrong Answer`, ...) — also tells us what failed attempts expose.
3. `submissionDetails` (GraphQL) returns code, timestamp, runtime, memory, language. Notes the timestamp unit.
4. `question(titleSlug)` returns frontend id, title, difficulty, tags.

## Run it

1. Chrome → `chrome://extensions` → enable Developer mode → **Load unpacked** → select this `spike/` folder.
2. Open `https://leetcode.com/problems/two-sum/` while signed in, open DevTools → Console, filter on `[spike`.
3. Submit a solution (try one wrong answer first, then an accepted one).
4. Copy the `[spike:main]` / `[spike:bridge]` console output back to Claude. Redact nothing sensitive: the spike only logs lengths, not your code.

Delete this folder once the findings are folded into `src/`.
