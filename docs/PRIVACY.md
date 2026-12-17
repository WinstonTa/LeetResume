---
title: LeetResume privacy policy
---

# LeetResume privacy policy

_Last updated: 17 December 2026_

LeetResume is a browser extension that saves your accepted LeetCode solutions, and your
notes about them, to a GitHub repository that you choose. It has **no server of its own**.
The author receives none of your data, and there is no analytics, advertising or tracking.

## What the extension reads

The extension runs only on LeetCode problem pages (`leetcode.com/problems/...` and contest
problem pages). There it:

- notices when you submit a solution, and the verdict LeetCode returns;
- reads your `csrftoken` cookie for leetcode.com, only to send it back to LeetCode with the
  two requests below;
- asks LeetCode, using your signed-in session, for that submission (your code, language,
  time, runtime and memory) and for the problem's number, title, difficulty and topics;
- records how many attempts you made, the verdicts of failed attempts, and the time since
  you opened the problem.

It does not read your LeetCode password, profile or old submissions, or LeetCode's test cases.

**Failed submissions.** By default their code is not stored or uploaded; only the verdicts go
with the accepted solution. If you switch on **Save missed attempts** in the popup, each
submission LeetCode does not accept is also committed to your repository: its code, language,
time, verdict, how many tests passed, the problem's details, and any notes you write about it.

## What is stored on your device

In the extension's local storage (`chrome.storage.local`), which is not synced between devices:

- your GitHub settings: repository, branch, timezone, and either the access token you pasted
  or the tokens from signing in with GitHub;
- solutions waiting to be uploaded, with their notes;
- note edits waiting to be uploaded;
- scratchpad drafts (the 50 most recent problems);
- the status of the last upload;
- your appearance, Developer mode and missed-attempts choices.

Tokens are stored **unencrypted**. Anyone who can read your browser profile can read them.

- **Sign in with GitHub** gives access only to the repositories you choose for the LeetResume
  GitHub App. Its token expires after 8 hours and is renewed automatically.
- **A pasted token** should be fine-grained, limited to one repository, with only
  **Contents: Read and write**.

Revoke either on GitHub if you lose the device.

## Developer mode

Off unless you switch it on in the popup. It shows the scratchpad button and a button that copies a troubleshooting log
to your clipboard: extension and browser version, the problem page's path, submission ids,
verdicts, attempts, timings and error messages. It leaves out your code and tokens. Nothing
is sent anywhere; you decide whether to paste it into a bug report.

## Where data goes

| Destination | What is sent | Why |
| --- | --- | --- |
| `leetcode.com` | The submission id and problem name, with your session | To look up your own submission |
| `api.github.com` | Your token, and the files to commit | To write to the repository you chose |
| `github.com/login` | The app's public id and your sign-in codes and renewal token | Only if you sign in with GitHub |

Nothing is sent anywhere else. A commit contains your solution code, your notes, problem
details, submission ids and times, attempts, failed verdicts, solving time, runtime and
memory figures, and your timezone. With **Save missed attempts** on, it also contains the code and
verdict of submissions that were not accepted.

**If your repository is public, all of that is public.** Choose a private repository if you
do not want that. GitHub's handling of the data is covered by
[GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

## Keeping and deleting data

- Removing the extension deletes everything it stored on your device.
- Files already committed stay in your repository until you delete them. Deleting a file
  does not remove it from the repository's history.
- **Sign out** in the popup deletes the sign-in tokens from your device. To withdraw access,
  revoke the app under GitHub Settings, Applications, or a pasted token under Developer settings.

## Limited use

The use of information received by LeetResume complies with the
[Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq),
including the Limited Use requirements. Data is used only to provide the feature described
above. It is not sold, shared for advertising, used to judge creditworthiness, or read by
the author.

## Changes and contact

Changes to this policy are made in this file, so its history is public. Questions:
[open an issue](https://github.com/WinstonTa/LeetResume/issues).
