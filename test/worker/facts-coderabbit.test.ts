// CodeRabbit facts (packages/coderabbit) against a fake GitHub API: every
// field, that only CodeRabbit's own account counts, that text counts for
// the head only when written after the head was pushed, each way the fact
// can be missing, the shared snapshot, and the module's settings.

import { describe, expect, it } from 'vitest';
import { lookupFacts, resultError } from '../../src/facts';
import { coderabbitModule, CodeRabbitFactProvider, ignoredBy, billableIn, headSince, outsideBlocks, plain, statusesFromRuns } from '@pointsman/coderabbit';
import { ConfigError } from '@pointsman/module-api';
import { changeSignature, GitHubFactProvider, hunkRanges, movedStart, TokenAuth } from '@pointsman/github';
import { ModuleRouter, type FactProvider } from '../../src/facts';
import type { FactSpec } from '../../src/types';
import { finishesWithin } from './helpers';

const HEAD = 'a'.repeat(40);
const OLD = 'c'.repeat(40);
const BASE = 'e'.repeat(40);
const REPO = '/repos/octo-org/demo';
const PR = `${REPO}/pulls/7`;
const COMMENTS = `${REPO}/issues/7/comments`;
const STATUSES = `${REPO}/commits/${HEAD}/statuses`;
const RUNS = `${REPO}/commits/${HEAD}/check-runs`;
const OTHER_RUNS = `${REPO}/commits/${'d'.repeat(40)}/check-runs`;
const state = { pull_request: { repo: 'octo-org/demo', number: 7, head: HEAD } };
const TOKEN = `test-${crypto.randomUUID()}`;
const crSpec: FactSpec[] = [{ name: 'cr', type: 'coderabbit', at: '$.pull_request', not_reviewed: ['**/pnpm-lock.yaml'] }];

type Handler = (url: URL, init: RequestInit, table?: Record<string, Handler>) => unknown;

const PUSHED = '2026-10-22T01:00:00Z';
const BEFORE = '2026-10-22T00:00:00Z';
const AFTER = '2026-10-22T02:00:00Z';

const crBot = { login: 'coderabbitai[bot]', id: 136622811, type: 'Bot' };
const crApp = { id: 347564 };
const pullRequest = (body = 'Fixes the guide.') => ({
  state: 'open', merged: false, draft: false, title: 'Docs', body,
  head: { sha: HEAD, ref: 'docs', repo: { id: 1, full_name: 'octo-org/demo' } },
  base: { ref: 'main', sha: BASE, repo: { id: 1, default_branch: 'main', owner: { type: 'Organization' } } },
  user: { login: 'alice', type: 'User' },
  additions: 3, deletions: 1, changed_files: 3, commits: 1,
});
/** The same id for the same item, however often a handler makes it (REST and GraphQL must agree). */
const idOf = (x: unknown) => [...JSON.stringify(x)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1_000_000_007, 7) + 1;
const withId = <T extends object>(x: T) => ({ id: idOf(x), ...x });
const review = (state: string, commit = HEAD, body = '', user: unknown = crBot) => withId({ user, state, commit_id: commit, body, submitted_at: AFTER });
const status = (description: string, at = AFTER, creator: unknown = crBot, state = 'success') => ({ context: 'CodeRabbit', state, description, creator, created_at: at });
/** CodeRabbit's check run (since early November 2026), as GitHub lists it. */
const run = (status: string, conclusion: string | null, title: string, summary: string, at = AFTER, app: unknown = crApp, name = 'CodeRabbit') => ({
  name, status, conclusion, app, output: { title, summary }, started_at: at, completed_at: status === 'completed' ? at : null,
});
const runs = (...list: unknown[]) => ({ total_count: list.length, check_runs: list });
const FINISHED = () => run('completed', 'success', 'Finished', 'Result: Success - Review completed\nRun ID: `x`');
const SKIPPED = () => run('completed', 'skipped', 'Review skipped: automatic reviews are disabled', 'Result: Skipped - Review skipped: automatic reviews are disabled\nRun ID: `x`');
const comment = (body: string, updated = AFTER, user: unknown = crBot, app: unknown = crApp) => withId({ user, performed_via_github_app: app, author_association: 'NONE', body, created_at: updated, updated_at: updated });
/** A summary with a limit notice, about the range ending at `head`. */
const notice = (files: number, head = HEAD) =>
  `> ## Review limit reached\n> <sub>This review includes ${files} billable file${files === 1 ? '' : 's'} and costs up to $${(files * 0.25).toFixed(2)}.</sub>\n> Reviewing files that changed from the base of the PR and between ${OLD} and ${head}.`;
const NOTICE = notice(2);
const thread = (resolved: boolean, author: unknown = { __typename: 'Bot', login: 'coderabbitai', databaseId: 136622811 }) => ({ isResolved: resolved, comments: { nodes: [{ author }] } });
const graph = (threads: unknown[] = [], more = false) => ({
  data: { repository: { pullRequest: { headRefOid: HEAD, reviewRequests: { totalCount: 0, nodes: [] }, reviewThreads: { pageInfo: { hasNextPage: more }, nodes: threads } } } },
});
type Item = { id: number; body?: string };
/** Who last edited each comment and review, with the same text: nobody, unless `editedBy` names an editor by id. */
const editorsOf = (comments: Item[], reviews: Item[], editedBy: Record<number, unknown> = {}) => ({
  data: {
    repository: {
      pullRequest: {
        headRefOid: HEAD,
        comments: { totalCount: comments.length, nodes: comments.map((c) => ({ databaseId: c.id, body: c.body ?? '', editor: editedBy[c.id] ?? null })) },
        reviews: { totalCount: reviews.length, nodes: reviews.map((r) => ({ databaseId: r.id, body: r.body ?? '', editor: editedBy[r.id] ?? null })) },
      },
    },
  },
});
/** GraphQL: the review state (threads), or the editors of the table's comments and reviews. */
const gql = (threads: unknown[] = [], more = false, editedBy: Record<number, unknown> = {}): Handler => async (_url, init, table) => {
  if (!String(init.body).includes('editor')) return graph(threads, more);
  const list = async (path: string) => (await table![path]!(new URL(`https://api.github.com${path}`), {})) as Item[];
  return editorsOf(await list(COMMENTS), await list(`${PR}/reviews`), editedBy);
};
const patch = (lines: string) => ({ files: [{ filename: 'docs/guide.md', status: 'modified', patch: lines }] });

function routes(over: Record<string, Handler> = {}): Record<string, Handler> {
  return {
    [PR]: () => pullRequest(),
    [`${PR}/commits`]: () => [{ sha: HEAD, commit: { verification: { verified: true } } }],
    [`${PR}/files`]: () => [{ filename: 'docs/guide.md' }, { filename: 'README.md' }, { filename: 'pnpm-lock.yaml' }],
    [`${PR}/reviews`]: () => [],
    [COMMENTS]: () => [],
    [STATUSES]: () => [],
    [RUNS]: () => runs(),
    [OTHER_RUNS]: () => runs(),
    [`${REPO}/activity`]: () => [{ activity_type: 'push', before: '0'.repeat(40), after: HEAD, actor: { login: 'alice' }, timestamp: PUSHED }],
    [`${REPO}/pulls`]: () => [{ number: 6, head: { sha: 'd'.repeat(40) } }],
    [`${REPO}/commits/${'d'.repeat(40)}/statuses`]: () => [status('Review completed')],
    '/graphql': gql(),
    ...over,
  };
}

function fakeGitHub(table: Record<string, Handler>) {
  const calls: { method: string; path: string; body: string }[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    calls.push({ method: init.method ?? 'GET', path: url.pathname, body: typeof init.body === 'string' ? init.body : '' });
    const handler = table[url.pathname];
    if (!handler) return new Response('{"message":"Not Found"}', { status: 404 });
    const body = await handler(url, init, table);
    return body instanceof Response ? body : Response.json(body);
  }) as typeof fetch;
  return { fetchFn, calls };
}

async function lookup(table: Record<string, Handler> = routes(), specs: FactSpec[] = crSpec) {
  const server = fakeGitHub(table);
  const facts = await lookupFacts(specs, state, new CodeRabbitFactProvider({ auth: new TokenAuth(TOKEN), fetch: server.fetchFn }));
  return { facts, server };
}
const values = async (table?: Record<string, Handler>, specs?: FactSpec[]) => {
  const f = (await lookup(table, specs)).facts.cr!;
  if (f.missing) throw new Error(`missing: ${f.reason}`);
  expect(resultError('coderabbit', f)).toBeNull();
  return f.values;
};
const reason = async (table: Record<string, Handler>) => {
  const f = (await lookup(table)).facts.cr!;
  return f.missing ? f.reason : 'not missing';
};

describe('CodeRabbit (coderabbit)', () => {
  it('a pull request CodeRabbit has not touched yet, in a repository where it runs', async () => {
    expect(await values()).toEqual({
      installed: true, ignored: false, reviewed_any: false, reviewed_head: false, in_progress: false,
      approved_head: false, rebase_only: false, changes_requested: false, unresolved_threads: 0, outside_diff_findings: false,
      // Pointsman's own count: three files minus the lockfile.
      billable_files: 2, price_stated: false,
    });
  });

  it('installed: from this pull request, from other pull requests, or not known', async () => {
    expect(await values(routes({ [`${REPO}/commits/${'d'.repeat(40)}/statuses`]: () => [] }))).toMatchObject({ installed: false });
    expect(await values(routes({ [`${REPO}/pulls`]: () => [] }))).toMatchObject({ installed: null });
    // Something of CodeRabbit's here: no need to look elsewhere.
    const { server } = await lookup(routes({ [STATUSES]: () => [status(IN_PROGRESS_TEXT, AFTER, crBot, 'pending')] }));
    expect(server.calls.some((c) => c.path === `${REPO}/pulls`)).toBe(false);
  });

  describe('CodeRabbit\'s check run (it reports as one since early November 2026, #372)', () => {
    it('installed: a check run on another pull request\'s head counts, also when it has no statuses', async () => {
      const noStatuses = { [`${REPO}/commits/${'d'.repeat(40)}/statuses`]: () => [] };
      expect(await values(routes({ ...noStatuses, [OTHER_RUNS]: () => runs(SKIPPED()) }))).toMatchObject({ installed: true });
      expect(await values(routes({ ...noStatuses, [OTHER_RUNS]: () => runs(FINISHED()) }))).toMatchObject({ installed: true });
      expect(await values(routes({ ...noStatuses }))).toMatchObject({ installed: false });
    });

    it('installed: a run on this head counts too, without looking at other pull requests', async () => {
      const { facts, server } = await lookup(routes({ [RUNS]: () => runs(SKIPPED()) }));
      expect(facts.cr!.missing ? 'missing' : facts.cr!.values).toMatchObject({ installed: true, reviewed_head: false, in_progress: false });
      expect(server.calls.some((c) => c.path === `${REPO}/pulls`)).toBe(false);
    });

    it('reviewed_head from "Result: Success - Review completed", the description the status had', async () => {
      expect(await values(routes({ [RUNS]: () => runs(FINISHED()) }))).toMatchObject({ reviewed_any: true, reviewed_head: true, in_progress: false });
    });

    it('in_progress from a run not completed (queued or in progress)', async () => {
      for (const s of ['in_progress', 'queued']) {
        expect(await values(routes({ [RUNS]: () => runs(run(s, null, 'Review in progress', '')) })), s).toMatchObject({ in_progress: true, reviewed_head: false });
      }
    });

    it('a skipped run is no review', async () => {
      expect(await values(routes({ [RUNS]: () => runs(SKIPPED()) }))).toMatchObject({ reviewed_any: false, reviewed_head: false });
    });

    it('only CodeRabbit\'s app counts: a run named CodeRabbit by another app, or another run of its app, is not its review', async () => {
      const otherApp = run('completed', 'success', 'Finished', 'Result: Success - Review completed', AFTER, { id: 1 });
      const otherName = run('completed', 'success', 'Finished', 'Result: Success - Review completed', AFTER, crApp, 'Something else');
      expect(await values(routes({ [RUNS]: () => runs(otherApp, otherName) }))).toMatchObject({ reviewed_head: false, in_progress: false });
    });

    it('a review that ran gives its start and its result, as the statuses did; a skipped run only its result', () => {
      const START = '2026-10-22T02:00:00Z';
      const END = '2026-10-22T02:20:00Z';
      const AppRun = (status: string, conclusion: string | null, summary: string, started: string, completed: string) => ({ name: 'CodeRabbit', status, conclusion, title: 'Finished', summary, started, completed });
      const finished = statusesFromRuns([AppRun('completed', 'success', 'Result: Success - Review completed', START, END)]);
      expect(finished.map((s) => [s.description, s.at])).toEqual([['Review completed', END], ['Review in progress', START]]);
      expect(finished.every((s) => s.by.login === 'coderabbitai[bot]' && s.by.id === 136622811)).toBe(true);
      const skipped = statusesFromRuns([AppRun('completed', 'skipped', 'Result: Skipped - Review skipped: automatic reviews are disabled', START, END)]);
      expect(skipped.map((s) => [s.description, s.at])).toEqual([['Review skipped: automatic reviews are disabled', END]]);
      // A review that ended otherwise (failed, cancelled, timed out) started all the same.
      for (const c of ['failure', 'cancelled', 'timed_out']) {
        expect(statusesFromRuns([AppRun('completed', c, 'Result: Failed - Review failed', START, END)]).map((s) => [s.description, s.at]), c).toEqual([['Review failed', END], ['Review in progress', START]]);
      }
      // No summary in the expected form: the title.
      expect(statusesFromRuns([AppRun('completed', 'success', '', START, END)]).map((s) => s.description)).toEqual(['Finished', 'Review in progress']);
    });

    it('in_progress for a queued run that has no time yet', async () => {
      const queued = { ...run('queued', null, '', ''), started_at: null, completed_at: null };
      expect(await values(routes({ [RUNS]: () => runs(queued) }))).toMatchObject({ in_progress: true });
    });

    it('a check-run answer GitHub cannot have given makes the fact missing, never "no review"', async () => {
      expect(await reason(routes({ [RUNS]: () => ({ check_runs: 'x' }) }))).toBe('error');
    });
  });

  it('ignored: the ignore line in the description, not inside CodeRabbit\'s own summary', async () => {
    expect(await values(routes({ [PR]: () => pullRequest('Docs.\n\n@coderabbitai ignore') }))).toMatchObject({ ignored: true });
    const summary = '<!-- This is an auto-generated comment: release notes by coderabbit.ai -->\nAdds `@coderabbitai ignore` docs\n<!-- end of auto-generated comment: release notes by coderabbit.ai -->';
    expect(await values(routes({ [PR]: () => pullRequest(`Docs.\n${summary}`) }))).toMatchObject({ ignored: false });
    expect(ignoredBy(`@coderabbitai${summary}ignore`)).toBe(false);
    // A start marker without its end hides nothing, before or after the command; whole blocks are left out, each one.
    const start = '<!-- This is an auto-generated comment: release notes by coderabbit.ai -->';
    expect(ignoredBy(`Docs.\n${start}\n@coderabbitai ignore`)).toBe(true);
    expect(ignoredBy(`@coderabbitai ignore\n${start}`)).toBe(true);
    expect(ignoredBy(`${summary}\n${summary}`)).toBe(false);
    expect(ignoredBy(`${summary}\n${start}\n@coderabbitai ignore`)).toBe(true);
  });

  it('the parts outside the summary blocks, as split with a lazy regular expression gave them, in linear time', () => {
    const start = '<!-- This is an auto-generated comment: release notes by coderabbit.ai -->';
    const end = '<!-- end of auto-generated comment: release notes by coderabbit.ai -->';
    const parts = (text: string) => outsideBlocks(text, start, end);
    // The parts text.split(/start[\s\S]*?end/g) gave (CodeQL js/polynomial-redos).
    expect(parts('')).toEqual(['']);
    expect(parts('a')).toEqual(['a']);
    expect(parts(`a${start}b${end}c`)).toEqual(['a', 'c']);
    expect(parts(`${start}b${end}`)).toEqual(['', '']);
    expect(parts(`a${start}b${end}c${start}d${end}e`)).toEqual(['a', 'c', 'e']);
    // Nested: the first end closes the block, the second one stays.
    expect(parts(`a${start}${start}b${end}c${end}d`)).toEqual(['a', `c${end}d`]);
    // A start with no end after it is not a block: the text from there on is one part.
    expect(parts(`a${start}b`)).toEqual([`a${start}b`]);
    expect(parts(`a${start}b${end}c${start}d`)).toEqual(['a', `c${start}d`]);
    expect(parts(`a${end}b${start}c`)).toEqual([`a${end}b${start}c`]);
    // Many start markers and no end (quadratic before: about 2 s on 2,000,000 characters, growing with the square).
    const starts = `${start.repeat(27_000)}\n@coderabbitai ignore`;
    expect(finishesWithin(500, () => ignoredBy(starts))).toBe(true);
    expect(finishesWithin(500, () => ignoredBy(`@coderabbitai ignore${start}${'x'.repeat(2_000_000)}${end}`))).toBe(true);
  });

  it('plain text of a comment: each tag one space, as /<[^>]*>/g replaced them, in linear time', () => {
    // The output of the regular expression this replaced (CodeQL js/polynomial-redos).
    expect(plain('This review includes <b>3</b> billable **files**')).toBe('This review includes  3  billable files');
    expect(plain('<details><summary>x</summary>y</details>')).toBe('  x y ');
    expect(plain('a <b <c> d')).toBe('a   d');
    expect(plain('a > b <c')).toBe('a > b <c');
    expect(plain('a <b> c <d')).toBe('a   c <d');
    expect(plain('<>')).toBe(' ');
    // Many "<" and no ">" (quadratic before: seconds).
    expect(finishesWithin(500, () => plain('<'.repeat(100_000)))).toBe('<'.repeat(100_000));
    expect(finishesWithin(500, () => billableIn(`${'<'.repeat(100_000)}includes 3 billable files`))).toBe(3);
  });

  it('reviewed, approved, changes requested, in progress', async () => {
    expect(await values(routes({ [STATUSES]: () => [status('Review completed')] }))).toMatchObject({ reviewed_any: true, reviewed_head: true, approved_head: false });
    expect(await values(routes({ [`${PR}/reviews`]: () => [review('APPROVED')] }))).toMatchObject({ reviewed_head: true, approved_head: true });
    expect(await values(routes({ [`${PR}/reviews`]: () => [review('COMMENTED', OLD)] }))).toMatchObject({ reviewed_any: true, reviewed_head: false });
    expect(await values(routes({ [`${PR}/reviews`]: () => [review('APPROVED'), review('CHANGES_REQUESTED')] }))).toMatchObject({ approved_head: false, changes_requested: true });
    expect(await values(routes({ [STATUSES]: () => [status(IN_PROGRESS_TEXT, AFTER, crBot, 'pending'), status('Review rate limited', BEFORE)] })))
      .toMatchObject({ in_progress: true, reviewed_head: false });
    // A newer status ends the review in progress.
    expect(await values(routes({ [STATUSES]: () => [status('Review completed', AFTER), status(IN_PROGRESS_TEXT, PUSHED, crBot, 'pending')] })))
      .toMatchObject({ in_progress: false, reviewed_head: true });
    // Green but not a review.
    expect(await values(routes({ [STATUSES]: () => [status('Review rate limited')] }))).toMatchObject({ reviewed_head: false });
  });

  it('outside-diff findings in the latest review', async () => {
    const body = '**Actionable comments posted: 1**\n<details><summary>⚠️ Outside diff range comments (1)</summary></details>';
    expect(await values(routes({ [`${PR}/reviews`]: () => [review('COMMENTED', HEAD, body)] }))).toMatchObject({ outside_diff_findings: true });
    // An approval without text does not take the findings back; a later review with text does.
    expect(await values(routes({ [`${PR}/reviews`]: () => [review('COMMENTED', OLD, body), review('APPROVED')] }))).toMatchObject({ outside_diff_findings: true });
    expect(await values(routes({ [`${PR}/reviews`]: () => [review('COMMENTED', OLD, body), review('COMMENTED', HEAD, 'No further comments.')] }))).toMatchObject({ outside_diff_findings: false });
  });

  it('unresolved threads CodeRabbit started; no value over one page', async () => {
    const person = { __typename: 'User', login: 'bob', databaseId: 5 };
    expect(await values(routes({ '/graphql': gql([thread(false), thread(true), thread(false, person)]) }))).toMatchObject({ unresolved_threads: 1 });
    expect(await values(routes({ '/graphql': gql([thread(false)], true) }))).toMatchObject({ unresolved_threads: null });
  });

  it('rebase only: the head has the same change as the approved commit', async () => {
    const MB1 = '1'.repeat(40);
    const MB2 = '2'.repeat(40);
    const files = (lines: string, mergeBase: string) => ({ ...patch(lines), merge_base_commit: { sha: mergeBase } });
    // Both from the same merge base: the line numbers count too.
    const same = (old: string, head: string) => routes({
      [`${PR}/reviews`]: () => [review('APPROVED', OLD)],
      [`${REPO}/compare/${BASE}...${OLD}`]: () => files(old, MB1),
      [`${REPO}/compare/${BASE}...${HEAD}`]: () => files(head, MB1),
    });
    expect(await values(same('@@ -1 +1 @@\n-a\n+b', '@@ -1 +1 @@\n-a\n+b'))).toMatchObject({ rebase_only: true, approved_head: false });
    expect(await values(same('@@ -1 +1 @@\n-a\n+b', '@@ -1 +1 @@\n-a\n+c'))).toMatchObject({ rebase_only: false });
    // The same edit with the same surrounding lines at another place (two identical blocks), without a rebase: another change.
    expect(await values(same('@@ -1,2 +1,1 @@\n helper()\n-check()', '@@ -9,2 +9,1 @@\n helper()\n-check()'))).toMatchObject({ rebase_only: false });

    // A rebase: the base moved from MB1 to MB2, with its own change of each file (basePatch, by path).
    const rebased = (head: string, base: Record<string, string | null>) => routes({
      [`${PR}/reviews`]: () => [review('APPROVED', OLD)],
      [`${REPO}/compare/${BASE}...${OLD}`]: () => files('@@ -1,2 +1,1 @@\n helper()\n-check()', MB1),
      [`${REPO}/compare/${BASE}...${HEAD}`]: () => files(head, MB2),
      [`${REPO}/compare/${MB1}...${MB2}`]: () => ({ status: 'ahead', files: Object.entries(base).map(([filename, p]) => ({ filename, ...(p !== null && { patch: p }) })) }),
    });
    const edit = (at: number) => `@@ -${at},2 +${at},1 @@\n helper()\n-check()`;
    // The base did not change the file: the line numbers still count.
    expect(await values(rebased(edit(9), { 'src/other.ts': '@@ -1 +1 @@\n-x\n+y' }))).toMatchObject({ rebase_only: false });
    expect(await values(rebased(edit(1), { 'src/other.ts': '@@ -1 +1 @@\n-x\n+y' }))).toMatchObject({ rebase_only: true });
    // The base added 8 lines above: the approved hunk moved to line 9, where the head's is.
    const above = '@@ -0,0 +1,8 @@\n' + '+n\n'.repeat(8);
    expect(await values(rebased(edit(9), { 'docs/guide.md': above }))).toMatchObject({ rebase_only: true });
    // The same edit at another place (an identical block elsewhere): not where the approved hunk moved.
    expect(await values(rebased(edit(20), { 'docs/guide.md': above }))).toMatchObject({ rebase_only: false });
    // The base changed the lines of the approved hunk: its place cannot be followed.
    expect(await values(rebased(edit(1), { 'docs/guide.md': '@@ -2 +2 @@\n-check()\n+changed()' }))).toMatchObject({ rebase_only: null });
    // Lines changed by the base below the hunk do not move it.
    expect(await values(rebased(edit(1), { 'docs/guide.md': '@@ -10 +10,3 @@\n-x\n+y\n+y\n+y' }))).toMatchObject({ rebase_only: true });
    // The new merge base is not after the old one (diverged): the base's patches don't start at the old one.
    const diverged = routes({
      [`${PR}/reviews`]: () => [review('APPROVED', OLD)],
      [`${REPO}/compare/${BASE}...${OLD}`]: () => files(edit(1), MB1),
      [`${REPO}/compare/${BASE}...${HEAD}`]: () => files(edit(9), MB2),
      [`${REPO}/compare/${MB1}...${MB2}`]: () => ({ status: 'diverged', files: [{ filename: 'docs/guide.md', patch: above }] }),
    });
    expect(await values(diverged)).toMatchObject({ rebase_only: null });
    // The base's change of the file has no patch: cannot tell.
    expect(await values(rebased(edit(1), { 'docs/guide.md': null }))).toMatchObject({ rebase_only: null });
    expect(movedStart(1, 2, '@@ -0,0 +1,8 @@')).toBe(9);
    expect(movedStart(5, 3, '@@ -1,2 +1 @@\n@@ -20 +19,4 @@')).toBe(4);
    expect(movedStart(5, 3, '@@ -6,0 +7,2 @@')).toBeNull();
    expect(movedStart(5, 3, '@@ -7,0 +8,2 @@')).toBe(5);
    // The base comparison not listed (too large): cannot tell.
    const unlisted = routes({
      [`${PR}/reviews`]: () => [review('APPROVED', OLD)],
      [`${REPO}/compare/${BASE}...${OLD}`]: () => files('@@ -1 +1 @@\n-a\n+b', MB1),
      [`${REPO}/compare/${BASE}...${HEAD}`]: () => files('@@ -5 +5 @@\n-a\n+b', MB2),
      [`${REPO}/compare/${MB1}...${MB2}`]: () => ({ status: 'ahead', files: [] }),
    });
    expect(await values(unlisted)).toMatchObject({ rebase_only: null });
    // No files listed (a very large comparison): cannot tell.
    expect(await values(routes({ [`${PR}/reviews`]: () => [review('APPROVED', OLD)], [`${REPO}/compare/${BASE}...${OLD}`]: () => ({ files: [] }), [`${REPO}/compare/${BASE}...${HEAD}`]: () => ({ files: [] }) })))
      .toMatchObject({ rebase_only: null });
    // A file without a patch (binary, too large): cannot tell.
    const noPatch = routes({
      [`${PR}/reviews`]: () => [review('APPROVED', OLD)],
      [`${REPO}/compare/${BASE}...${OLD}`]: () => ({ files: [{ filename: 'logo.png', status: 'modified' }], merge_base_commit: { sha: MB1 } }),
      [`${REPO}/compare/${BASE}...${HEAD}`]: () => ({ files: [{ filename: 'logo.png', status: 'modified' }], merge_base_commit: { sha: MB1 } }),
    });
    expect(await values(noPatch)).toMatchObject({ rebase_only: null });
  });

  it('billable files: CodeRabbit\'s count for this head, else Pointsman\'s', async () => {
    expect(await values(routes({ [COMMENTS]: () => [comment(NOTICE)] }))).toMatchObject({ billable_files: 2, price_stated: true });
    // About another head: CodeRabbit edits its summary in place, so the edit time does not tell; the commit it names does.
    expect(await values(routes({ [COMMENTS]: () => [comment(notice(5, OLD), AFTER)] }))).toMatchObject({ billable_files: 2, price_stated: false });
    expect(await values(routes({ [COMMENTS]: () => [comment(notice(5).replace(/Reviewing files[^\n]*/, ''), AFTER)] }))).toMatchObject({ price_stated: false });
    // Naming the head but edited before it was pushed: not about this push.
    expect(await values(routes({ [COMMENTS]: () => [comment(notice(5), BEFORE)] }))).toMatchObject({ billable_files: 2, price_stated: false });
    // The newest notice about the head wins.
    expect(await values(routes({ [COMMENTS]: () => [comment(notice(3), PUSHED), comment(notice(1), AFTER)] }))).toMatchObject({ billable_files: 1, price_stated: true });
    expect(await values(routes({ [COMMENTS]: () => [comment(notice(3))] }), [{ name: 'cr', type: 'coderabbit', at: '$.pull_request' }])).toMatchObject({ billable_files: 3 });
    // Without not_reviewed every changed file counts.
    expect(await values(routes(), [{ name: 'cr', type: 'coderabbit', at: '$.pull_request' }])).toMatchObject({ billable_files: 3, price_stated: false });
    expect(billableIn('This review includes **12** billable files')).toBe(12);
  });

  it('since when text counts: a push time that cannot be read is null, never NaN', () => {
    expect(headSince('2026-10-21T00:00:00Z', [])).toBe(Date.parse('2026-10-21T00:00:00Z'));
    expect(headSince('not a time', [])).toBeNull();
    expect(headSince(null, [])).toBeNull();
  });

  it('missing when someone other than CodeRabbit edited its comment or review', async () => {
    const editor = { __typename: 'User', login: 'alice', databaseId: 3 };
    const c = comment(notice(1));
    expect(await reason(routes({ [COMMENTS]: () => [c], '/graphql': gql([], false, { [c.id]: editor }) }))).toBe('error');
    const r = review('COMMENTED', HEAD, 'Outside diff range comments (1)');
    expect(await reason(routes({ [`${PR}/reviews`]: () => [r], '/graphql': gql([], false, { [r.id]: editor }) }))).toBe('error');
    // CodeRabbit editing its own comment is normal.
    const self = { __typename: 'Bot', login: 'coderabbitai', databaseId: 136622811 };
    expect(await values(routes({ [COMMENTS]: () => [c], '/graphql': gql([], false, { [c.id]: self }) }))).toMatchObject({ price_stated: true });
    // A comment the editors list does not have: not known, so missing.
    expect(await reason(routes({
      [COMMENTS]: () => [c],
      '/graphql': async (_u, init) => (String(init.body).includes('editor') ? editorsOf([], []) : graph()),
    }))).toBe('error');
    // GraphQL saw other text than REST (an edit between the two reads): the editor it names is not the text's.
    const later = (body: string) => async (_u: URL, init: RequestInit) => (String(init.body).includes('editor')
      ? editorsOf([{ id: c.id, body }], [], { [c.id]: self }) : graph());
    expect(await reason(routes({ [COMMENTS]: () => [c], '/graphql': later(notice(4)) }))).toBe('error');
    expect(await values(routes({ [COMMENTS]: () => [c], '/graphql': later(c.body) }))).toMatchObject({ price_stated: true });
    const rLater = async (_u: URL, init: RequestInit) => (String(init.body).includes('editor')
      ? editorsOf([], [{ id: r.id, body: 'Looks good' }], { [r.id]: self }) : graph());
    expect(await reason(routes({ [`${PR}/reviews`]: () => [r], '/graphql': rLater }))).toBe('error');
    // A node without an id (GraphQL's databaseId is nullable) is left out, not an error.
    const withNull = async (_u: URL, init: RequestInit) => {
      if (!String(init.body).includes('editor')) return graph();
      const e = editorsOf([c], []) as any;
      e.data.repository.pullRequest.comments.nodes.push({ databaseId: null, body: 'x', editor: null });
      e.data.repository.pullRequest.comments.totalCount = 2;
      return e;
    };
    expect(await values(routes({ [COMMENTS]: () => [c], '/graphql': withNull }))).toMatchObject({ price_stated: true });
    // Edits by others to someone else's comment do not matter.
    const own = comment('a note', AFTER, { login: 'bob', id: 5, type: 'User' }, null);
    expect(await values(routes({ [COMMENTS]: () => [own], '/graphql': gql([], false, { [own.id]: editor }) }))).toMatchObject({ price_stated: false });
  });

  it('only CodeRabbit\'s own account counts', async () => {
    const impostor = { login: 'coderabbitai[bot]', id: 99, type: 'Bot' };
    const person = { login: 'coderabbitai', id: 136622811, type: 'User' };
    expect(await values(routes({
      [`${PR}/reviews`]: () => [review('APPROVED', HEAD, '', impostor), review('APPROVED', HEAD, '', { login: 'mallory', id: 7, type: 'User' })],
      [STATUSES]: () => [status('Review completed', AFTER, impostor), { ...status('Review completed'), context: 'coderabbit-ish' }],
      // The real bot without its app, a look-alike with the app, a person who pastes the notice.
      [COMMENTS]: () => [comment(NOTICE, AFTER, crBot, null), comment(NOTICE, AFTER, impostor), comment(NOTICE, AFTER, person, null), comment(NOTICE, AFTER, { login: 'alice', id: 3, type: 'User' }, null)],
      '/graphql': gql([thread(false, { __typename: 'Bot', login: 'coderabbitai', databaseId: 1 })]),
      [`${REPO}/commits/${'d'.repeat(40)}/statuses`]: () => [status('Review completed', AFTER, impostor)],
    }))).toEqual({
      installed: false, ignored: false, reviewed_any: false, reviewed_head: false, in_progress: false,
      approved_head: false, rebase_only: false, changes_requested: false, unresolved_threads: 0, outside_diff_findings: false,
      billable_files: 2, price_stated: false,
    });
  });

  it('missing when a read fails or the head moved', async () => {
    expect(await reason(routes({ [`${PR}/reviews`]: () => new Response('{}', { status: 502 }) }))).toBe('error');
    expect(await reason(routes({ [COMMENTS]: () => new Response('{}', { status: 500 }) }))).toBe('error');
    expect(await reason(routes({ [STATUSES]: () => ({ wrong: 'shape' }) }))).toBe('error');
    expect(await reason(routes({ '/graphql': () => ({ errors: [{ message: 'x' }] }) }))).toBe('error');
    expect(await reason(routes({ [`${PR}/files`]: () => new Response('{}', { status: 500 }) }))).toBe('error');
    expect(await reason(routes({ [`${REPO}/pulls`]: () => new Response('{}', { status: 500 }) }))).toBe('error');
    expect(await reason(routes({
      [`${PR}/reviews`]: () => [review('APPROVED', OLD)],
      [`${REPO}/compare/${BASE}...${OLD}`]: () => new Response('{}', { status: 500 }),
      [`${REPO}/compare/${BASE}...${HEAD}`]: () => patch('@@ -1 +1 @@\n-a\n+b'),
    }))).toBe('error');
    expect(await reason(routes({ [PR]: () => ({ ...pullRequest(), head: { sha: OLD, ref: 'docs', repo: { id: 1, full_name: 'octo-org/demo' } } }) }))).toBe('stale');
    expect(await reason(routes({ [PR]: () => new Response('{}', { status: 404 }) }))).toBe('unavailable');
    const f = (await lookupFacts(crSpec, { pull_request: { repo: 'x', number: 7, head: HEAD } }, new CodeRabbitFactProvider({ auth: new TokenAuth(TOKEN) }))).cr!;
    expect(f).toEqual({ missing: true, reason: 'no_pr' });
  });

  it('shares one snapshot with the GitHub facts', async () => {
    const server = fakeGitHub(routes());
    const auth = new TokenAuth(TOKEN);
    const router = new ModuleRouter(new Map<string, FactProvider>([
      ['@pointsman/github', new GitHubFactProvider({ auth, fetch: server.fetchFn })],
      ['@pointsman/coderabbit', new CodeRabbitFactProvider({ auth, fetch: server.fetchFn })],
    ]));
    const facts = await lookupFacts([...crSpec, { name: 'copilot', type: 'github_copilot', at: '$.pull_request' }], state, router);
    expect(facts.cr?.missing).toBe(false);
    expect(facts.copilot?.missing).toBe(false);
    for (const path of [`${PR}/reviews`, `${PR}/files`, COMMENTS]) expect(server.calls.filter((c) => c.path === path).length, path).toBe(1);
    // Two GraphQL queries, each once: review state, and the editors of comments and reviews.
    expect(server.calls.filter((c) => c.path === '/graphql')).toHaveLength(2);
    // The editors are read after the comments and reviews, so an edit in between shows.
    const order = server.calls.map((c) => c.path);
    const editorsAt = server.calls.findIndex((c) => c.path === '/graphql' && c.body.includes('editor'));
    expect(editorsAt).toBeGreaterThan(order.lastIndexOf(COMMENTS));
    expect(editorsAt).toBeGreaterThan(order.lastIndexOf(`${PR}/reviews`));
    // The pull request: once at the start, and once more after each list that
    // describes it now (files, reviews, comments), so a push in between makes the facts stale.
    expect(server.calls.filter((c) => c.path === PR)).toHaveLength(4);
  });
});

const IN_PROGRESS_TEXT = 'Review in progress';

describe('the module', () => {
  const create = (env: Record<string, unknown>) => coderabbitModule.create(env, {});

  it('off by default, mock, or on with the GitHub settings', () => {
    expect(create({})).toBeUndefined();
    expect(create({ FACTS_CODERABBIT: 'off' })).toBeUndefined();
    expect(create({ FACTS_CODERABBIT: 'mock' })).toBeDefined();
    expect(create({ FACTS_CODERABBIT: 'on', FACTS_GITHUB: 'token', FACTS_GITHUB_TOKEN: TOKEN })).toBeInstanceOf(CodeRabbitFactProvider);
  });

  it('refuses settings that do not fit', () => {
    expect(() => create({ FACTS_CODERABBIT: 'on' })).toThrow(ConfigError);
    expect(() => create({ FACTS_CODERABBIT: 'on', FACTS_GITHUB: 'mock' })).toThrow(ConfigError);
    expect(() => create({ FACTS_CODERABBIT: 'yes' })).toThrow(ConfigError);
  });

  it('mock values fit the type', async () => {
    const f = await create({ FACTS_CODERABBIT: 'mock' })!.lookup({ type: 'coderabbit' }, new AbortController().signal);
    expect(resultError('coderabbit', f)).toBeNull();
  });
});

describe('changeSignature and hunkRanges (rebase_only)', () => {
  const file = (filename: string, patch: string | undefined, extra: Record<string, unknown> = {}) => ({ filename, status: 'modified', ...(patch !== undefined && { patch }), ...extra });

  it('hunkRanges reads each hunk\'s old start and length, 1 when the length is left out', () => {
    expect(hunkRanges('@@ -12,3 +14,4 @@ function name\n a\n-b\n+c\n@@ -40 +42 @@\n-x\n+y')).toEqual([{ start: 12, length: 3 }, { start: 40, length: 1 }]);
    expect(hunkRanges('@@ -0,0 +1,2 @@\n+a\n+b')).toEqual([{ start: 0, length: 0 }]);
    // Only at the start of a line: an added line that looks like a hunk header is text.
    expect(hunkRanges('@@ -1 +1 @@\n+ @@ -9,9 +9,9 @@')).toEqual([{ start: 1, length: 1 }]);
    expect(hunkRanges('')).toEqual([]);
  });

  it('changeSignature is the same for the same change, whatever the order of the files', () => {
    const a = file('a.md', '@@ -1 +1 @@\n-x\n+y');
    const b = file('b.md', '@@ -5,2 +5,2 @@\n-p\n+q\n r');
    expect(changeSignature([a, b])).toBe(changeSignature([b, a]));
    // Another line, path, status or earlier name is another change.
    expect(changeSignature([a])).not.toBe(changeSignature([file('a.md', '@@ -1 +1 @@\n-x\n+z')]));
    expect(changeSignature([a])).not.toBe(changeSignature([{ ...a, filename: 'c.md' }]));
    expect(changeSignature([a])).not.toBe(changeSignature([{ ...a, status: 'added' }]));
    expect(changeSignature([a])).not.toBe(changeSignature([{ ...a, previous_filename: 'old.md' }]));
  });

  it('changeSignature keeps hunk line numbers, except in the loose files', () => {
    const at1 = file('a.md', '@@ -1 +1 @@ intro\n-x\n+y');
    const at9 = file('a.md', '@@ -9 +9 @@ intro\n-x\n+y');
    expect(changeSignature([at1])).not.toBe(changeSignature([at9]));
    expect(changeSignature([at1], new Set(['a.md']))).toBe(changeSignature([at9], new Set(['a.md'])));
    // The text after the mark stays: another function is another change.
    expect(changeSignature([at1], new Set(['a.md']))).not.toBe(changeSignature([file('a.md', '@@ -9 +9 @@ other\n-x\n+y')], new Set(['a.md'])));
    // Only the named files are loose.
    expect(changeSignature([at1], new Set(['b.md']))).not.toBe(changeSignature([at9], new Set(['b.md'])));
  });

  it('changeSignature is null when a file has no patch, and fails on a file without a name', () => {
    expect(changeSignature([file('a.md', '@@ -1 +1 @@\n-x\n+y'), file('logo.png', undefined)])).toBeNull();
    expect(() => changeSignature([{ patch: '@@ -1 +1 @@' }])).toThrow('GitHub compare: unexpected answer');
    expect(() => changeSignature([null])).toThrow('GitHub compare: unexpected answer');
  });
});
