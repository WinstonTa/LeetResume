# Contributing

Bug reports and small pull requests are welcome. For a larger change, open an issue first.

## Setup

Node 22 or later and pnpm, then `pnpm install`. `pnpm dev` runs the extension in a browser.

## Before opening a pull request

- Run `pnpm test`, `pnpm compile` and `pnpm build`.
- Add tests with any logic change, including the failure cases.
- Use the commit format `<type>/<scope>: <imperative description>`; see
  [GITHUB_BEST_PRACTICES.md](GITHUB_BEST_PRACTICES.md).
- Keep secrets out: tests use obviously fake tokens.

## Things that need discussion first

- **The data format** (`schema/`, `fixtures/` and the generated validator). Other programs
  read it. A change must stay compatible or bump the version, followed by `pnpm validator:build`.
- **Permissions and the pages the extension runs on.** `tests/manifest.test.ts` guards them.
