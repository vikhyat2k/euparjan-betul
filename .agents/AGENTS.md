# Agent Workflow Rules (All Projects)

## Mandatory Process Rules

### 1. New Features / Behavior Changes
- **Rule**: ALWAYS invoke the `brainstorming` skill before writing code or planning.
- **Action**: Explore requirements, understand the *why*, evaluate multiple approaches, and size the work before entering plan mode or writing implementation code.

### 2. Bug Fixes / Test Failures
- **Rule**: ALWAYS invoke the `systematic-debugging` skill. Find the root cause first before proposing or touching any fix.
- **The Iron Law**: `NO FIXES WITHOUT ROOT CAUSE INVESTIGATION FIRST`. Symptom fixes without confirmed root causes are strictly forbidden. Complete Phase 1 (Root Cause Investigation) before writing or suggesting fixes.

### 3. Completion Check
- **Rule**: ALWAYS use `verification-before-completion` with evidence before declaring a task resolved.
- **Action**: Run verification commands (automated tests, diffs, live checks), confirm successful output with tangible evidence, and verify edge cases before claiming any fix or feature is complete.

### 4. Automatic Master Documentation Sync (`PROJECT_DOCS.md`)
- **Rule**: ALWAYS keep `PROJECT_DOCS.md` up to date automatically after every code, scraper, analytics, API, config, or module change.
- **Action**: Before declaring any task complete, update `PROJECT_DOCS.md` (Quick Status Dashboard `Last Sync / Audit Date` + `Last Code Change`, affected Module/Policy/Verification sections, and prepend a Datewise Change Log entry) — or run `node scripts/update_project_docs.cjs` after committing so it never drifts out of date.
