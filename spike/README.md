# Interception spike (throwaway)

Answers one question before we build anything: **does the planned capture path work on live LeetCode?**

## Findings so far

- **Round 1:** the submit request (`POST /problems/<slug>/submit/`) goes through `window.fetch` and returns `{ submission_id }`, so a MAIN-world wrapper can detect the moment of submission.
- **Round 2:** verdict polling is also a `fetch`, but to `/submissions/detail/<id>/v2/check/` (not `/check/`). `submissionDetails` returned `statusCode 16` about 130 ms after submit for both a wrong and an accepted solution, so 16 means "still judging", not a verdict. The page also creates a blob Worker (purpose unknown).

## Round 3 results (confirmed on live LeetCode, 2026-12-15)

- **The page's own check polling is enough.** `/submissions/detail/<id>/v2/check/` returns `{"state":"PENDING"}` until the judge finishes (about 2.5 to 3.5 s here), then a full body with `state: "SUCCESS"`, `status_msg` (`Wrong Answer`, `Accepted`, ...), `status_code` (11, 10), `lang` slug, `status_runtime`, `status_memory`, `runtime_percentile`, `memory_percentile`, `total_correct`, `total_testcases`, `question_id` and `submission_id`. It does not contain the user's code, the title, or the slug (the slug comes from the submit URL).
- **Our own polling works too, as a fallback.** `submissionDetails` returns `statusCode 16` while judging (confirmed: pending, not an error), then 11 or 10. It matched the check endpoint's verdict both times.
- **`submissionDetails.timestamp` is Unix seconds** (1797343240 = 2026-12-15 14:00 UTC); `task_finish_time` in the check body is milliseconds.
- **Accepted-only details work:** `lang {name: "python3", verboseName: "Python3"}`, `runtimeDisplay "1 ms"`, `memoryDisplay "20.3 MB"`, the code, and `question(titleSlug)` returns `questionFrontendId`, `title`, `difficulty`, `topicTags [{name, slug}]`.
- **Wrong-answer bodies include the failing test case** (`last_testcase`, `expected_output`, `code_output`). We should not store these by default.
- **Fragility is real:** the check URL already changed once (`/check/` to `/v2/check/`). Use a tolerant pattern and keep the polling fallback.
- **Not verified:** the Run button, contest URLs, languages other than Python3, SQL problems, premium problems, multiple tabs, and network failures.

## Run it

1. Chrome → `chrome://extensions` → enable Developer mode → **Load unpacked** (or press the reload icon if already loaded) → select this `spike/` folder.
2. Open the problem below while signed in and **reload the page once**.
3. Submit the wrong solution, wait about 10 seconds, then submit the accepted one. Use **Submit**, not Run.
4. Click the **Copy spike log** button at the bottom-right of the page, then paste into Claude. If the clipboard is blocked, a text box appears with the log selected: press Ctrl+C. The spike logs code length only, never your code.

## Test problem: Two Sum

URL: <https://leetcode.com/problems/two-sum/> (language: Python3)

**1. Wrong submission** (expected: Wrong Answer). It inserts the current value before checking, so `nums = [3,2,4], target = 6` returns `[0, 0]`:

```python
class Solution:
    def twoSum(self, nums: List[int], target: int) -> List[int]:
        seen = {}
        for i, x in enumerate(nums):
            seen[x] = i
            if target - x in seen:
                return [seen[target - x], i]
        return []
```

**2. Accepted submission** (expected: Accepted). The only change is checking the map before inserting:

```python
class Solution:
    def twoSum(self, nums: List[int], target: int) -> List[int]:
        seen = {}
        for i, x in enumerate(nums):
            if target - x in seen:
                return [seen[target - x], i]
            seen[x] = i
        return []
```

Optional: submit the wrong one twice before the accepted one to get `attempts: 3`.

Delete this folder once the findings are folded into the real extension.
