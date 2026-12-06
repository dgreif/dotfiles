#!/usr/bin/env node
// Classify GitHub notifications and mark the safe categories as done.
//   inbox.mjs scan  [--keep-limit N] [--list-ci]   read-only classification
//   inbox.mjs clean [--keep-limit N] [--list-ci]   scan, then mark done-candidates as done
import { execFile } from 'node:child_process'

const argv = process.argv.slice(2)
const mode = argv[0]
if (mode !== 'scan' && mode !== 'clean') {
  console.error('Usage: inbox.mjs <scan|clean> [--keep-limit N] [--list-ci]')
  process.exit(2)
}
const flagValue = name => {
  const i = argv.indexOf(name)
  return i === -1 ? undefined : argv[i + 1]
}
const keepLimit = Number(flagValue('--keep-limit')) || 80
const listCi = argv.includes('--list-ci')

const MAX_PAGES = 50
const DIRECT_REASONS = new Set(['assign', 'mention', 'comment', 'manual'])

function gh(args) {
  return new Promise((resolve, reject) => {
    execFile('gh', ['api', ...args], {maxBuffer: 64 * 1024 * 1024}, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message).trim()))
      try {
        resolve(stdout.trim() ? JSON.parse(stdout) : null)
      } catch (e) {
        reject(e)
      }
    })
  })
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length)
  let next = 0
  const workers = Array.from({length: Math.min(limit, items.length)}, async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i], i)
    }
  })
  await Promise.all(workers)
  return out
}

async function listNotifications() {
  const all = []
  for (let page = 1; page <= MAX_PAGES; page++) {
    const batch = await gh([`/notifications?all=true&per_page=50&page=${page}`])
    all.push(...batch)
    if (batch.length < 50) return {all, truncated: false}
  }
  return {all, truncated: true}
}

function htmlUrl(n) {
  const url = n.subject.url
  if (!url) return `https://github.com/${n.repository.full_name}`
  return url
    .replace('https://api.github.com/repos/', 'https://github.com/')
    .replace('/pulls/', '/pull/')
    .replace('/commits/', '/commit/')
}

const FEEDBACK_QUERY = `query($owner:String!,$name:String!,$number:Int!){
  repository(owner:$owner,name:$name){pullRequest(number:$number){
    reviewDecision
    reviewThreads(first:100){totalCount nodes{isResolved comments(first:100){nodes{createdAt author{login __typename}}}}}
    comments(last:100){nodes{createdAt author{login __typename}}}
    reviews(last:100){nodes{state submittedAt body author{login __typename}}}
  }}}`

// Useful feedback = unresolved review threads, requested changes, or human
// comments/reviews newer than the user's own latest activity. Bot noise does not count.
async function ownDraftFeedback(repoFullName, number, me) {
  const [owner, name] = repoFullName.split('/')
  const res = await gh(['graphql', '-f', `query=${FEEDBACK_QUERY}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `number=${number}`])
  const pr = res?.data?.repository?.pullRequest
  if (!pr) throw new Error('pull request not returned by GraphQL')

  const isMe = a => a?.login?.toLowerCase() === me.toLowerCase()
  const isHuman = a => a?.__typename === 'User' && !isMe(a)
  const reasons = []

  if (pr.reviewThreads.totalCount > 100) reasons.push('more than 100 review threads')
  const unresolved = pr.reviewThreads.nodes.filter(
    t => !t.isResolved && t.comments.nodes.some(c => c.author && !isMe(c.author))
  )
  if (unresolved.length) reasons.push(`${unresolved.length} unresolved review thread(s)`)
  if (pr.reviewDecision === 'CHANGES_REQUESTED') reasons.push('changes requested')

  const myTimes = [
    ...pr.comments.nodes.filter(c => isMe(c.author)).map(c => c.createdAt),
    ...pr.reviews.nodes.filter(r => isMe(r.author)).map(r => r.submittedAt),
    ...pr.reviewThreads.nodes.flatMap(t => t.comments.nodes.filter(c => isMe(c.author)).map(c => c.createdAt))
  ].filter(Boolean)
  const since = myTimes.sort().at(-1) ?? ''

  const newHumanComments = pr.comments.nodes.filter(c => isHuman(c.author) && c.createdAt > since)
  if (newHumanComments.length) reasons.push(`${newHumanComments.length} human comment(s) since your last activity`)
  const newHumanReviews = pr.reviews.nodes.filter(
    r => isHuman(r.author) && r.submittedAt > since && (r.body?.trim() || r.state === 'CHANGES_REQUESTED')
  )
  if (newHumanReviews.length) reasons.push(`${newHumanReviews.length} human review(s) since your last activity`)

  return reasons
}

async function classify(n, me) {
  const item = {
    id: n.id,
    repo: n.repository.full_name,
    type: n.subject.type,
    title: n.subject.title,
    url: htmlUrl(n),
    reason: n.reason,
    unread: n.unread,
    updated_at: n.updated_at
  }
  const done = (category, why) => ({...item, action: 'done', category, why})
  const keep = (why, extra = {}) => ({...item, action: 'keep', why, ...extra})

  if (n.reason === 'ci_activity' || n.subject.type === 'CheckSuite') {
    return done('ci', 'CI notification')
  }
  if (n.subject.type !== 'PullRequest') return keep('not a pull request')

  let pr
  try {
    pr = await gh([n.subject.url])
  } catch (e) {
    return keep('pull request lookup failed; left untouched', {error: e.message})
  }

  const own = pr.user?.login?.toLowerCase() === me.toLowerCase()
  const prInfo = {author: pr.user?.login, draft: pr.draft, state: pr.state, own}

  if (pr.merged) return done('merged', 'Pull request is merged')
  if (pr.state === 'closed') return keep('closed without merging; not auto-cleared', {pr: prInfo})
  if (!pr.draft) return keep('open, non-draft pull request', {pr: prInfo})

  if (own) {
    try {
      const feedback = await ownDraftFeedback(item.repo, pr.number, me)
      if (feedback.length) return keep(`own draft with feedback: ${feedback.join('; ')}`, {pr: prInfo})
      return done('draft-own-no-feedback', 'Own draft with no unresolved or new human feedback')
    } catch (e) {
      return keep('own draft; feedback check failed, left untouched', {pr: prInfo, error: e.message})
    }
  }

  const assigned = (pr.assignees ?? []).some(a => a.login.toLowerCase() === me.toLowerCase())
  const reviewRequested = (pr.requested_reviewers ?? []).some(r => r.login.toLowerCase() === me.toLowerCase())
  if (assigned || reviewRequested || DIRECT_REASONS.has(n.reason)) {
    return keep('draft you are directly involved in', {pr: prInfo})
  }
  return done('draft-not-involved', `Draft by ${prInfo.author}; you are not directly involved (reason: ${n.reason})`)
}

async function markDone(item) {
  try {
    await gh(['-X', 'DELETE', `/notifications/threads/${item.id}`])
    return {ok: true}
  } catch (e) {
    return {ok: false, error: e.message}
  }
}

function countBy(items, key) {
  const out = {}
  for (const item of items) out[key(item)] = (out[key(item)] ?? 0) + 1
  return out
}

const me = (await gh(['/user'])).login
const {all, truncated} = await listNotifications()
const classified = await mapLimit(all, 6, n => classify(n, me))

const toDone = classified.filter(c => c.action === 'done')
const kept = classified.filter(c => c.action === 'keep')

const failures = []
let marked = 0
if (mode === 'clean') {
  let rateLimited = false
  await mapLimit(toDone, 4, async item => {
    if (rateLimited) {
      item.result = 'skipped: rate limited'
      return
    }
    const res = await markDone(item)
    if (res.ok) {
      item.result = 'done'
      marked++
    } else {
      item.result = `error: ${res.error}`
      failures.push({id: item.id, title: item.title, error: res.error})
      if (/rate limit/i.test(res.error)) rateLimited = true
    }
  })
}

kept.sort((a, b) => Number(b.unread) - Number(a.unread) || b.updated_at.localeCompare(a.updated_at))

const nonCiDone = toDone.filter(d => d.category !== 'ci')
const ciDone = toDone.filter(d => d.category === 'ci')

const strip = ({action, ...rest}) => rest
const shownKeep = kept.slice(0, keepLimit)

console.log(
  JSON.stringify(
    {
      mode,
      me,
      scanned: all.length,
      truncated,
      marked_done: mode === 'clean' ? marked : 0,
      failures,
      done_by_category: countBy(toDone, d => d.category),
      ci_done_by_repo: countBy(ciDone, d => d.repo),
      keep_total: kept.length,
      keep_shown: shownKeep.length,
      keep_by_reason: countBy(kept, k => k.reason)
    },
    null,
    2
  )
)
console.log(`\n--- done, non-CI (${nonCiDone.length}), one JSON object per line ---`)
for (const item of nonCiDone) console.log(JSON.stringify(strip(item)))
if (listCi) {
  console.log(`\n--- done, CI (${ciDone.length}) ---`)
  for (const item of ciDone) console.log(JSON.stringify(strip(item)))
}
console.log(`\n--- kept, unread first (${shownKeep.length} of ${kept.length}) ---`)
for (const item of shownKeep) console.log(JSON.stringify(strip(item)))
