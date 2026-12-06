---
name: github-inbox-cleanup
description: Clear low-value notifications from the user's GitHub notifications inbox, then surface the highest-priority remaining items and concrete next actions. Use for "clean my GitHub inbox", "clear my GitHub notifications", "triage GitHub notifications", or /github-inbox-cleanup. Automatically marks as done merged PRs, CI notifications (failures and successes), and draft PRs the user isn't directly involved in or that are theirs with no useful feedback to address. Never comments, merges, or unsubscribes.
---

# GitHub inbox cleanup

Reduce notification noise without hiding work that needs the user's attention.
The user explicitly asked for matching notifications to be marked done
**automatically**, so do not ask for confirmation before cleaning. Use `scan`
instead when the user asks for a preview or dry run.

## Run it

Run `scripts/inbox.mjs` from this skill's directory. Locally that's
`~/.copilot/skills/github-inbox-cleanup`; in a cloud session it's
`.copilot/skills/github-inbox-cleanup` in the dotfiles checkout.

```bash
node <skill-dir>/scripts/inbox.mjs clean
```

- `scan` is the same classification without changing anything.
- `--keep-limit N` caps how many kept items are listed (default 80). If
  `keep_total` is greater than `keep_shown`, re-run `scan --keep-limit 300`
  to see the rest. Kept items are sorted unread first, then newest.
- `--list-ci` also lists the individual CI notifications (counts only by
  default).
- A full run takes about 20-30 seconds for ~500 notifications.

The script uses the global `gh` CLI (`gh api`). It must include read-but-not-done
notifications (`all=true`), since those are still in the inbox. Output is a JSON
summary followed by one compact JSON object per line for each non-CI item marked
done and each kept item.

## What gets marked done

Marked done with `DELETE /notifications/threads/{id}` (the "Done" button):

| Category | Rule |
| --- | --- |
| `ci` | `ci_activity` reason or a `CheckSuite` subject, whether it failed or passed |
| `merged` | Pull request is merged |
| `draft-own-no-feedback` | Draft PR by the user with no useful feedback to address |
| `draft-not-involved` | Draft PR by someone else where the user is only subscribed, team-mentioned, or requested through a team |

"Useful feedback" on the user's own draft means any of: an unresolved review
thread with a comment from someone else, `CHANGES_REQUESTED`, a human review or
comment newer than the user's last activity, or more than 100 threads (kept
conservatively). Bot comments (bundle size, stale notices) don't count.

A draft the user doesn't own is kept when they are an assignee, an individually
requested reviewer, or the reason is `assign`, `mention`, `comment`, or
`manual`.

## Never do

- Don't comment, review, merge, close, or unsubscribe.
- Don't mark read-only (`PATCH`) or touch anything outside the categories above.
- Closed-but-unmerged PRs and closed issues are kept. Suggest clearing them
  instead of doing it.
- When a lookup fails, the script keeps the item. Don't force it.
- Marking done isn't truly reversible, though new activity re-surfaces the
  thread. Say so if asked.
- Never print tokens. If auth fails or the scope is missing, report it and
  stop. Don't change credentials.

## Rank what's left

Review the kept list and pick the top items, highest first:

1. **Act now**
   - Unread direct review requests on non-draft PRs (`review_requested`)
   - Assigned issues and PRs (`assign`)
   - Direct mentions that ask the user something (`mention`)
   - The user's own PRs with review feedback or changes requested (`author`)
   - Security or `[CRIT]` items with a due date (check `github/vuln-mgmt`)
2. **Next**: team mentions and subscribed items with a decision requested.
3. **Lowest**: subscribed discussion digests (e.g. "Yesterday in Engineering"),
   bots, and read items with no new activity.

Before listing something as needing action, check that it's still open and the
user hasn't already handled it. For a notification thread, read the latest
comment:

```bash
gh api /notifications/threads/<id> --jq '.subject.latest_comment_url' | xargs gh api
```

If the user already replied, or the PR was approved, demote it.

## Final report

Keep it brief:

1. **Top priorities** (about 5): linked `repo#number` plus title, why it needs
   the user, and the suggested next action.
2. **Cleanup summary**: marked done by category (merged, CI, drafts), kept
   count by reason, and any failures or truncation.
3. **Optional suggestions** (not applied): closed-unmerged PRs, closed issues,
   and routine digests that could also be cleared.

State clearly when nothing needs action.
