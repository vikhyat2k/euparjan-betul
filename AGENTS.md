# Euparjan Betul — Agent Instructions

## Mandatory Rules
1. Follow `.agents/AGENTS.md` for workflow rules (`brainstorming`, `systematic-debugging`, `verification-before-completion`).
2. **Automatic `PROJECT_DOCS.md` Maintenance:** After every code, scraper, analytics, API, config, or module change, update `PROJECT_DOCS.md` (Quick Status Dashboard `Last Sync / Audit Date` + `Last Code Change`, affected Module/Policy/Verification sections, and Datewise Change Log). A local Git `post-commit` hook runs `scripts/update_project_docs.cjs` automatically on every commit as a safety net.
