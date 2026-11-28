// What CodeRabbit's reviews, statuses and comments say, as pure functions
// over what the GitHub snapshot read (provider.ts reads, this file decides).
// Only CodeRabbit's own account counts.

import { isService, latestVerdict, type Account, type AppRun, type Comment, type Edit, type Editors, type Review, type ServiceAccount, type Status } from '@pointsman/github';

/** CodeRabbit's bot account and its GitHub App (the same on every repository). */
export const CODERABBIT: ServiceAccount = { login: 'coderabbitai[bot]', id: 136622811 };
export const CODERABBIT_APP = 347564;
/** The context of CodeRabbit's commit status. */
export const STATUS_CONTEXT = 'CodeRabbit';
/** Status descriptions that mean CodeRabbit reviewed the commit. Anything else, green or not, is no review. */
export const REVIEWED = new Set([
  'Review completed',
  'Review approved',
  'Approve command performed: Comments resolved. Approval completed',
]);
export const IN_PROGRESS = 'Review in progress';

/** A review by CodeRabbit (not a pending one). */
export const byCodeRabbit = (r: Review): boolean => r.state !== 'PENDING' && isService(r.by, CODERABBIT);

/** A comment by CodeRabbit: its bot account, made through its app (a comment made otherwise has no app). */
export const commentByCodeRabbit = (c: Comment): boolean => isService(c.by, CODERABBIT) && c.app === CODERABBIT_APP;

/** A status CodeRabbit set on the commit. */
export const statusByCodeRabbit = (s: Status): boolean => s.context === STATUS_CONTEXT && isService(s.by, CODERABBIT);

/** "Result: Success - Review completed": the part after the dash, as the commit status's description had it. */
const RESULT = /^Result: [A-Za-z]+ - ([^\n]+)/;

/**
 * CodeRabbit's check runs (its app, named "CodeRabbit") as the statuses it
 * set before early November 2026, so every reading of the status keeps
 * working (geolonia/pointsman#372): a run not completed is "Review in
 * progress"; a completed one has the text after "Result: … - " in its
 * summary ("Review completed", "Review skipped: …"), or else its title.
 */
export function statusesFromRuns(runs: AppRun[]): Status[] {
  // The run is the app's own: its bot account, as a status of the app would name it.
  const by = { login: CODERABBIT.login, id: CODERABBIT.id, bot: true };
  return runs.filter((r) => r.name === STATUS_CONTEXT).flatMap((r): Status[] => {
    const inProgress = { context: STATUS_CONTEXT, state: 'pending', description: IN_PROGRESS, by, at: r.started };
    if (r.status !== 'completed') return [inProgress];
    const done = r.conclusion === 'success' || r.conclusion === 'skipped' || r.conclusion === 'neutral';
    const result = { context: STATUS_CONTEXT, state: done ? 'success' : 'failure', description: RESULT.exec(r.summary)?.[1]?.trim() || r.title, by, at: r.completed || r.started };
    // A review that ran, whatever its end (success, failure, cancelled, timed out): its start too, as the
    // statuses had it ("Review in progress", then the result), so a review that started soon after a paid
    // command counts for it however long it took. A skipped run started no review: only its result.
    // The result first: at the same time, it is the latest (the sort is stable).
    return r.conclusion !== 'skipped' && r.started ? [result, inProgress] : [result];
  });
}

const IGNORE = /@coderabbitai\s+ignore\b/i;
const SUMMARY_START = '<!-- This is an auto-generated comment: release notes by coderabbit.ai -->';
const SUMMARY_END = '<!-- end of auto-generated comment: release notes by coderabbit.ai -->';

/**
 * The parts of a text outside its blocks (a start, then the first end after
 * it), as text.split(/start[\s\S]*?end/g) gives them, in linear time: a
 * start with no end after it is not a block, and the text from there on
 * stays one part.
 */
export function outsideBlocks(text: string, start: string, end: string): string[] {
  const parts: string[] = [];
  let from = 0;
  for (;;) {
    const open = text.indexOf(start, from);
    if (open === -1) break;
    const close = text.indexOf(end, open + start.length);
    if (close === -1) break;
    parts.push(text.slice(from, open));
    from = close + end.length;
  }
  parts.push(text.slice(from));
  return parts;
}

/**
 * The ignore line in a pull request's description, outside CodeRabbit's own
 * summary block there: a summary that quotes the command (a pull request
 * about it) is not the author switching CodeRabbit off. Only whole blocks
 * (start and end marker) are left out, as the GitHub connector does: a lone
 * start marker an author wrote does not hide the text after it.
 */
export function ignoredBy(body: string): boolean {
  // Each part outside the summaries on its own: joining them could make a command out of text before and after a block.
  return outsideBlocks(body, SUMMARY_START, SUMMARY_END).some((part) => IGNORE.test(part));
}

/**
 * Plain text of a comment: tags and bold marks removed. A tag is "<" to the
 * next ">", each one a space, as /<[^>]*>/g replaced them; a "<" with no ">"
 * after it stays.
 */
export const plain = (body: string): string => outsideBlocks(body, '<', '>').join(' ').replaceAll('**', '');

/** CodeRabbit's count of the files a review bills ("This review includes N billable files …"); null when the text has none. */
export function billableIn(body: string): number | null {
  const m = /includes (\d{1,6}) billable files?/i.exec(plain(body));
  return m ? Number(m[1]) : null;
}

/**
 * Since when text counts for the head commit: when the head was pushed, or,
 * when that is not known, CodeRabbit's first status on the head (it sets
 * one when it sees a new head). Null when neither is known: then nothing
 * counts for the head.
 */
export function headSince(pushedAt: string | null, head: Status[]): number | null {
  // A push time that cannot be read is null (nothing counts), never NaN.
  if (pushedAt) {
    const at = Date.parse(pushedAt);
    return Number.isFinite(at) ? at : null;
  }
  const first = head.filter(statusByCodeRabbit).map((s) => Date.parse(s.at)).filter(Number.isFinite).sort((a, b) => a - b)[0];
  return first ?? null;
}

/**
 * The commit a CodeRabbit comment is about: its summary names the range it
 * reviews ("… between <commit> and <commit>"); the second one. Null when
 * the comment names none.
 */
export function commentHead(body: string): string | null {
  const m = /\bbetween ([0-9a-f]{40}) and ([0-9a-f]{40})\b/i.exec(plain(body));
  return m ? m[2]!.toLowerCase() : null;
}

/**
 * CodeRabbit's newest stated billable count for the head: from its comments
 * that name the head as the commit they are about. CodeRabbit edits its
 * summary in place, so the time of an edit does not tell which head a count
 * is for; the commit it names does (and an edit before the push, when that
 * time is known, is not about this push).
 */
export function statedBillable(list: Comment[], head: string, pushedAt: string | null = null): number | null {
  const pushed = pushedAt === null ? NaN : Date.parse(pushedAt);
  const newest = list
    .filter(commentByCodeRabbit)
    .filter((c) => commentHead(c.body) === head)
    // When the push time is known, also edited after it.
    .filter((c) => !Number.isFinite(pushed) || Date.parse(c.updated) >= pushed)
    .sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
  for (const c of newest) {
    const n = billableIn(c.body);
    if (n !== null) return n;
  }
  return null;
}

/** The latest status CodeRabbit set on the head, or undefined (GitHub lists them newest first; a status without a time does not count). */
export function latestStatus(head: Status[]): Status | undefined {
  return head.filter(statusByCodeRabbit).filter((s) => Number.isFinite(Date.parse(s.at))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
}

/**
 * Whether someone other than CodeRabbit edited one of its comments or
 * reviews (people with write access can). Then its text is not only
 * CodeRabbit's, and nothing read from it can be trusted. A comment or
 * review of CodeRabbit's that the editors list does not have, or has with
 * other text than the copy read (edited between the two reads), counts as
 * edited (not known).
 */
export function editedByOthers(comments: Comment[], reviews: Review[], editors: Editors): boolean {
  const touched = (item: { id: number | null; body: string }, map: Map<number, Edit>) => {
    const edit = item.id === null ? undefined : map.get(item.id);
    if (edit === undefined || edit.body !== item.body) return true;
    return edit.by !== null && !isService(edit.by, CODERABBIT);
  };
  return comments.filter(commentByCodeRabbit).some((c) => touched(c, editors.comments))
    || reviews.filter(byCodeRabbit).some((r) => touched(r, editors.reviews));
}

export interface ReviewValues {
  reviewed_any: boolean;
  reviewed_head: boolean;
  in_progress: boolean;
  approved_head: boolean;
  changes_requested: boolean;
  outside_diff_findings: boolean;
  /** The commit CodeRabbit's latest verdict approved, if any (for rebase_only). */
  approved: string | null;
}

/** What CodeRabbit's reviews and its statuses on the head say. */
export function reviewValues(reviews: Review[], head: Status[], headSha: string): ReviewValues {
  const own = reviews.filter(byCodeRabbit);
  const verdict = latestVerdict(own);
  const statuses = head.filter(statusByCodeRabbit);
  // The status is per commit: a "reviewed" description on the head means the head was reviewed.
  const reviewedHead = own.some((r) => r.commit === headSha) || statuses.some((s) => REVIEWED.has(s.description));
  return {
    reviewed_any: own.length > 0 || reviewedHead,
    reviewed_head: reviewedHead,
    // A queued run may have no time yet: it is in progress all the same.
    in_progress: latestStatus(head)?.description === IN_PROGRESS
      || head.some((s) => statusByCodeRabbit(s) && s.description === IN_PROGRESS && !Number.isFinite(Date.parse(s.at))),
    approved_head: verdict?.state === 'APPROVED' && verdict.commit === headSha,
    changes_requested: verdict?.state === 'CHANGES_REQUESTED',
    // From its latest review with text: an approval without text does not take findings back.
    outside_diff_findings: /Outside diff range comments/i.test(own.filter((x) => x.body.trim() !== '').at(-1)?.body ?? ''),
    approved: verdict?.state === 'APPROVED' ? verdict.commit : null,
  };
}

/**
 * Whether CodeRabbit runs in the repository: anything of CodeRabbit's on
 * this pull request; else its status on the heads of other recent pull
 * requests. Null when it cannot tell (no other pull requests).
 */
export function installedFrom(here: boolean, others: (() => Promise<Status[][]>)): Promise<boolean | null> {
  if (here) return Promise.resolve(true);
  return others().then((heads) => (heads.length === 0 ? null : heads.some((list) => list.some(statusByCodeRabbit))));
}

/** A review thread CodeRabbit started. */
export const isCodeRabbitThread = (by: Account): boolean => isService(by, CODERABBIT);
