# Releasing

## Before the first submission

1. Revoke any token used during development and create a fresh one.
2. Check that `core/auth/config.ts` names your GitHub App ([about the app](GITHUB_APP.md)).
3. Register a [Chrome Web Store developer account](https://chrome.google.com/webstore/devconsole) (one-time fee).
   Turn on 2-Step Verification for that Google account (required to publish), set the
   publisher name and verify the contact email. The account's email cannot be changed later.
4. Publish this repository, then host the privacy policy: GitHub, Settings, Pages, deploy
   from `main`, folder `/docs`. The policy is then at
   `https://winstonta.github.io/LeetResume/PRIVACY`. Everything else in `docs/` is published too.

## Each release

1. Set `version` in `package.json`. The store rejects a version it has already seen.
2. Add an entry to [`CHANGELOG.md`](../CHANGELOG.md).
3. Verify from a clean install:

   ```powershell
   pnpm install --frozen-lockfile
   pnpm test
   pnpm compile
   pnpm zip
   ```

   The upload is `.output/leetresume-<version>-chrome.zip`.
4. Try that build in Chrome (**Load unpacked** on `.output/chrome-mv3`): submit a wrong then
   an accepted solution, save notes, check the commit, edit a note from the popup.
5. If the UI changed, refresh the screenshots with `pnpm build; pnpm screenshots`.
6. In the developer dashboard, upload the zip, check the
   [listing](store-listing.md) is current, and submit for review. For the first release,
   consider **Unlisted** visibility to beta test from a real store install before going public.
7. Once published, tag the commit that was built:

   ```powershell
   git tag -a v0.1.0 -m "LeetResume 0.1.0"
   ```

A change to `permissions` or to the pages the extension runs on can disable it for existing
users until they approve. `tests/manifest.test.ts` fails when either changes; update the
justifications in the listing at the same time.
