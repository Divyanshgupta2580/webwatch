# Contributing to WebWatch

Thanks for helping! WebWatch is a small, self-hosted project, so the process is light.

## Getting set up

Requires Node.js 22.13 or newer.

```bash
git clone https://github.com/JosephWymanCode/webwatch.git
cd webwatch
npm install
npm run dev      # API on :8000 + dashboard with hot reload on :5173
npm test         # run before opening a PR
```

The [Development section of the README](README.md#development) has the project layout.

## Where to start

- Look for issues labelled [`good first issue`](https://github.com/JosephWymanCode/webwatch/labels/good%20first%20issue).
- Bug reports and store sites that don't work are very welcome (use the issue templates).
- For anything big, open an issue or a Discussion first so we can agree on the approach before you write code.

## Pull requests

1. Fork, then create a branch from `main`.
2. Keep the change focused: one fix or feature per PR.
3. Add or update tests in `server/` when you change behaviour.
4. Database changes need a new numbered migration in `server/src/db/migrations.ts`. Never edit an existing one.
5. New store readers go in `server/src/adapters/` and are registered in `adapters/index.ts`.
6. Run `npm test` and make sure it passes.

## Ground rules

- WebWatch must stay self-hostable with no accounts and no paid services required.
- Keep `robots.txt` respect on by default and keep checks polite.
- Be kind. Assume good faith.

By contributing you agree your work is released under the [MIT license](LICENSE).
