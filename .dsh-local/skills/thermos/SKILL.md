---
name: thermos
description: "Launch both thermo-nuclear review subagents in parallel, then synthesize their findings. Use for thermos, double thermo review, or combined bug/security and code-quality branch audits."
disable-model-invocation: true
---

# Thermos

Run the two thermo review passes as independent subagents in parallel, then synthesize their results.

## Workflow

1. Determine the review scope from the user request, PR, current branch, or changed files.
2. Gather the diff and file/context excerpts needed for reviewers to evaluate the change without guessing. If the workspace has no `.git` directory, collect the explicit changed file list and relevant surrounding files instead of running `git diff`.
3. Ensure an authorized subagent route exists before delegating: use `select_subagent_model` if the user named a model, or ask the user to authorize a route. Never enable a disabled provider, use unauthorized defaults, or silently switch routes after a failure.
4. Launch both reviewers in the same assistant message (with `run_in_background: true` when supported) using `authorized_subagent` (with exact `provider` and `model`) or the authorized native subagent tool:
   - Reviewer 1 (security and correctness): include [`agents/thermo-nuclear-review-subagent.md`](agents/thermo-nuclear-review-subagent.md) plus the full rubric from `thermo-nuclear-review/SKILL.md`.
   - Reviewer 2 (maintainability and structure): include [`agents/thermo-nuclear-code-quality-review-subagent.md`](agents/thermo-nuclear-code-quality-review-subagent.md) plus the full rubric from `thermo-nuclear-code-quality-review/SKILL.md`.
5. Pass each subagent the same self-contained scope, workspace path, diff or changed-file contents, and read-only / no-commit / no-delegation constraints. Wait for both with `wait_agent` (never poll in a loop).
6. Verify findings against the actual code before reporting. Synthesize findings first, deduplicated across reviewers. Weight overlapping findings higher, resolve disagreements with evidence, and report verified findings via `report_findings` when available.

## DSH integration

CLDESH (DSH) has no `Task` tool or `subagent_type` parameter. Subagents do not share this conversation, so every child prompt must be self-contained with workspace path, files in scope, diff/excerpts, and explicit instructions not to spawn nested subagents or call `turn_summary`.

Follow the profile's explicit authorization policy (`select_subagent_model` and `authorized_subagent` for API routes, or the exact authorized native tool). Do not rely on unapproved defaults or inherited routes.

Do not run optional merge-ready or external-mutation flows unless the user explicitly requests them. Invoking Thermos does not authorize commits, pushes, pull requests, PR comments, or merges. After verifying and synthesizing both reviewers, prune completed subagents with `delete_subagents` (`only_verified: true`).
