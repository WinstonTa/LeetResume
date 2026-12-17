# Chrome Web Store listing draft

Copy these into the developer dashboard. Check the two URLs exist before submitting.

## Store listing tab

**Name:** LeetResume

**Summary** (132 characters max, taken from the manifest):

> Captures your accepted LeetCode solutions and your thought process, and syncs them to GitHub.

**Category:** Developer Tools · **Language:** English

**Description:**

> LeetCode keeps your solutions, but not why you wrote them that way. LeetResume saves both
> to a GitHub repository you own.
>
> When a submission is accepted, a small panel asks for your reasoning: thought process,
> pattern, time and space complexity, takeaway. You have 90 seconds, longer while you type,
> or you can skip. The solution and your notes then land in one commit, with a README table
> and a machine-readable index of everything you have solved.
>
> - Optionally, save missed attempts too, numbered, so the path to the answer is on record
> - An optional scratchpad on problem pages (Developer mode), to think out loud while solving
> - Edit notes for any solved problem later, from the toolbar
> - Solves wait safely on your device if you are offline or not set up yet
> - Light and dark themes, and a troubleshooting log for bug reports (Developer mode)
> - No LeetResume server, no analytics: data goes from your browser to your repository
>
> You need a GitHub account and a repository. Sign in with GitHub and choose that repository,
> or paste an access token limited to it. Only submissions made after installing are saved.
>
> LeetResume is an independent project, not affiliated with or endorsed by LeetCode or GitHub.

**Icon:** `public/icon/128.png` · **Screenshots:** `docs/store-assets/1-notes-panel.png`,
`2-popup.png`, `3-setup.png` · **Small promo tile:** `docs/store-assets/promo-tile-440x280.png`

**Homepage URL:** https://github.com/WinstonTa/LeetResume
**Support URL:** https://github.com/WinstonTa/LeetResume/issues

## Privacy practices tab

**Single purpose:**

> Save the user's LeetCode solutions, with the user's notes about them, to a GitHub
> repository the user chooses. Failed attempts are included only if the user switches that on.

**Permission justifications:**

| Item | Justification |
| --- | --- |
| `storage` | Keeps the user's GitHub settings, scratchpad drafts, and solutions waiting to be uploaded, so none are lost. |
| `alarms` | Uploads a held solution when its note-taking window ends and retries uploads that failed. |
| Optional host access (`github.com/login/*`) | Requested when the user clicks "Sign in with GitHub", to run GitHub's device sign-in. |
| Host access (`leetcode.com/problems/*`, `leetcode.com/contest/*/problems/*`) | Detects the user's own submissions on problem pages, reads the submitted solution, and shows the notes panel. |

The interceptor content script runs in the page's main world. If asked why: it only
observes the page's own submit and result requests to learn that a submission happened;
it changes no request or response.

**Remote code:** No. All code is in the package.

**Data collected** (tick these): Authentication information (GitHub tokens, stored
locally and sent only to GitHub) · Website content (solution code and problem details) ·
User activity (submission times and attempts). Tick the three "I certify" statements.

**Privacy policy URL:** the published copy of `docs/PRIVACY.md`.

## Test instructions for the reviewer

> Needs a free LeetCode account and a GitHub repository. In the toolbar popup, sign in with
> GitHub and choose the repository (or paste a fine-grained token with Contents: Read and
> write), then open
> https://leetcode.com/problems/two-sum/, submit a correct solution, and the notes panel
> opens. Press "Save & sync" and the commit appears in the repository.

Do not put a real token in the form.
