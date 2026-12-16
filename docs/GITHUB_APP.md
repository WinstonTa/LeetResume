# Registering the GitHub App

The published extension uses the [LeetResume app](https://github.com/apps/leetresume). Register
your own only if you fork the project.

1. Open [New GitHub App](https://github.com/settings/apps/new).
2. Fill in:
   - **GitHub App name:** `LeetResume` (names are unique across GitHub, so pick another if taken).
   - **Homepage URL:** the repository URL.
   - **Callback URL:** leave empty.
   - **Expire user authorization tokens:** keep ticked.
   - **Enable Device Flow:** tick.
   - **Webhook, Active:** untick.
3. **Repository permissions:** set **Contents** to **Read and write**. Metadata is added
   automatically. Grant nothing else.
4. **Where can this GitHub App be installed?** Any account.
5. Create the app. Do **not** generate a client secret or a private key; neither is used.
6. Put the **Client ID** (not the App ID) and the URL name (the last part of
   `github.com/apps/<slug>`) in [`core/auth/config.ts`](../core/auth/config.ts). Both are public.
7. Run `pnpm build`, load the extension, and sign in.

## How sign-in works

The popup asks the background worker to start GitHub's device flow. The worker shows a code,
waits for approval and stores an 8-hour access token with a single-use refresh token. It renews
them just before a sync. After 6 months without use the user signs in again. Code:
[`core/auth/`](../core/auth).
