---
name: thermonuclear-review
description: Deep, adversarial code review pass for a PR you already have checked out. Use for the "gauntlet" phase of a PR review, or any time a diff needs more scrutiny than a surface read — assume the diff is hiding something and go find it using the real repo, not just the patch text.
user-invocable: true
disable-model-invocation: false
---

# Thermonuclear review

A diff-only read catches typos and obvious logic slips. It misses the stuff that actually ships bugs: the caller that now gets a different value, the existing helper nobody reused, the test that was deleted instead of fixed, the migration that isn't backward compatible. This skill is the adversarial pass that goes looking for those, using the full checkout — not just the patch.

Assume you have a working checkout of the branch already (you're in a project session with the PR's code).

## 1. Build real context first

Before judging anything, read beyond the diff:

- Every file the diff touches — read the whole file, or at least the function/class, not just the changed lines.
- Every caller of anything the diff changes (signature, return shape, behavior, exported contract). Grep for it.
- Any existing helper, utility, or pattern elsewhere in the repo that does something similar — is this PR reinventing or diverging from it?
- Recent history on the touched files (`git log -p` / `git blame` on the hunks) — was this logic deliberately shaped that way before, and does the PR undo that reasoning?

## 2. Run the gauntlet passes

Go through each lens deliberately. Not every lens applies to every PR — skip what's genuinely not relevant, but don't skip a lens just because checking it is more work.

- **Correctness vs. intent**: does the diff actually do what the PR description claims? Walk the logic by hand for the main path and at least one edge case.
- **Edge cases & error handling**: empty/null/zero/huge inputs, partial failures, retries, timeouts. What happens when the new code's assumptions are violated?
- **Concurrency & ordering**: races, double-execution, out-of-order delivery, non-idempotent operations now callable twice.
- **Data integrity & migrations**: schema changes, backfills, serialization format changes — is there a path where old and new data/code coexist, and does that path work?
- **Backward compatibility**: API/contract changes, removed fields, changed defaults — who else calls this, and did they get updated?
- **Security**: injection, auth/authz checks still in place, secrets/credentials, input validation at trust boundaries, newly exposed surface area.
- **Performance & scale**: new N+1s, unbounded loops/queries, anything that was O(1) and is now O(n) on a hot path.
- **Test coverage**: do the tests the PR added actually exercise the claimed behavior, or just the happy path? Is anything load-bearing now untested because a test was weakened or deleted?
- **Observability & rollback**: can this be debugged in production if it's wrong? Is there a safe way back out (flag, revert, fallback)?

## 3. Actually run things

Don't just read — execute what the repo already gives you:

- Run the specific tests the PR claims to add/fix, plus the existing suite for the touched area (use the project's existing test runner — don't invent a new one).
- Run the project's existing linters/type-checkers on the touched files.
- Check CI status (`gh pr checks`) as the source of truth; debug a CI failure in the repo before trusting a shadow/local result that disagrees with it.

## 4. Triage, don't dump

Every finding gets a severity and a keep/dismiss call with a reason:

- **Keep** — real, verified, worth a question or a blocker. State why it matters (what breaks, for whom).
- **Dismiss** — noise, already handled elsewhere, or not actually triggerable. State why you're confident it's a non-issue — don't just wave it off.

Never paste raw tool/test output into the review. Synthesize: what you ran, what you found, what you kept, what you dismissed and why, and the current CI state.

## Anti-patterns

- Judging a PR from the diff text alone when behavior depends on callers or surrounding code you didn't read.
- Flagging something as a bug without checking whether it's actually reachable.
- Running the full gauntlet on a PR whose fundamental approach is already wrong — fix the shape first.
- Treating lint/bot noise as equivalent to a verified finding.
- Dumping raw command output instead of a synthesized call.
