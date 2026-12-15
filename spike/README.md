# Interception spike (throwaway)

Answers one question before we build anything: **does the planned capture path work on live LeetCode?**

## Findings so far

- **Round 1:** the submit request (`POST /problems/<slug>/submit/`) goes through `window.fetch` and returns `{ submission_id }`, so a MAIN-world wrapper can detect the moment of submission.
- **Round 2:** verdict polling is also a `fetch`, but to `/submissions/detail/<id>/v2/check/` (not `/check/`). `submissionDetails` returned `statusCode 16` about 130 ms after submit for both a wrong and an accepted solution, so 16 means "still judging", not a verdict. The page also creates a blob Worker (purpose unknown).

## Round 3 verifies

1. The `/v2/check/` response body: does it carry the verdict, runtime and memory directly?
2. How long `statusCode 16` lasts, and the terminal codes after it (expected 11 wrong, 10 accepted).
3. For an accepted submission: `submissionDetails` fields (code length, timestamp and its unit, language, runtime, memory) and the `question(titleSlug)` fields (frontend id, title, difficulty, tags).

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
