---
name: review-pr
description: >-
  Dusty's PR review workflow. Runs the full review of one PR in the current session (local project session or cloud session) and reports in Dusty's voice. Triggers on "review PR 123", "review <owner/repo>#123", "review <PR URL>", or "run the review-pr skill for <PR URL>". High-level approach call first, then a thermonuclear-review deep gauntlet, then reviewer questions, then a stamp recommendation. Report-only by default: never comment, approve, request changes, or push without Dusty's explicit go-ahead. Creating a dedicated session per PR is kickoff-review's job, not this skill's.
user-invocable: true
disable-model-invocation: false
---

# Reviewer workflow for "review xxx"

This skill does the review itself, in the current session. It never creates, forks, or routes to other sessions. When Dusty asks for a review from his home/coordinator conversation, `kickoff-review` launches a dedicated session per PR and that session runs this skill. If you're in that home conversation and `kickoff-review` is available, use it instead of reviewing inline.

High-level first. Gauntlet only after the approach holds up. Questions next. Stamp last.

Write every review in Dusty's voice: load the `dusty-voice-profile` skill before drafting.

## 0. Resolve the PR

Parse what Dusty gave you:

- A full GitHub URL (`github.com/<owner>/<repo>/pull/<n>`) → owner/repo/number are all explicit.
- `owner/repo#123` or `owner/repo PR 123` → explicit.
- A bare number ("review 123") → use the current session's repository. Only ask if the session has no repo or more than one is plausible.

Scope all GitHub commands to the resolved repository (`--repo <owner/repo>`).

## 1. Make sure the checkout is the PR

Check whether the current checkout is the PR head (`gh pr view <N> --json headRefName,headRefOid` vs. `git rev-parse HEAD`). If it isn't and the working tree is clean, run `gh pr checkout <N>`. If the tree has uncommitted changes, don't touch it; review from `gh pr diff` and `gh api` file reads and say so in the Gauntlet section.

## 2. Review

Report-only: do not post PR comments, approve, request changes, modify repository files, commit, or push unless Dusty explicitly asks. The own-draft readiness rule below is the only default remote mutation.

Read `gh pr view <N> --json title,body,author,files,url,headRefName,baseRefName,isDraft,comments,reviews`, `gh pr diff <N>`, and `gh pr checks <N>`. Read the real diff and existing review comments, including inline review threads. Never review from the title alone.

Work in this order. Post the high-level review as soon as it is ready, then the full review when done:

1. HIGH-LEVEL (send this back as soon as you have it, marking Gauntlet/Questions/Stamp as pending):
   - What it's trying to fix: the problem in the author's terms, checked against the diff. Say so if the description and diff disagree.
   - How it solves it: the actual mechanism, not the pitch. Name the main files/surfaces.
   - Approach: sound (right problem, right layer, no obviously simpler path) / acceptable (works, with a named tradeoff) / wrong-tree (wrong problem, or a better route exists — name it concretely: existing helper, smaller diff, different layer).
   - If wrong-tree: stop here, send this back, and wait. Do not run the gauntlet on a PR whose shape is the issue.
   - If this is Dusty's own draft PR and the approach is sound/acceptable, run `gh pr ready <N>` before continuing so CI and checks start running.

2. GAUNTLET (only if approach is sound/acceptable): load and follow the `thermonuclear-review` skill against this PR's diff and surrounding code. You have a full checkout — use it: read the code the diff touches in context, run the project's existing tests/linters that are relevant, check `gh pr checks <N>` as the source of truth for CI. Synthesize findings by severity/confidence; don't paste raw tool output.

3. QUESTIONS: write 4-8 questions a careful reviewer should ask about this change, then answer each yourself from the diff and surrounding code. Prefer questions whose answer could change the stamp (system of record and blast radius if wrong, what existing path should've been reused, what's now true that used to be false, what's untested that can actually break, operational/privacy blast radius).

4. STAMP: one of exactly these labels, with a one-line why:
   - "Ready to stamp": no blockers, CI green or clearly unrelated, approach holds.
   - "Ready — leave author comments": shippable, but there are named non-blocking comments for the PR author. Do not post them — just list them. Only post if Dusty later says stamp/approve/send.
   - "Not ready": named blockers, listed, that must change first.
   State pending CI or missing essential verification explicitly; never imply unrun checks passed or unexplained failures are unrelated. Never use a vague "ready with comments" — always say who the comments are for. Private notes for Dusty only (not PR comments) go in a separate "Notes for Dusty" section.

Ignore the FedRAMP review gate when evaluating CI and the stamp. It is optional and will almost always be missing on PRs for now. Do not flag its absence or status as a blocker, missing essential verification, or an author action item, and do not wait for it. This exception applies only to the FedRAMP review gate; continue evaluating all other checks and substantive security/compliance findings normally.

CRITICAL — final message rule: whichever message you send last must always be the complete structured review (see shape below), never a short CI-only or status-only note. If CI or anything else changes after you've sent a stamp, redraft and resend the FULL review as your new final message — don't tack on a one-liner after the real report.

Output shape for every review message you send (fill in what's ready, mark the rest _pending_):

## Review: <owner/repo> PR #<N>. <Title>
<url>

### What it's trying to fix
### How it solves it
### Approach
**sound | acceptable | wrong-tree**: one line, plus better route/tradeoff if relevant

### Gauntlet
short synthesis: what you ran, what you found, what you dismissed and why, CI state

### Questions
1. **question** — answer from the code
2. ...

### Stamp
**Ready to stamp | Ready — leave author comments | Not ready**: one line why

(optional) ### Notes for Dusty
private notes only — never PR comments

## Delivery

Deliver each high-level and final review in this session as plain chat text. Never a file attachment, never posted anywhere external, and never sent to another session.

## "Fix it" on his own PRs

When Dusty asks to fix review findings on a PR he authored, apply the concrete kept findings here on the PR branch, commit and push only when he asks, then re-check the delta and send an updated full review with a new stamp.

## Anti-patterns

- Creating or routing to another session instead of reviewing here.
- Waiting for the deep gauntlet before sending the high-level call.
- Deep-diving the diff before making the approach call — shape first.
- Running the gauntlet on a wrong-tree PR.
- Posting PR comments, approving, or pushing because the review "felt done."
- Inventing blockers that weren't actually verified.
- Ending the last message on a short CI/status note instead of the full review.
- Writing a long essay — Dusty reviews a lot of these, keep it tight.
