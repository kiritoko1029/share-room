# Repository Guidelines

## Project Structure & Module Organization

- `server/`: Node.js signaling server (Express + Socket.IO). Entry point: `server/index.js`. Core room logic: `server/roomManager.js`.
- `client/`: Static web client served by the server (`server/index.js` uses `express.static(..../client)`).
  - `client/js/`: browser modules (loaded via `<script>` tags; no bundler).
  - `client/css/`: styles.
- Tests:
  - `server/tests/unit/` and `server/tests/property/`
  - `client/tests/unit/` and `client/tests/property/`
- Specs/notes: `.kiro/specs/` (requirements/design/tasks).

## Build, Test, and Development Commands

Run commands from the relevant subfolder.

- Install deps:
  - `cd server; npm install` (or `pnpm install` if you prefer; lockfile is `server/pnpm-lock.yaml`)
  - `cd client; npm install`
- Run locally:
  - `cd server; npm start` (serves the client at `http://localhost:3000`)
  - `cd server; npm run dev` (Node 18+ watch mode)
- Lint:
  - `cd server; npm run lint`
  - `cd client; npm run lint`
- Tests:
  - `cd server; npm test` / `cd client; npm test`
  - Property tests only: `npm run test:property`

## Coding Style & Naming Conventions

- JavaScript: 2-space indentation, single quotes, semicolons (enforced by ESLint in `client/.eslintrc.json` and `server/.eslintrc.json`).
- Unused parameters: prefix with `_` to satisfy `no-unused-vars` (e.g., `function handler(_req, res) { ... }`).
- Test files: `*.test.js` (unit) and `*.property.test.js` (fast-check).

## Testing Guidelines

- Frameworks: Jest + fast-check. Jest configs: `client/jest.config.js` (jsdom) and `server/jest.config.js` (node).
- Keep tests deterministic; for property tests, tune `numRuns` only when needed and justify increases in the PR.

## Commit & Pull Request Guidelines

- Git history is not available in this checkout, so no existing convention could be inferred. Use Conventional Commits: `feat: ...`, `fix: ...`, `test: ...`, `docs: ...`, `chore: ...`.
- PRs should include: a clear description, steps to test locally, and (for UI changes) screenshots or a short screen recording.
- Avoid committing generated artifacts (especially `node_modules/` and coverage output).

## Agent-Specific Notes

- Prefer small, focused patches; don’t reformat unrelated code.
- Don’t edit files under `*/node_modules/`; change the source under `client/` or `server/` instead.
