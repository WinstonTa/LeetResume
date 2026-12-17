<div align="center">

<img src="public/icon/128.png" alt="" width="96" height="96">

# LeetResume

**Your LeetCode solutions, and the thinking behind them, committed to your own GitHub.**

[![CI](https://github.com/WinstonTa/LeetResume/actions/workflows/ci.yml/badge.svg)](https://github.com/WinstonTa/LeetResume/actions/workflows/ci.yml)
![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6)
[![License: MIT](https://img.shields.io/badge/License-MIT-green)](LICENSE)

[Install](#install) · [Set up](#set-up) · [Use](#use) · [Your data](#your-data) · [How it works](#how-it-works) · [Contributing](CONTRIBUTING.md)

</div>

When a submission is accepted, a small panel asks how you got there. Your code and your notes
then land in one commit in a repository you own. There is no LeetResume server: the data goes
from your browser to GitHub.

![The notes panel after an accepted submission, on a placeholder page](docs/store-assets/1-notes-panel.png)

## Features

- **One commit per solve**, with a README table and a machine-readable index.
- **Missed attempts, if you want them**: each wrong answer committed and numbered, so the path to
  the solution is on record.
- **A scratchpad while solving** (turn on Developer mode), so you can think out loud.
- **Notes you can edit later**: pattern, time and space complexity, takeaway.
- **Sign in with GitHub**, limited to the repositories you choose.
- **Nothing gets lost.** Solves wait on your device while you are offline and retry.
- **Light and dark themes**, and an opt-in Developer mode for bug reports.

<table>
<tr>
<td width="50%"><img src="docs/store-assets/3-setup.png" alt="Setting up, in the light theme"></td>
<td width="50%"><img src="docs/store-assets/2-popup.png" alt="Editing notes, in the dark theme, with sample data"></td>
</tr>
</table>

## Install

LeetResume is not on the Chrome Web Store yet. To build it, you need Chrome 111 or later,
[Node](https://nodejs.org) 22 or later and [pnpm](https://pnpm.io).

```powershell
git clone https://github.com/WinstonTa/LeetResume.git
```

```powershell
cd LeetResume
```

```powershell
pnpm install
```

```powershell
pnpm build
```

Then open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and
select the `.output/chrome-mv3` folder. Reload any LeetCode tab you already had open.

## Set up

[Create a repository](https://github.com/new) for your solutions. An empty one is fine.
Public means anyone can read your solutions and notes. Then click the LeetResume toolbar icon.

**Sign in with GitHub:**

1. Click **Sign in with GitHub** and allow the permission it asks for.
2. Copy the code, open GitHub and enter it. Only enter a code LeetResume has just shown you.
3. Follow **Choose which repositories LeetResume can use** and select your repository.
4. Back in the popup, press **Refresh list**, pick the repository and **Save**.

**Or use an access token:**

1. [Create a fine-grained token](https://github.com/settings/personal-access-tokens/new) with
   **Only select repositories** set to your repository, and **Contents: Read and write**.
2. Enter `owner/repo` and the token, press **Test connection**, then **Save**.

## Use

- **While solving**, switch on **Developer mode** in the popup, then open **Notes** at the
  bottom right of a problem page and think out loud. The scratchpad saves as you type.
- **Submit** as usual. Once accepted, the panel shows your scratchpad as the thought process
  and asks for pattern, time and space complexity, and a takeaway.
- **Save & sync**, or **Skip**. Left alone, the solve uploads by itself after about 90
  seconds. Typing extends the wait, up to 15 minutes after the submission.
- **Edit later** from the popup, under **Notes for solved problems**.

Only submissions made after you install are saved; there is no import of past ones.

### Missed attempts

Switch on **Save missed attempts** in the popup and every submission LeetCode rejects gets its
own commit, such as `attempt #2: 1. Two Sum (Wrong Answer, python3)`. The problem's folder
gets a numbered history, and the numbers start again after each accept. The notes panel opens
after a miss too, so you can record what went wrong. Misses never count as
solves. It is off by default; in a public repository, anyone can read them.

## Your data

```
README.md                          a table of everything solved, between markers
leetcode-index.json                every problem, solve and note
problems/0001-two-sum/solution.py  the latest code, one file per problem and language
problems/0001-two-sum/attempts/    the code of each saved attempt, never overwritten
problems/0001-two-sum/README.md    numbered history, only for problems with saved misses
```

An abridged `leetcode-index.json`:

```json
{
  "version": 1,
  "timezone": "America/Los_Angeles",
  "problems": {
    "two-sum": {
      "frontendId": "1",
      "title": "Two Sum",
      "difficulty": "Easy",
      "tags": ["Array", "Hash Table"],
      "solutions": { "python3": { "path": "problems/0001-two-sum/solution.py" } },
      "notes": { "pattern": "hash-map", "takeaway": "One pass, look up the complement." }
    }
  },
  "activity": [{
    "slug": "two-sum", "date": "2026-06-09", "lang": "python3", "attempts": 2,
    "path": "problems/0001-two-sum/attempts/1400000001.py",
    "notes": { "takeaway": "One pass, look up the complement." }
  }]
}
```

Only the part of `README.md` between the `LEETRESUME` markers is rewritten; the rest of your
text is left alone. Each sync is one commit, such as `solve: 1. Two Sum (Easy, python3)`, and
it never force-pushes.

The full format is defined by [`schema/leetcode-index.schema.json`](schema/leetcode-index.schema.json).
`version` changes only for breaking changes, and readers must reject versions they do not
know. The schema also rejects unknown fields, so readers need the matching schema when a field
is added.

### Privacy

No server, no analytics. Your GitHub tokens are stored unencrypted in the extension's local
storage and sent only to GitHub, so give access to just the one repository. Details:
[privacy policy](docs/PRIVACY.md).

## Troubleshooting

| What you see | What to do |
| --- | --- |
| Nothing happens on submit, or no **Notes** button with Developer mode on | Reload the LeetCode tab. Tabs opened before installing or updating the extension are not connected. |
| "Solve not saved" | Reload the tab and submit again. If it repeats, LeetCode may have changed: see [maintenance notes](docs/MAINTENANCE.md). |
| "GitHub rejected the token" | Sign out and sign in again, or create a new token and save it. |
| "does not have permission" | Signed in: add the repository under **Choose which repositories**. Token: give it **Contents: Read and write**. |
| "Repository or branch not found" | Check `owner/repo`, the branch, and that the token includes that repository. |
| "leetcode-index.json ... is not valid" | It was edited into an invalid state and left untouched. Fix it or delete it, then **Sync now**. |
| Offline, rate limit or GitHub errors | Nothing to do. Solves stay queued and retry. |

## Development

```powershell
pnpm dev
```

```powershell
pnpm test
```

```powershell
pnpm compile
```

```powershell
pnpm build
```

To collect a log for a bug report, switch on **Developer mode** in the popup; it never
includes your code. See [CONTRIBUTING.md](CONTRIBUTING.md).

## How it works

```
page script          content script                 background worker        GitHub
sees submit and ──►  asks LeetCode for the     ──►  queues, holds for  ──►  one atomic commit
verdict requests     accepted submission            notes, syncs            (Git Data API)
```

- **The page is not trusted.** Its messages only trigger a lookup; what is stored comes from LeetCode's own API.
- **Safe to repeat.** Solves are applied by submission id, so retries never duplicate.
- **Testable.** Capture and sync logic in [`core/`](core) has no browser dependencies and runs against a fake GitHub.

## Why I built this

I originally just wanted a way to track all my LeetCode submissions in an organized, traceable
manner that I could easily find later. I've come to love GitHub because of its robust version
control system, which I've come to appreciate the more I mature as a software developer.

This project also speaks to me personally because it is a tool that I genuinely want to use
myself, not something I made as a generic product in some kind of hackathon that I would forget
about. I have a genuine incentive to keep developing it, as I and many friends I know continue
on the difficult job hunt that is characteristic of the tech industry, and LeetCode happens to
be one of the biggest qualifiers for those applying to Big Tech internships and full-time roles.

**To recruiters:** I built this as a product that I could proudly publish to the world, using my
experience with AI-assisted agentic development to iterate rapidly and solve a problem that I
actually had in my day-to-day life. I hope publishing it on the Chrome Web Store will help
others solve the same problem. It is one of my first experimental forays into developing
software not just for myself, but for others who share my use cases.

LeetCode keeps your solutions but not your reasoning, and a repository of bare solution files
shows that a problem was solved, not how the person thinks. So LeetResume captures the thinking
while it is fresh and keeps it next to the code, where a companion site,
[LeetWinston](https://github.com/WinstonTa/LeetWinston), can present it as a portfolio.

Some decisions behind it:

- **Your repository is the database.** No accounts, no hosting, nothing to trust but GitHub.
- **Record facts, derive the rest.** Totals and streaks are computed by readers, so they never go stale.
- **Never lose a solve.** It is written to a durable queue before anything else happens.

## Roadmap

- Chrome Web Store release
- Importing past submissions, if users ask for it

## License

[MIT](LICENSE)
