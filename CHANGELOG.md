# Changelog

Pointsman follows [semantic versioning](https://semver.org/). Before 1.0, a
minor release (0.x) may change the API, the profile format or the decision
log; the notes say how. Each release is a tag on `main`; its version is in
`package.json`, `openapi.yaml` (`info.version`) and `src/version.ts` (also
the MCP server's version), and, while the fact modules are released with
the engine, in each `packages/*/package.json` and module definition (a test
checks they agree). A deployment pins
the engine by commit in its config repository: to use a release, set
`ref` in `engine.json` to the commit of its tag
(`git rev-parse 'v<version>^{commit}'`, for example `v0.2.0`, which also
works for annotated tags).

## 0.27.1 (2026-11-29)

A fix for the CodeRabbit facts. CodeRabbit now reports as a check run, no longer as a commit status, and the facts read both again (#373, #372).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.27.1`, and change modules pinned with a version in `modules` to `@0.27.1` (for example `@pointsman/coderabbit@0.27.0` → `@pointsman/coderabbit@0.27.1`). No migration, no new secrets, no configuration change. The GitHub App for the facts needs Checks read. It has it already where it reads `github_checks`; otherwise add it.
- **Decisions may change.** Profiles that read the CodeRabbit facts may decide differently from now on. Since early November 2026, `installed` was false on a fresh pull request, and `in_progress`, `reviewed_head` and `paid_for_head` could miss CodeRabbit's reviews. Now they see them again.

What changed:

- **CodeRabbit facts** (#373): between late October and early November 2026, CodeRabbit stopped setting its commit status `CodeRabbit` and began reporting as a check run of its GitHub App.
  - **What is read:** the facts read both. A check run of CodeRabbit's app (by app id, named `CodeRabbit`) counts as a status of its bot. Its description is the text after `Result: … - ` in the summary ("Review completed", "Review skipped: …"); a run not yet completed is "Review in progress".
  - **Start times:** a run that ran a review, whatever its end, also counts from its start, as the statuses did. So a review that started soon after a paid command counts for `paid_for_head` however long it took. A skipped run counts only at its end.
  - **Untimed runs:** a queued run without a time counts as in progress.
  - **Docs:** docs/profile-format.md "CodeRabbit reviews".
- **GitHub module:** the snapshot reads one app's check runs on the head and on the recent heads (`headAppRuns`, `recentHeadAppRuns`).
- **Threat model:**
  - `P-SERVICE-ACCOUNT-ONLY` and two input rows name the check runs, matched by app id.
  - It stays bound to `v0.24.1`.

## 0.27.0 (2026-11-29)

The GitHub connector can post CodeRabbit's free commands itself (#369, #220): a new action kind, `coderabbit`. Nothing changes for a deployment that does not map it.

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.27.0`, and change modules pinned with a version in `modules` to `@0.27.0` (for example `@pointsman/github@0.26.0` → `@pointsman/github@0.27.0`). No migration, no new secrets, no new GitHub App permission or event, no configuration change.
- **To use `coderabbit`:**
  1. Give the connector's GitHub App a CodeRabbit review seat. CodeRabbit ignores commands from accounts without one. It lists the app only after the app has opened a pull request in the organization, so let it open one throwaway pull request first.
  2. Set a usage limit for the app's seat in CodeRabbit.
  3. Map decision actions in `GITHUB_CONNECTOR` `actions`, for example `{ "do": "coderabbit", "command": "rate_limit" }`.

What changed:

- **GitHub connector** (#369): the action kind `coderabbit`, with `command` one of `review`, `approve` or `rate_limit`.
  - **The comment:** the connector writes one comment with its marker, the command on a line of its own and the decision id. Never text from the pull request.
  - **Records:** one per command, so `rate_limit`, `review` and `approve` can each be posted on one commit.
  - **Posting again:** the same command may be posted again on the same commit after 10 minutes, at most 3 times per commit, profile and command, because CodeRabbit may ignore a command while busy or rate limited. A post left open by a stop keeps its reserved count.
  - **Where it never posts:** a draft, a closed pull request, or one from a fork.
  - **No paid review:** there is no command for `--use-credits`.
  - **Docs:** docs/github-connector.md "CodeRabbit commands".
- **Threat model:**
  - `P-CONNECTOR-ACTIONS-MAPPED` covers `coderabbit`.
  - New: `D-CONNECTOR-CODERABBIT-ALLOWANCE`. A command uses the allowance of the app's seat, not the pull request author's, and "posted" does not mean "reviewed".
  - It stays bound to `v0.24.1`.

## 0.26.0 (2026-11-28)

Limits on `state` for every decide request (#365, #98), and the GitHub connector approves nothing while a change request stands (#366). A request within the new limits is answered as before.

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.26.0`, and change modules pinned with a version in `modules` to `@0.26.0` (for example `@pointsman/github@0.25.0` → `@pointsman/github@0.26.0`). No migration, no new secrets, no new GitHub App permission or event, no configuration change.
- **Clients:** a `state` nested deeper than 64 levels is now refused with `400 invalid_request`, and one whose state after the profile's `input` mapping (without images) is larger than 1 MiB as JSON in UTF-8 with `413 invalid_request`, over HTTP, MCP and internal calls alike. Check that no client sends larger state; the GitHub connector (at most about 300 KB with the largest `diff` setting) and the FIWARE bridge's demo entities stay well below.

What changed:

- **State limits** (#365): checked in the shared decide path, before any fact lookup or model call. Fields that the `input` mapping does not read do not count toward the 1 MiB; images are counted separately as before. The depth is measured without recursion and without copying the input: before, about 5,000 levels of nesting (a request of 10 KB) made the hashing of the state overflow and the engine answer `500`. Over HTTP the request body stays limited to 14 MiB. Documented in `openapi.yaml` (`DecideRequest.state`, the decide `413`) and docs/profile-format.md "Fields".
- **GitHub connector** (#366): right before an approval it also reads the reviews, and approves nothing while a change request stands. Under a review rule, GitHub's review decision says whether one stands; without one, someone's latest verdict other than the author's and the app's counts, and with more than 100 reviews, or a review GitHub gives without an id, it approves nothing. When the reviews cannot be read, the run is tried again. CI is not read again: a required check that fails in between still blocks the merge under the ruleset, and the next decision withdraws the approval (docs/github-connector.md "Actions").
- **Threat model:** the new property `P-STATE-BOUNDED`; `D-STATE-SIZE` narrowed to what stays unbounded (a state within the limits that is larger than the model's context, and an MCP body limit below the platform's); `P-CONNECTOR-APPROVE-HEAD` reads the reviews before approving. It stays bound to `v0.24.1`.

## 0.25.0 (2026-11-28)

Decision log retention: a deployment can set how long the log keeps decisions, and the cron deletes older ones (#362). Also: scripts that print only a few lines exit only after their output is written (#358), and the website has a Markdown version of every page with a Copy menu (#359, #360). Without the new setting, the engine's API, profiles, decisions and decision log are unchanged.

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.25.0`, and change modules pinned with a version in `modules` to `@0.25.0` (for example `@pointsman/github@0.24.2` → `@pointsman/github@0.25.0`). No new secrets, no new GitHub App permission or event.
- Apply the database migration `0009_decisions_created.sql` (an index on `decisions.created_at`). The deploy workflow applies migrations before it deploys the engine.
- **Optional:** set the Worker variable `DECISION_LOG_DAYS` (a whole number of days, 30 to 36500) to keep decisions that long. Unset, the log keeps every decision, as before. See docs/decision-log.md "Retention".

What changed:

- **Decision log retention** (#362): with `DECISION_LOG_DAYS` set, the cron trigger (every 5 minutes) deletes up to 500 decisions older than that per run, with their feedback. A decision whose review or callback is still pending is kept until it is done; close stale reviews so they go too. Stats, replays, `Idempotency-Key` and chains see only what is left (docs/decision-log.md "Retention"). A bad value is logged and deletes nothing; `scripts/check-config.mjs` refuses it in `wrangler.jsonc`. The `DecisionLog` interface has a new method, `purge(before, limit)`; a log of your own must implement it (docs/adapters.md).
- **Scripts** (#358): the remaining scripts that call `process.exit()` after printing wait until stdout and stderr have written everything (#352).
- **Website** (#359, #360, #361): a Markdown version of every docs page (`/docs/how-to/deploy.md` for `/docs/how-to/deploy/`), a Copy menu at each page's title (copy as Markdown, view it, open it in Claude or ChatGPT), and placeholders such as `<login>` in prose shown instead of hidden.

## 0.24.2 (2026-11-26)

A maintenance release: newer development tools (wrangler 4.163 among them, which deploys use), scripts that no longer cut their own output short (#351), dates in the website's sitemaps (#354), and the threat model bound to `v0.24.1` (#350). The engine's API, profiles, decisions and decision log are unchanged.

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.24.2`, and change modules pinned with a version in `modules` to `@0.24.2` (for example `@pointsman/github@0.24.1` → `@pointsman/github@0.24.2`). No migration, no new secrets, no new GitHub App permission or event, no configuration change.
- A deployment that runs `wrangler` from its engine checkout deploys with wrangler 4.163.0 (was 4.158.0).

What changed:

- **Scripts** (#351): `scripts/test-profile.mjs`, `scripts/validate-profiles.mjs` (the config repositories' Validate check) and `scripts/check-profile-versions.mjs` exit only after everything they printed is written. On a pipe, `process.exit()` right after printing could drop the end of a long output, such as the summary line; this made the test-profile test fail now and then on CI. `scripts/check-core.mjs` sets the exit code instead of exiting, and skips its second check after a failed compile. Scripts that print only a few lines before they exit are left as they are (#352).
- **Website** (#354): every URL in `/sitemap.xml` and in the docs sitemap has a `<lastmod>`, the date of the last commit that changed the page's source. The landing pages link to their sitemap. A build from a shallow clone that cannot fetch the history writes no dates rather than wrong ones.
- **Threat model** (#350): bound to `v0.24.1`; every claim that waited for a release names the release that shipped it, and the backtest with real reports promised in Q49 has run. It stays bound to `v0.24.1`: this release changes no code it cites.
- **Development dependencies** (#353): wrangler 4.163.0, `@cloudflare/vitest-plugin` 1.8.3, oxlint 1.94.0, Starlight 0.43.1 and `@astrojs/markdown-remark` 7.3.9.
- **Code owners** (#355): `catalog-info.yaml` is owned by the `@geolonia/pointsman` team.

## 0.24.1 (2026-11-25)

A fix for the FIWARE bridge: a `207` on one of its writes is tried again, not acked, so no result is lost when the broker leaves attributes unwritten (#347, #348).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.24.1`, and change modules pinned with a version in `modules` to `@0.24.1` (for example `@pointsman/github@0.24.0` → `@pointsman/github@0.24.1`). No migration, no new secrets, no new GitHub App permission or event, no configuration change.
- **FIWARE bridge in direct mode** (no `BRIDGE_QUEUE`): a `207` on a write now answers the broker `502`, not `200`. A broker that answers `207` every time (always refusing one attribute) then fails every notification, and GeonicDB pauses the subscription after an hour. With the queue, such a message ends in the dead-letter queue instead; use the queue where that matters.

What changed:

- **FIWARE bridge** (#348): a `207` on any of the bridge's attribute writes (the result, the Decision or Task entity's updates, a review's result or Task, a work order's Decision) is a failure a retry may fix, like a `5xx`: the queue retries it with back-off, then dead-letters it; direct mode answers `502`. Until 0.24.0 it was answered `200` and the result lost, since no later notification comes while the inputs stay the same. A retry makes no second decision (the same `Idempotency-Key`).
- A retry finishes a write a `207` left half done instead of taking it as done: a Decision resolved without `finalAction`, or with this write's `finalAction` and another of its attributes missing, and a Task cancelled with another `statusLabel` or none. A Task someone else cancelled with another label gets the bridge's label; its progress stays cancelled.
- A work order writes the Decision's `reviewStatus: resolved` last, in a write of its own, so the `/reviews` notification it starts carries a complete Decision. When the Decision is already resolved by this work order (or left resolved but incomplete by an earlier bridge) and the result still waits, the work order runs the `/reviews` step itself, also on a retry, keeping the review values the Decision has. Another writer's resolution stays when it names another `finalAction` or `reviewedBy`; one with neither cannot be told from the bridge's own half write and is finished like one.
- **Threat model**: amended a sixteenth time for #347. It is still bound to `v0.18.0`.

## 0.24.0 (2026-11-24)

The rest of the review of 2026-11: no token can take the internal client's name (#330), small fixes (#331, #332; also `people_answers` in MCP `list_profiles`), the GitHub connector keeps its App tokens between runs (#333), missing tests and a stricter module registry (#334), two races in the GitHub snapshot (#339), the open CodeQL alerts (#345), and the largest files split by job (#335–#338, #340, #341).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.24.0`, and change modules pinned with a version in `modules` to `@0.24.0` (for example `@pointsman/github@0.23.0` → `@pointsman/github@0.24.0`); an old pin stops validation and the build. No migration, no new secrets, no new GitHub App permission or event.
- **A Worker that builds the FIWARE bridge from an engine checkout** (the demos do): `packages/fiware/src/bridge.ts` now imports the files beside it with `.ts` extensions, so its `tsconfig.json` needs `"allowImportingTsExtensions": true` in the same change that moves its `engine.json` here; otherwise `tsc` fails with TS5097 (#341).
- `scripts/tokens.mjs` reads `INTERNAL_CLIENT` from the Wrangler config (`--config`, else the one wrangler finds from the current folder up): `create` and `rotate` refuse its client name, and `list` marks a token that has it (#330). A JSON or JSONC config that cannot be read is now an error, a TOML config a warning, and where wrangler would redirect to a generated config, `--config` is required. It exits 2 only for bad options and 1 for every other failure (#332). It does not see an `INTERNAL_CLIENT` set only as a secret or in `.dev.vars`; and while a deployment moves to internal calls, `rotate` of the connector's old token is refused too: revoke it instead.
- `INTERNAL_CLIENT` profile ids, and the GitHub connector's, must have the profile schema's id form (no `_`, at most 63 characters), as every profile id has (#331, #332).
- `test-profile` and `replay-profile` refuse a `--url` with a user name, password, query or fragment (#336).
- GitHub facts can be `stale` in more cases: a push while the file list is read (before: an error, or a `github_pr` field without a value), and a base branch that moved to another commit while it is read (#339). The next event or recheck reads them again.
- deploy-watch: `cancel-update` is on for `true`, `True` or `TRUE` (#331).
- For third-party fact modules: the registry refuses a fact type whose `cases` rules name unknown fields or give values the engine would refuse (#334), and `FactLog.recent` refuses a `limit` that is not a whole number (#331).

What changed:

- **Tokens** (#330): no token gets the client name of `INTERNAL_CLIENT`, whose decisions it would share; after setting or changing `INTERNAL_CLIENT`, run `tokens.mjs list` and revoke a token it marks once internal calls work.
- **GitHub connector** (#333, #331): one GitHub client per app (id, key, scope) per isolate, so installation tokens are kept between runs, each for its one repository, until 5 minutes before they expire; a 401, 404 or a 403 that is not a rate limit drops the token, and a 401 is tried again. A fork is told by repository id.
- **GitHub facts** (#339, #331, #345): the snapshot re-reads the pull request before it counts the file list, and compares the base commit after it; `checks` is cached per ignored check (`FACTS_GITHUB_IGNORE_CHECK`); a login with a trailing hyphen is not looked up; a `pnpm-lock.yaml` `version:` line that cannot be read counts as a change of source for `github_bump`.
- **Smaller changes** (#331): a GSI position at lon 180 or lat ±90 gives the edge tile; an unreadable push time gives the CodeRabbit facts no time instead of NaN.
- **Engine** (#333, #331, #335): dependencies are built once per request; MCP `list_profiles` reads each profile once and lists `people_answers`; REST and MCP share the feedback and decision code; the test-token 403s name what such a token may do; `explain` fills a fact's name literally (#345).
- **Scripts** (#332): `validate-profiles` marks every file with a duplicate id; the profile library no longer exits when imported; `ai-gateway.mjs` reads the credentials once and reports a network error.
- **Security scanning** (#345, #338): no regular expression that can backtrack on long input in the lockfile, Link-header, CodeRabbit-comment and URL parsers; the open CodeQL alerts are closed.
- **Code layout** (#335–#338, #340, #341): `src/decide.ts`, `packages/github/src/provider.ts`, `packages/github/src/connector/pull-request.ts` and `packages/fiware/src/bridge.ts` split into files by job, the code moved, not changed (except `nextCursor`, below); REST and MCP share code (#335), and shared helpers replace duplicated code (#336).
- **Tests** (#334): the idempotency race, FIWARE dead letters, Task entities, the test-token routes, GitHub helpers and two scripts.
- **Threat model**: amended for #263, #268, #275, #339 and #345 (citations for #265), and the review's remaining suggestions (#342). It is still bound to `v0.18.0`; it is not yet bound to 0.19.0 to 0.24.0.

## 0.23.0 (2026-11-23)

Fixes from a review of the engine, the connectors and the Actions: signed callbacks name the client and the URL (#281), stricter model answers and profile names (#313), the FIWARE bridge gets time limits (#323), GitHub and GSI facts say "not known" instead of guessing (#307, #309), and more errors are caught and logged (#319, #324, #325, #326). New checks: oxlint, and `check-config` requires `global_fetch_strictly_public` (#328).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.23.0`, and change modules pinned with a version in `modules` to `@0.23.0` (for example `@pointsman/github@0.22.0` → `@pointsman/github@0.23.0`); an old pin stops validation and the build. No migration, no new secrets, no new GitHub App permission or event.
- `scripts/check-config.mjs` refuses a `wrangler.jsonc` whose `compatibility_flags` lack `global_fetch_strictly_public` or turn it off with `global_fetch_private_origin`, also in an environment that sets its own flags. The template has the flag already.
- Callback receivers: the signed body has two more fields, `client` and `callback_url`. The signature is made as before, so a receiver that checks only the signature keeps working. To be safe against other clients of the same deployment, check that both are your own; a receiver that refuses unknown fields must accept them (docs/reviews.md "Callbacks").
- A model server (`MODEL_SERVER_URL`) must send a complete probability map for every `choice` and `score` answer; an incomplete one is now `model_error`. Workers AI models and the mock already do.
- A profile that uses `__proto__`, `constructor`, `prototype` or another `Object.prototype` name as a question, fact, input or required-decision name, or as an option value, no longer validates. No bundled or example profile does.
- `build-profiles` now reads subfolders and refuses duplicate ids, as `validate-profiles` and `publish-profiles` already did.
- FIWARE bridge: new optional setting `POINTSMAN_TIMEOUT_SECONDS` (10 to 600, default 60). A subscription that names a route not in `BRIDGE_ROUTES` now gets `404`. Entities whose inputs have several instances decide once more after the upgrade.
- Deploy token: the first deploy needs **Workers Admin**, not Workers Editor (docs only; the template's comment says so).

What changed:

- **Callbacks** (#281): the body names the `client` that decided and the `callback_url` it was sent to, inside the signed body; `openapi.yaml` has a `CallbackPayload` schema. The cron retry takes the time per item: each item's lease, signing time and next retry time are its own, and an error in one item no longer stops the batch.
- **Model answers** (#313): a `choice` or `score` answer needs a probability for every option, adding up to 1 within a margin for rounding (0.02, or half a hundredth per option when that is more, at most 0.1). An option that an older logged decision lacks reads as unknown in a later profile's rules (fail safe), not 0. A person's correction keeps the model's options, at 0 except the person's value.
- **Profile names** (#313): `Object.prototype` names are refused by the schema and by the FIWARE bridge for required decisions; the policy reads answers and facts with `Object.hasOwn`.
- **GitHub facts** (#307): a failed read inside `github_pr` gives only its own field "not known" (`author_member` and `author_sole_code_owner` no value, `pushed_by_author` `unavailable`) instead of making the whole fact missing. At most 20 `CODEOWNERS` teams are read. A rate-limited 403 is `error`, not `unavailable`.
- **GitHub connector** (#319): an answer that is not a list is an error, not an empty list; more than 1,000 comments without the connector's own is "not known", so it never posts a second decision comment. A pull request answer without `state` and `draft` is an error, never "closed".
- **GSI facts** (#309): a place outside Japan's box is `unavailable` instead of "not in a zone"; a tile that is not 256 × 256 is an error; a PNG colour key reads as transparent.
- **FIWARE bridge** (#323): a 207 on the first result write is a failure; every call has a time limit (10 s to the broker, `POINTSMAN_TIMEOUT_SECONDS` to Pointsman); a decision whose request was aborted is not logged; inputs with several instances are hashed by every value; keyValues inputs are refused with a clear error; unknown routes answer 404.
- **Errors** (#324): an unexpected MCP tool error is logged and answered as `internal error` without details. OAuth login errors (GitHub down, or no login or account id) go back to the client as `access_denied`. A deployment with no adapter for any model calls no fact source, and a 502 no longer waits for fact lookups. Workers AI calls have a 10 s limit also without AI Gateway, and their errors keep only the kind of error.
- **Actions** (#325): triage sets its outputs before it adds labels and keeps both errors. deploy-watch asks nothing until CloudFormation works on a watched stack, fails with `result=not-started` when the command cannot start, and counts only cancels in a row.
- **Scripts** (#326): one profile loader for all six profile scripts. `GET /v1/reviews` and the facts log lookup work for tokens with 100 or more profiles. `publish-profiles` writes the KV index from a file. `tokens.mjs` refuses a record over 1024 bytes and checks that a token exists before it revokes it.
- **OpenAPI** (#327): descriptions with a comma are quoted, and the build fails on such mistakes; the HTTP API reference shows inline schemas, parameter types and response headers; a test checks the `/v1` routes against openapi.yaml.
- **Checks** (#328, #316, #322): oxlint runs in `pnpm check` and CI; the version test covers every package; the test-profile test shows why it failed.
- **Docs and site**: tutorials *Real answers, with photos* and *Put it online*, a *Choose a setup* page (#310, #311, #315, #318), and a sitemap for the landing pages (#301).
- **Threat model**: amended for #281, #307, #309, #313, #319, #323, #324, #325, #326 and #328. It is still bound to `v0.18.0`; it is not yet bound to 0.19.0 to 0.23.0.

## 0.22.0 (2026-11-13)

MCP tools tell clients which calls only read and which change things, and every MCP result is also structured content (#298). The FIWARE bridge queue keeps only each entity's id and type (#292).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.22.0`, and change modules pinned with a version in `modules` to `@0.22.0` (for example `@pointsman/github@0.21.0` → `@pointsman/github@0.22.0`); an old pin stops validation and the build. No migration, no new secrets, no new GitHub App permission or event.
- MCP clients see the new tool annotations and `structuredContent` after they reconnect. Nothing changes for clients that read only the text. A client that asks the user before destructive tools may now ask before `decide`.
- Bridge: messages already on the queue in the old shape still work; the consumer reads only `id`, `type` and `deletedAt`, then the entity from the broker. Old-shape messages already queued or dead-lettered keep their copy of the entity until they are handled or purged.

What changed:

- **MCP annotations**: `list_profiles`, `explain_profile`, `replay_profile` and `get_decision` are marked read-only. `decide` is marked as a destructive write that asks an AI model: with a `ref` it marks the caller's earlier pending reviews for that ref as superseded. `submit_feedback` is a write that adds feedback. Clients can use these hints, for example to decide which calls need the user's confirmation.
- **MCP structured content**: every tool result also carries `structuredContent`, with the same JSON as text. Tool errors stay text only.
- **FIWARE bridge**: with a queue, the bridge puts only each entity's id and type on it (and `deletedAt` for a deletion), not the whole notified entity. New messages hold no copy of what a person wrote, in the queue or the dead-letter queue, and every message fits the queue's size limit, so the path for messages that were too large is gone.
- **Site**: the demos page has a buildings demo tile, a full-width intro, shorter texts and new screenshots (#293, #294, #295, #297).
- **Threat model**: the bridge queue consumer row is amended (#292). It is still bound to `v0.18.0`; it is not yet bound to 0.19.0 to 0.22.0.

## 0.21.0 (2026-11-09)

Profiles can let the model look at photos (#289).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.21.0`, and change modules pinned with a version in `modules` to `@0.21.0` (for example `@pointsman/github@0.20.0` → `@pointsman/github@0.21.0`); an old pin stops validation and the build. No migration, no new secrets, no new GitHub App permission or event.
- `POST /v1/decide/{profile}` now refuses a body over 14 MiB with `413`, also one sent without `Content-Length`. Smaller bodies are not affected.
- Photos go to the model service as sent. On Workers AI with an AI Gateway set (`AI_GATEWAY_ID`), a call with photos goes through the gateway without its log, so the gateway keeps no photo. A model server (`MODEL_SERVER_URL`) gets the photos in the same `images` field: it must support them, and what it keeps is its own.

What changed:

- **Profiles**: `images: { path, max }` sends up to `max` (1 to 4) photos from the request to the model, beside the state: base64 data URLs of PNG, JPEG or WebP images. They are checked before any model call (the first bytes must match the type, at most 4 MiB each and 8 MiB together, the whole model request at most 13 MiB); anything else is `400 invalid_request`, naming the image by its place where one image is at fault. A missing path, `null` or an empty list means no photos. Clef takes at most 16 megapixels per image; the engine does not read sizes in pixels, so a larger image fails at the model service (`502 model_error`).
- **Validator**: a profile with images needs `input` and questions. No `input` path and no fact's `at` may read the images (array indices are compared as numbers), and no `input` name may be the first key of the images path (over MCP the state is mapped by name).
- **Photos are never stored**: not in the decision log, also not with `log.store_state`. The state hash of a request with photos covers a SHA-256 of each photo, so the log shows when two requests had the same state and the same photos.
- **Errors**: a Workers AI error for a call with photos keeps no message from the model service (it could repeat the photos); other Workers AI error messages are cut to 200 characters in the logs.
- **explain-profile** says that the AI also sees up to N photos and that they are never stored. For a rules-only profile it no longer says "No AI is asked" twice.
- **Docs**: profile-format "Images" (English and Japanese), models.md, decision-log.md and the HTTP API reference (`413`).
- **Threat model**: amended for images (#289), with one question answered on 2026-11-07. It is still bound to `v0.18.0`; it is not yet bound to 0.19.0, 0.20.0 or 0.21.0.

Tested live before the merge: Clef-flash sees the photos, and the AI Gateway logs no call with photos.

## 0.20.0 (2026-11-07)

Rules can read values from the request: a new fact module for numbers, texts and yes-or-no values (#287).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.20.0`, and change modules pinned with a version in `modules` to `@0.20.0` (for example `@pointsman/github@0.19.0` → `@pointsman/github@0.20.0`); an old pin stops validation and the build. No migration, no new secrets, no new GitHub App permission or event.
- New module `@pointsman/facts-field`: add it to `modules.facts` to use it (a deployment without `modules` has it already). It reads no settings and calls no service, so it works with every `FACTS_MODE`.
- A value fact keeps the value it read with the decision, also without `log.store_state`: use it only for values that may be kept (docs/decision-log.md "What is stored").

What changed:

- **`@pointsman/facts-field`** (new): the fact types `field_number`, `field_text` and `field_flag` give a rule one value from the request, at the fact's `at` path, exactly as sent: a finite number, a text of at most 64 characters (for codes, not free text), or true or false. A value is never converted (`"1981"` is not a number); a missing value is `no_value`, another kind or a longer text `wrong_kind`.
- **Profiles**: a profile with facts may have no questions (`questions: []`; set `model: none`): a rules-only profile, as a profile with `requires` already could be.
- **Module API**: a fact field may declare `maxLength`; the engine's result check and the test-case runner enforce it.
- **Test cases**: a fact value that is a number must be finite.
- **FIWARE bridge docs**: the Decision entity gets the facts of every profile with facts, not only spatial ones (this was already so in the code).
- **Threat model**: amended for value facts (#287), with one question answered on 2026-11-07. It is still bound to `v0.18.0`; it is not yet bound to 0.19.0 or 0.20.0 and does not cover `@pointsman/facts-jshis`.

Correction to 0.19.0: the change for `inside` happens wherever both `@pointsman/facts-gsi` and `@pointsman/facts-jshis` are chosen, not only in deployments without `modules`. A layer that no chosen module names is then `unavailable`. The 0.19.0 entry below says "In a deployment without `modules`"; the release text on GitHub was corrected on 2026-11-07.

## 0.19.0 (2026-11-07)

A new fact module for earthquake hazard in Japan (#284), the GitHub connector bound to the base branch (#280), a demos page on the site (#282), and docs and site in the Japanese terms (#269, #278, #279, #283).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.19.0`, and change modules pinned with a version in `modules` to `@0.19.0` (for example `@pointsman/github@0.18.0` → `@pointsman/github@0.19.0`); an old pin stops validation and the build. No migration, no new secrets, no new GitHub App permission or event.
- New module `@pointsman/facts-jshis`: add it to `modules.facts` to use it (a deployment without `modules` has it already). It answers `inside` for four J-SHIS layers and reads `FACTS_MODE` like `@pointsman/facts-gsi` (`gsi` for real data).
- `inside` can now be answered by two modules. In a deployment without `modules` in `engine.json` (every module chosen), a layer that no module names is no longer sent to `@pointsman/facts-gsi`: it is `unavailable`, also with `FACTS_MODE: mock`. Named layers are not affected.
- GitHub connector: deploy it together with the engine, as before. Approvals and open answers given before this release carry no base branch and keep today's behaviour.

What changed:

- **`@pointsman/facts-jshis`** (new): earthquake facts from the J-SHIS Web API of NIED, per 250 m mesh, as `inside` layers: `jshis-shaking-6lower-30y` and `jshis-shaking-6upper-30y` (chance of strong shaking within 30 years, in the classes of the national seismic hazard map), `jshis-ground-amplification` (surface amplification, in bands for rules) and `jshis-landform` (landform name, Point only). The exact value, the mesh code and the credit J-SHIS asks for are in `source`. Answers are cached per mesh for a day; after a 403 (J-SHIS's request limit) the module waits two minutes; a line may span at most 8 meshes.
- **GitHub connector**: "the same pull request" now means the same head commit and the same base branch. A base change makes the connector decide anew, like a push. GitHub facts are `stale` when the base changed; an answer to a question asked on another base is refused; an approval given on another base is dismissed, and one given while the head or base moved is dismissed at once.
- **Site**: a demos page at `pointsman.net/demos/` (EN, JA), linked from the landing page; the link check also covers the site pages.
- **Docs**: guides and reference pages use the Japanese term list and match the code; the roads demo's links point to `geolonia/pointsman-demo-roads` and `roads.demo.pointsman.net`.
- **Threat model**: bound to `v0.18.0` (#238) and amended for the connector's base binding (#280). It is not yet bound to 0.19.0 and does not cover `@pointsman/facts-jshis`.

## 0.18.0 (2026-10-26)

Hardening of the Actions, the decide request, profile validation, MCP logins, the GitHub connector, the FIWARE bridge, and the GitHub and CodeRabbit facts (#235, #236).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.18.0`. No migration, no new secrets, no new GitHub App permission or event.
- MCP: people are recorded as `github:<account id>` instead of `github:<login>`. Everyone logs in again once (old grants are refused, and refreshing one fails with `invalid_grant`). Decisions recorded as `github:<login>` stay as they are and no longer count as the person's own in chains.
- GitHub connector: the comment command now names the question: `/pointsman <answer> <commit> <question>`, where `<question>` is the first 8 characters of the decision id. The decision comment and the check run show the full command; a command without the question is refused with a note. Buttons are unchanged.
- Decide: a `ref` with control characters, line separators or direction marks is refused with `400 invalid_request`.

What changed:

- **deploy-watch and triage Actions**: an answer for a test token (`test: true`) never counts. deploy-watch does not count its `cancel`; triage adds only the review label, and its `action` output is `test`.
- **Decide request**: `ref` may not contain control characters, line separators or direction marks. `replay-profile.mjs` shows such characters in stored text (refs, answers, actions, rule text) escaped.
- **Repeated decide request (`Idempotency-Key`)**: the answer has the review as it is now: `resolved` with `final_action` and `resolved_at` once a person answered, `superseded` once a newer decision replaced it.
- **Profile validation**: the check for profiles that require each other in a circle visits each profile once (it was exponential with shared `requires`).
- **MCP login**: the OAuth grant keeps the GitHub account id, and the decision owner is `github:<account id>`. The login still names the person in feedback (`by`).
- **GitHub connector**: a comment command must name the question it answers, so it never answers a question that replaced the one the person read. An answer is taken only when the current settings (`answers.profiles`) still offer it. `copilot_review` on a pull request with more than 1,000 reviews is recorded as failed for the commit instead of being checked again every 10 minutes.
- **FIWARE bridge**: a retry after a person resolved the review writes it as resolved with their action (the result, the Decision entity, also one left pending by the first try, and the Task). A retry of a superseded decision writes nothing.
- **`github_release`**: a changed `package.json` is also read at the head, and must differ only in its top-level `"version"`; a dependency named `version` no longer counts.
- **`github_checks`**: two required workflows with the same path from another repository or ref fail the fact (`error`). The same workflow required by more than one ruleset counts once.
- **CodeRabbit `paid_for_head`**: an edited paid-review comment counts from its last edit, and only when its author made that edit.
- **CodeRabbit `rebase_only`**: line numbers are compared too. In a file the base branch changed between the two commits, each approved hunk is followed through the base's own change and must land where the head's hunk is; a hunk on lines the base changed, or a base that is not ahead of the old one, gives no value.

## 0.17.2 (2026-10-26)

FIWARE bridge: a decision a person still checks is always treated as pending (#232).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.17.2`. No migration, no new secrets, no new GitHub App permission or event.
- FIWARE bridge: a route with `task` now also opens a Task for an action whose review is pending even when `task.actions` leaves it out.

What changed:

- **FIWARE bridge**: an answer with `review: {status: pending}` (an action in the profile's `people_check`) counts as checked by a person, whatever the route's `reviewActions` say. The result and the Decision entity get `reviewStatus: pending`, the final action waits for the person, and a route with `task` opens a Task for it. Before, a route whose `reviewActions` left out that action wrote it as final. `reviewActions` now only adds actions to check (for engines or profiles that report no review); any other `review` value falls back to the old rule.
- **FIWARE bridge, work orders**: a result with `reviewStatus: pending` can be resolved by a work order also when its action is not in the route's `reviewActions`.

## 0.17.1 (2026-10-25)

Hardening of facts, connectors and Actions (#229).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.17.1`. No migration, no new secrets, no new GitHub App permission or event.
- FIWARE bridge: a profile with a question named like a field of the result (see below) now gets nothing written; rename the question.

What changed:

- **GSI facts, `gsi-shelters-flood`**: a geometry whose box leaves the tile grid (at or near a pole, or at or across the 180° meridian) is refused: the fact is missing (`error`), and no tile is read.
- **`github_bump`**: a changed lockfile line with a backslash (an escape such as `\u0065` or `\/`, in a `package-lock.json` or a `pnpm-lock.yaml`) gives `registry_changed` true. Peers in a `pnpm-lock.yaml` version are taken off in one pass, also when deeply nested; results for usual lockfiles are the same.
- **CodeRabbit facts**: the editors are read with each comment's and review's text; when that text differs from the copy read before (an edit between the two reads), the fact is missing, as for a comment someone else edited.
- **GitHub connector**: a recorded approval that is not in the review list (which reads up to 1,000 reviews) is read by its id and dismissed if it still stands; when that read fails, the record stays and the next run tries again.
- **FIWARE bridge**: after a `409` on resolving a review, the final action is written and the Task completed only when Pointsman has the review resolved with the same action; a review still pending is tried again (not when its profile version is gone), and one closed as superseded is reported.
- **FIWARE bridge**: an answer whose name, or `<name>Probability`, is a field of the result (`value`, `inputHash`, `decision`, `reviewStatus` and the others, or an NGSI-LD one such as `observedAt`) is refused: nothing is written for that decision, the error says which question to rename, and there is no retry. A profile with a question named like this needs it renamed; the entity's next change is then decided again (#228).
- **deploy-watch and triage Actions**: an answer a person still checks (`review: {status: pending}`, from `people_check`) does not count: deploy-watch does not count such a `cancel`, and triage adds only the review label.

## 0.17.0 (2026-10-25)

The GitHub connector can ask Copilot for a review (#220). Nothing changes until a deployment maps a decision action to the new action.

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.17.0`. No migration, no new secrets, no new GitHub App permission or event.
- To use it: map a decision action to `{ "do": "copilot_review" }` in `GITHUB_CONNECTOR` `actions`, only where your organization allows Copilot code review for every repository in `repos`. Limit how many commits get a review with `skip_drafts` and a rule on `github_copilot` (for example its `reviews` count), and keep a Copilot budget in the organization. Not yet tried with a GitHub App (only with `github-actions[bot]`): check the first request when you switch it on.

What changed:

- **GitHub connector, `copilot_review`** (#225): requests a review from Copilot with one fixed reviewer and no settings. At most one Copilot review per head commit, whoever asked (another profile or a person; Copilot known by its account id). Done only when GitHub's answer lists Copilot, otherwise shown on the check run as failed and not tried again for that commit. The pull request is read again right before, and nothing is asked if its head moved. Never for a fork's or a closed pull request. When the connector cannot tell whether Copilot was already asked, it asks nothing and looks again 10 minutes later.
- **Not built** from #220: CodeRabbit commands and paid reviews, because CodeRabbit ignores commands from a GitHub App. A person or an agent still posts them.
- **Threat model**: amended for `copilot_review` (Q44 to Q47); re-bound to this release in a separate pull request.

## 0.16.0 (2026-10-25)

Asking a person inside the pull request (#147): the engine can close a waiting review, the GitHub connector keeps one question per head commit and acts on the person's answer, and, where a deployment switches it on, a person with write access answers from the pull request itself. Nothing changes until a deployment switches answers on.

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.16.0`. No migration, no new secrets. The engine is deployed before the connector, as the config template's deploy workflow does: the connector calls the engine's new `get`, `close` and (for answers) `resolve`, as the `INTERNAL_CLIENT` client over the internal call, so `INTERNAL_CLIENT` must list the connector's profiles (as before). With an older engine, over the internal call a run is tried again until the engine is updated; over HTTPS a missing route means the question is decided again.
- Without `answers` in `GITHUB_CONNECTOR`, the GitHub App needs no new permission and no new event. A profile that asks a person (`people_check`) now keeps one question per head instead of opening a new review on every run, and the connector acts on the answer.
- To switch answers on: add `answers` to `GITHUB_CONNECTOR`; give the connector's GitHub App **Contents: Read** (for the last pusher) and subscribe it to **Check run**; for the `/pointsman` command also **Issues: Read** and **Issue comment**; list `people_answers` in the profiles answered this way; keep the ruleset's "dismiss stale approvals" and "approval of the most recent push"; switch it on only where everyone with write access may approve. Not yet tried against GitHub itself: whether updating a check run with no actions removes its buttons, and whether `requested_action` events need the Check run subscription; check both when first switching it on.

What changed:

- **Engine** (#221): `POST /v1/reviews/{id}/close` closes a pending review as `superseded`. Only the client that made the decision may do it: no callback, a later resolve gets 409, and the review leaves the queue. `InternalEngine` gains `get`, `resolve` and `close`, running the same code as the HTTPS routes after the token check.
- **GitHub connector, a question per head** (#221): a decision that waits for a person is kept, per head commit and profile, and read back instead of decided again. The person's answer (`final_action`) is acted on with the same guards: an approval only on the unchanged head, once per head. The question is closed and asked anew when what it rests on changes: a push, the title or description, the base, the draft state, the run settings, the mapped actions, or what a required decision says. Closing a question never holds up a run: a failed close is tried again at most once every 5 minutes, up to 10 times within 24 hours.
- **GitHub connector, answers in the pull request** (#222), off by default:
  - buttons on the check run, and a `/pointsman <answer> <12 characters of the head>` command (only with `"command": true`);
  - each answer is checked: by a person with write access, not the author, not the last pusher, on the unchanged head, while the question is still open;
  - caps per pull request and clock hour;
  - the answerer is recorded as `github:<login> (<id>)` and shown as "answered by <login>", without a mention;
  - a command whose 12 characters start more than one commit of the pull request is refused.
- **Threat model**: amended for #221 and #222 (`P-CONNECTOR-ANSWER-AUTHORIZED`, `P-CONNECTOR-ANSWER-BOUND`, `P-CONNECTOR-COMMAND-EXACT`, the Answerer, `R-CONNECTOR-ANSWERS`), accepted; it is re-bound to this release in a follow-up, which also covers 0.15.0.
- **Repository**: CodeRabbit reviews only when asked (#219).

Known limits: an answer is picked up on the pull request's next run; a new profile version on the same head does not re-ask an open question; an answer given after the title or description was edited, before the next run, is resolved in Pointsman but not acted on (fails safe); if a run stops between a decision and saving its question, that earlier review is never closed; a closed review and one replaced by a chained decision both read `superseded`, and the time of a close is not stored; about 10 accounts can use up the hour's answer reads on one pull request; pull requests from forks cannot be answered in the pull request.

## 0.15.0 (2026-10-24)

Fixes in the GitHub connector and the CodeRabbit facts, found with the threat model's amendment for `v0.14.2` (#211). A minor release because a connector setting that loaded until now can be refused.

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.15.0`. No migration, no new secrets, no new permissions.
- Check `GITHUB_CONNECTOR` first: a profile with `runs.<profile>.once_per_head` and an action mapped to `approve` or `keep_approval` is now a config error (the connector answers 500 and logs the setting). Remove `once_per_head` from that profile, or the approving action. The docs already said not to combine them.

What changed:

- **GitHub connector, `once_per_head` with an approval** (#212, #216): refused. A kept decision is not asked again on the same commit, so it never withdrew its approval after a failed check or a change request.
- **GitHub connector, its own reviews** (#213, #216): a review event about one of its own approvals, or their dismissal, sent by its own bot, no longer starts a run (each one asked every profile again). The connector remembers the ids of the reviews it gave (the newest 50 per pull request). A person's dismissal of its approval, another app's review or dismissal, and an event that comes before the approval's id is recorded still start a run. The run that approves or dismisses reads the reviews again and draws the decision comment.
- **CodeRabbit facts, `ignored`** (#215, #217): CodeRabbit's summary is left out of the description only as a whole block, from its start to its end marker, as the connector already does. A lone start marker no longer hides the text after it.
- **Docs:** `docs/modules.md` says how the CodeRabbit facts find earlier decisions (#214, #217); the deploy guide covers migrations on updates and connecting the GitHub connector, and the PR-review guide a Dependabot group (#210); Japanese versions of the four English-only pages (#208); the site's layout (#205, #206, #207, #209).
- **Threat model:** bound to `v0.14.2`, covering what shipped since `v0.12.0` (#211).

Known limit: the decision comment now relies on the approving run's own re-read of the reviews. If GitHub's review decision lagged behind the approval at that moment, the comment's station stays behind until the next event.

## 0.14.2 (2026-10-24)

A fix for the token script (#202), and the documentation site at https://pointsman.net (#168, #169, #203).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.14.2`. No migration, no new secrets, no new permissions. No change in behaviour in the engine or the connectors (the MCP tool definitions moved to `src/mcp-tools.ts`, so the site can list them).

What changed:

- **`tokens.mjs rotate --keep-old`** printed a revoke command without `--config` and with `scripts/tokens.mjs` as the path. Run as printed in a config repository, it used the default configuration (and could revoke in another KV namespace, so the old token stayed valid) and a path that does not exist there. It now prints the path it was started with, `--local` or `--remote`, and `--config` as given, quoted for the shell.
- **Documentation site:** https://pointsman.net, with the docs under `/docs/` in English and Japanese (Starlight), a reference generated from the code (the engine version is added when the site is built, so a release changes no committed page), an AI and agents page with `llms.txt` and `llms-full.txt`, and an "About this site" page. Several pages are still short planned pages. The old address `geolonia.github.io/pointsman/` redirects there, keeping the path.
- **Repository:** `pnpm docs:check` and `pnpm site:build`, a required CI job "Build the docs", the site as a workspace package (`docs-site/`), and the GitHub Pages workflow now only runs by hand to publish the redirect.

## 0.14.1 (2026-10-23)

The decision comment's train shows where the pull request really is (#200).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.14.1`. No migration, no new secrets, no new permissions.
- **For every deployment with the connector:** each run on an open, non-draft pull request now makes one GraphQL read (the review decision and the last 100 reviews), with or without the comment, because check runs draw the line too. A second one only in runs that approve or dismiss.

What changed:

- **Approved** comes from GitHub's own review decision (`reviewDecision`, what the merge box shows under the repository's rules): the train is at "approved" only when it is `APPROVED`, so an approval counts exactly where the ruleset counts it (also an AI review service's), and a drive-by approval never does. `CHANGES_REQUESTED`, `REVIEW_REQUIRED` and no review rule at all never show it. The caption says "approved by Pointsman on this commit" when the app's own latest review approves the head, "approved on this commit" when someone's does, else "approved".
- **Reviewed:** any review of the current head by someone other than the author (dismissed and pending ones don't count).
- **Merged and closed:** on `closed`, the comment gets one last update, without asking Pointsman: the train at "merged", or "closed without merging". A reopen runs as usual. The connector accepts `closed` events only when the comment is on.
- **Filled stations:** the train's station and every station before it are filled.
- **No names or review text** in the comment.
- **Fail safe:** if the reviews can't be read (an error, a rate limit, a push in between), the run goes on and the train stays where the last read put it on this head, else at "ready". After the app dismissed its own approval, a failed read never shows "approved".

## 0.14.0 (2026-10-23)

The GitHub connector can show its decisions inside the pull request: one comment, railway style (#195, #196).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.14.0`. No migration, no new secrets.
- The decision comment is off unless `GITHUB_CONNECTOR` sets `"comment": { "profiles": [...] }` (1 to 10 profiles, all from `profiles`). Keys of `"signals"` must be profiles in `profiles`; the config check refuses anything else. It needs the connector app's **Pull requests: Read and write**; the tokens ask for it only when the comment or an action is on.
- **For every deployment:** check-run titles now start with the signal, for example `🟢 approve` or `🔴 review (shadow)`. The action word, `(shadow)` and `external_id` stay, and the details now show the line and the switch.

What changed:

- **The decision comment:** one comment per pull request, updated in place, never a new one per decision. A table with each chosen profile's signal (always with a word), decision and rule; a track with stations (draft, ready, reviewed, approved, merged) and `▲` under the station where the pull request is (draft, ready, or approved while the app's own approval of the commit stands); and per profile a set of points: the facts read or missing, the AI answers, the track taken (`action ← rule N`, or the default) and the one not taken. It is found again only by its marker together with the app's own bot login; a person's or another app's comment with the marker is never touched. At most one write per run, only when the text changed. When nothing is left to show, an existing comment changes to a short neutral text.
- **Signals:** `GITHUB_CONNECTOR` → `"signals"` maps a profile's actions to red, yellow or green, optionally with a word (1 to 40 letters, digits, spaces and `, . ' ( ) -`). Defaults: `review` and `ask-person` red; `wait`, `in-progress`, `queue` and `retry` yellow; `approve`, `pass` and `done` green; any other action yellow "decided: <action>"; a decision a person still checks red.
- **Text art:** every rail starts at column 0 and is only box characters up to where its text starts (names, rules and reasons come after the rails), no emoji inside the art, at most 60 columns. In a font that draws box characters two columns wide the rails stay consistent; labels indented with spaces may drift.
- **No pull-request text** in the comment: profile and action names are checked names, fact reasons are reduced to plain characters, everything sits in code blocks. Test decisions and invalid answers never put anything in it (an approval they withdraw removes its row).
- Failures never stop the run or the actions: a refused write (for example no permission) is noted on the check runs and not tried again until the text changes; a busy or rate-limited GitHub (5xx, 429, a rate-limit 403) is tried again on the next run.
- The check-run summary now cleans the engine's fact reasons the same way, and fact names of 65 to 100 characters are counted (cut) instead of left out.

## 0.13.1 (2026-10-23)

The GitHub connector checks the engine's answer before it acts, and never acts on a test decision (#193).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.13.1`. No migration, no new secrets, no new permissions.

What changed:

- **The engine's answer is checked** once, for both the HTTP adapter and the service binding: `decision_id` (a UUID), `action` (an action name), `profile` and `ref` (the ones asked for), `profile_version`, `rule`, and `facts`, `review` and `test` when present must have the right shape. A decision kept for `once_per_head` is checked again before it is reused. An answer that does not fit is an invalid answer.
- **Test decisions are never acted on:** a decision with `test: true` (made with a test token) does nothing.
- **For an invalid answer or a test decision** the connector does nothing (no approve, `keep_approval`, comment, label or reviewer request), keeps nothing, sends nothing on through `requires` and schedules no recheck. In a profile that maps `approve`, an approval of the head commit is withdrawn, as for any decision that does not keep it. For a test decision the check run also says to use a token made without `--test`. The check run is neutral and says `invalid answer: nothing done` or `test decision: nothing done`; the log names the field, never its value. It is not retried; the next event asks again.
- A 2xx body that is not JSON (HTTP) or not an object (binding) used to be retried; it is now an invalid answer.

## 0.13.0 (2026-10-23)

The GitHub connector can keep its approval when a later decision says so, and a fact tells a profile whether the app already approved the head (#191).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.13.0`. No migration, no new secrets, no new permissions.
- The fact and `keep_approval` are opt-in. The last two changes below apply to every connector that maps `approve`: its own approvals are matched by the app's bot login (taken from the installation answer's `app_slug`), and a withdraw that fails now holds back that run's action.

What changed:

- **`github_app_approval`** (module `@pointsman/github`): `approved_head` (the app's latest deciding review is an approval of the current head; a dismissed one never counts), `approved_any`, `reviews`. Settings: `app` (the app's slug, required) and `bot_id` (its bot account id, recommended: without it, an app that later takes a deleted app's slug would match). Another bot, a person or a pending review never counts; unreadable reviews make the fact missing, and a push while they are read makes it `stale`. `approved_any`: the app's latest deciding review is an approval, on any commit.
- **`keep_approval`** (connector action kind): a later decision on the same head mapped to it keeps the app's approval and approves nothing. It is allowed only in a profile that also maps `approve`. Any other later action withdraws the approval, and so does a decision a person still checks. Give the keep rule the approve rule's other conditions (CI and so on). See *When the approval stays* in `docs/github-connector.md`.
- **The connector's own approvals** now count only reviews by the app's own bot (`<slug>[bot]`, the slug from the installation), not any bot's review with the marker.
- **Withdrawing is more careful:** a run that stopped after approving is matched to its review on GitHub before withdrawing, so the approval is dismissed rather than forgotten. A withdraw that fails, or whose lookup fails, is shown on the check run, the decision's own action waits (`skipped`), and the record stays open so the next run tries again.

## 0.12.0 (2026-10-23)

An internal call between the GitHub connector and the engine (#188): where both run in the same deployment, the connector no longer needs a token.

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.12.0`. No migration. Nothing changes unless you opt in.
- **To use the internal call on Cloudflare:** set `INTERNAL_CLIENT` on the engine (the client name and its profiles, for example `{"client":"github-connector","profiles":["pr-docs-check","workflow-check"]}`; use the name of the connector's current token so its decision history carries on), deploy the engine, then give the connector a service binding `POINTSMAN` to the engine Worker with `entrypoint: "InternalEngine"`, remove `POINTSMAN_URL` and deploy the connector. Once decisions arrive, revoke the connector's token (`tokens.mjs revoke --hash <hash>`) and delete its secret (`wrangler secret delete POINTSMAN_TOKEN`). See *Internal call* in `docs/github-connector.md`.

What changed:

- **Engine client port:** the connector reaches the engine through one interface (`decide`), with two adapters: HTTP with a token (the default, any runtime) and a Cloudflare service binding. An in-process adapter (connector and engine in one process) fits the same interface and is planned.
- **`InternalEngine`** (the engine Worker's RPC entrypoint): no URL, so only Workers in the same account with a binding can call it. Every internal call runs as `INTERNAL_CLIENT`, never as a test token, and goes through the same checks as the HTTP route after the token: profile scope (a profile outside it is refused the same way), idempotency per client, the decision log under that client, decision-log facts limited to its own decisions. Trust is account-wide: anyone who can deploy Workers in the account can decide as that client. See *Internal calls* in `docs/adapters.md`.
- **Fail loud:** the connector answers 500 when neither the binding nor URL and token are set, or when the binding and `POINTSMAN_URL` are both set; the engine refuses internal calls (`not_configured`) without `INTERNAL_CLIENT`. A `POINTSMAN_TOKEN` left next to the binding logs a warning until it is deleted.
- A 2xx answer from the engine whose body is not JSON is now retried instead of only logged.

## 0.11.0 (2026-10-23)

`github_bump` checks the lockfile's own version steps and every workspace (#186). The fields stay the same; the fact now passes less often.

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.11.0`. No migration, no new secrets, no new permissions.
- A bump pull request may now take up to 51 more GitHub requests (the head tree and each `package.json` the pull request does not change), only when everything else already says dev only. They share the existing 5-second limit for GitHub reads; in a repository with close to 50 `package.json` files they may not fit, and the fact is then missing.

What changed:

- **`semver`** is the largest step over every version a lockfile changes too, transitive ones included: each removed version is paired with the added version of the same package at the same place. A package added or removed without a counterpart, more than one version of a package on one side, a downgrade or pre-release, a change of `lockfileVersion`, `overrides`, `settings` or another unknown section, or a version line the patch does not place gives `none`. npm v1 and v2 lockfiles give `none`.
- **`dev_only`** reads every `package.json` at the head commit: false when any of them has a bumped package, or a package the lockfile changes, in `dependencies`, `optionalDependencies` or `peerDependencies`, or bundles it. Where the lockfile marks dev packages (`package-lock.json`, pnpm v6), every changed package must carry the mark. pnpm v9 has no marks, so only the changed package and the one above it are checked. The fact is missing when the tree is truncated, has more than 50 `package.json` files, or one is over 512 KB.

## 0.10.0 (2026-10-23)

A new fact type for dependency bumps (#180), and CodeRabbit skips release PRs (#181).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.10.0`. No migration, no new secrets, no new permissions.
- The engine now also reads `https://registry.npmjs.org/` (publish times, without the GitHub token) when a profile uses `github_bump`.

What changed:

- **`github_bump`** (module `@pointsman/github`): whether a pull request only bumps npm dependency versions, as a Dependabot pull request does, in `package.json`, `pnpm-lock.yaml` or `package-lock.json` (a changed `.npmrc` counts as a registry change). Fields: `applies`, `only_manifests`, `version_only`, `semver` (`major`, `minor`, `patch` or `none`; 0.x versions shifted one place, as npm's caret does), `dev_only`, `registry_changed`, `manifest_lines` and `release_age_days` (the youngest new release, transitive ones included). Anything it cannot read makes the fact missing; anything it does not understand gives the stricter value. See *Fact types* in `docs/profile-format.md`.
- **`github_pr.all_commits_verified`** on a Dependabot pull request now also requires every commit to be authored by `dependabot[bot]` and signed by GitHub, so a person's commit on a Dependabot branch fails it.
- **CodeRabbit** skips pull requests whose title contains `Release 0.` (this repository's `.coderabbit.yaml`), so a profile can approve release PRs on facts alone.

## 0.9.2 (2026-10-23)

A fix for the connector's `once_per_head` (#178).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.9.2`. No migration, no new secrets, no new permissions.

What changed:

- CodeRabbit writes its summary into the pull request's description. The connector now leaves that block out of the description it sends. So CodeRabbit's edit no longer asks a `once_per_head` profile again on the same commit (one model call less), and CodeRabbit's text no longer reaches the model.
- Only whole blocks are left out. Without a block, the description is sent exactly as the author wrote it.

## 0.9.1 (2026-10-23)

A fix for the connector's `diff` on private repositories (#175).

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.9.1`. No migration, no new secrets.
- If a profile uses `diff` on a private repository, give the connector app **Contents: Read-only**. Without it, the profile is asked without the diff.

What changed:

- GitHub gives a private repository's diff only to a token that may read its contents. With a profile that uses `diff`, the connector's token now also asks for `contents: read` (never more than the app has).
- A diff GitHub refuses (403, 404) no longer ends the run: the profile gets an empty diff with `diff_truncated: true`, the later profiles are still asked, and a `once_per_head` decision made so is not kept. A 403 for a rate limit is tried again later. The head is read again after the diff either way.

## 0.9.0 (2026-10-23)

Chains of profiles in the GitHub connector, and a fact for release pull
requests (#171, for #149): the connector can run a profile that builds on
another (for example a risk class with AI questions, then a next step with
rules only), and `github_release` says whether a pull request only moves a
version.

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.9.0` as usual. A module pinned with a version (`…@0.8.0`) must be pinned to `0.9.0`, or the build stops.
- No database migration and no new secrets. Without `runs` in `GITHUB_CONNECTOR`, the connector works as before.

What changed:

- GitHub connector: optional `runs` in `GITHUB_CONNECTOR`, by profile ([docs/github-connector.md](docs/github-connector.md#chains)):
  - `requires` sends the decision of an earlier profile of the same run as `decisions`.
  - `skip_drafts`: the profile is not asked for drafts.
  - `once_per_head` reuses a decision until the commit, title, description or settings change. `rerun` lists actions after which it is asked again. A decision is kept only after its action and check run are done.
  - `diff` adds the pull request's diff to the state, cut to a limit (`diff_truncated`).
  - `recheck` asks again after some minutes while the decision waits, at most `max` times per commit. With `once_per_head`, the waiting actions must also be in `rerun`.
- `github_release` in `@pointsman/github` ([docs/profile-format.md](docs/profile-format.md#github-pull-requests)): whether a pull request only moves a version, with `version_only`, `from`, `to` and `level`.
  - Changed files may only be the changelog (lines added), lines in `version_files` that set the version (in a `package.json` only its `"version"` line), and lines in `version_text_files` that name it. The same version pair everywhere, going up.
  - `version_files` is required. The fact says nothing about who made the change: use it with `github_pr`.

## 0.8.0 (2026-10-23)

Facts for AI review services and from the decision log (#148, from #165,
#166 and #167): Copilot's and CodeRabbit's state on a pull request, the
pull request author's CodeRabbit budget, the author's waiting pull requests,
and the spend on paid reviews. Facts can now read the engine's own decision
log, read only and limited to the asking client.

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.8.0` as usual. A module pinned with a version (`…@0.7.0`) must be pinned to `0.8.0`, or the build stops.
- Apply the database migration `0008_log_facts.sql` (an index for facts that read the log).
- To use the CodeRabbit facts: add `@pointsman/coderabbit` to `modules.facts` and set `FACTS_CODERABBIT: on`. It reads GitHub with the GitHub module's settings (`FACTS_GITHUB` `token` or `app`), so no new secrets. The GitHub permissions are the same as before.
- A fact module that gives `null` in a field its type does not allow now makes that fact missing (`error`). The modules in this repository did not.

What changed:

- `github_copilot` (#165): `requested`, `reviewed_head`, `approved_head`, `reviews`, from Copilot's own bot account only. The GitHub snapshot also reads reviews, conversation comments, the head's status history, and review requests and threads (one GraphQL query, read only); other modules can share it.
- `@pointsman/coderabbit` (#166), type `coderabbit`: whether CodeRabbit runs, reviewed or approved the head, `rebase_only`, open threads, findings outside the diff, billable files. Only CodeRabbit's own account counts; text someone else edited makes the fact missing ([docs/profile-format.md](docs/profile-format.md#coderabbit-reviews)).
- Facts from the decision log (#167): a lookup gets the decision's context with a read-only view of the client's own decisions of profiles its token may use (none for a test token, [docs/modules.md](docs/modules.md#facts-from-the-decision-log)). New types `coderabbit_budget` (counted by the pull request's author, never by whoever posts a command), `coderabbit_queue` and `coderabbit_spend` (pay decisions count as reservations).
- The engine refuses `null` in a fact field unless the type's case rules allow it, so a blocking rule never silently fails to match.

## 0.7.0 (2026-10-22)

The GitHub connector can act on decisions (#147, from #162): a comment,
labels, a review request or an approval, each only where a deployment maps a
profile's decision action to it. Without that mapping the connector stays in
shadow mode and writes only its neutral check runs.

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.7.0` as usual. A module pinned with a version (`…@0.6.0`) must be pinned to `0.7.0`, or the build stops.
- The connector now asks Pointsman anew on every run, also when a run is tried again after an error (before, a retry got the decision already logged). In shadow mode too: a few more decisions in the log when GitHub or Pointsman was busy.
- Nothing else is required. To switch actions on: an `"actions"` map in `GITHUB_CONNECTOR`, the connector app's permission Pull requests: Read and write, and for `approve` a ruleset that dismisses stale approvals ([docs/github-connector.md](docs/github-connector.md#actions)).
- No database migration.

What changed (#162, [docs/github-connector.md](docs/github-connector.md#actions)):

- `GITHUB_CONNECTOR` takes an optional `"actions"` map: per profile, a decision action to one of `comment`, `label`, `request_reviewer`, `approve`. Without it nothing changes (shadow mode).
- Each action at most once per head commit, with a record written before it and a trace check after a stop; nothing while a person checks the decision; refused actions are shown on the check run and not repeated for that commit.
- `approve` only on the decided commit (read again right before), never for drafts or forks; the connector dismisses its own approvals of older commits after a push, and withdraws one when a later decision on the same commit no longer approves. The ruleset must dismiss stale approvals.
- With actions on, the connector's token asks for pull requests: write (the app must have it).

## 0.6.0 (2026-10-22)

Connectors as modules (#149): the FIWARE bridge and a new GitHub connector
are modules, like the fact modules. A connector runs inside the Pointsman
Worker or in its own Worker, and reaches the engine only through its public
API with its own token. The GitHub connector shows decisions about pull
requests as check runs (shadow mode). From #159 and #160.

For deployments:

- Move `ref` in `engine.json` to the commit of `v0.6.0` as usual. A module pinned with a version (`…@0.5.0`) must be pinned to `0.6.0`, or the build stops.
- `@pointsman/facts-github` is now `@pointsman/github`; the old name still works in `engine.json`. New decisions record the new name in `versions.modules`, older ones keep the old name.
- With `FACTS_GITHUB: app`, the facts ask GitHub for a read-only token with only the permissions they use (of those the app has). Nothing to change; a facts app with write permissions now gets a read-only token anyway.
- To run the FIWARE bridge inside the Pointsman Worker: `"connectors": ["@pointsman/fiware"]` in `engine.json` and its settings on the Pointsman Worker ([bridge/README.md](bridge/README.md#run-it)).
- To run the GitHub connector: a second Worker from [connectors/github/wrangler.jsonc](connectors/github/wrangler.jsonc), and two GitHub Apps ([docs/github-connector.md](docs/github-connector.md#setting-it-up)).
- No database migration.

Connectors as modules (#149, #118):

- A module can have the role "connector" besides "facts" ([docs/connectors.md](docs/connectors.md)). A connector brings cases in and carries results out, only through the public API with its own token, and lists the actions it can carry out. The interface is in `@pointsman/module-api` (`connector.ts`).
- The FIWARE bridge is the module `@pointsman/fiware` (`packages/fiware`). It runs inside the Pointsman Worker (`/connectors/fiware/notify` and `/reviews`, when listed in `engine.json` `"modules": { "connectors": [...] }`) or in its own Worker (`bridge/`, as before). Behaviour and settings are unchanged; inside the Pointsman Worker it needs no `POINTSMAN_URL`. `bridge/src/bridge.ts` still exports the bridge for Workers that build it from that path.
- The bridge compares its secret without `crypto.subtle.timingSafeEqual` (Cloudflare only); still in constant time.
- `engine.json` with `"modules"` but without `"connectors"` chooses no connector; config repositories need no change.

GitHub connector (#147), in shadow mode ([docs/github-connector.md](docs/github-connector.md)):

- The module `@pointsman/facts-github` is now `@pointsman/github`, with two roles: facts, and a connector. `engine.json` still accepts the old name. Decisions record the module under its new name in `versions`.
- The connector runs in its own Worker ([connectors/github](connectors/github)) with a GitHub App that can write check runs. It takes pull-request webhooks (signature checked, replays dropped), runs one pull request at a time (a Durable Object per pull request), asks Pointsman with the configured profiles and shows each decision as a `neutral` check run, created once per profile and head commit with a record written first. It does nothing else on GitHub yet.
- GitHub facts with an app (`FACTS_GITHUB: app`) now ask for a down-scoped token: only the permissions the facts use, as read only. Use a separate read-only app for the facts; an app can read checks on private repositories, a fine-grained token cannot.

## 0.5.0 (2026-10-22)

Fact modules (#145) and a core without Cloudflare (#153): the engine no
longer has its fact providers built in. GSI, Valhalla and GitHub are
modules (packages in this repository), and each deployment chooses the
modules it uses. Profiles, fact names and settings stay the same;
decisions gain a `versions` field.

### Added

- Fact modules (#154, #155): see [docs/modules.md](docs/modules.md). The
  packages `@pointsman/module-api` (the interface and the capabilities
  `inside`, `nearest`, `detour`), `@pointsman/facts-gsi`,
  `@pointsman/facts-valhalla` and `@pointsman/facts-github`.
- `engine.json` `"modules": { "facts": [...] }` chooses the modules, with
  an optional `@version` that must match. The build bundles only those;
  the profile validator, test cases and explanations use the same list.
  Without `modules`, every module is chosen (as before).
- Each decision records `versions`: the engine version and the modules
  that answer its facts (migration `0007_versions.sql`, `Versions` in
  `openapi.yaml`). Decisions made before have none.
- A fact field can be declared a probability (0 to 1); the engine refuses
  values outside.
- `pnpm check:core` (part of `pnpm typecheck`): the core compiles without
  Cloudflare's types (#153). The adapter boundaries and what each adapter
  must guarantee: [docs/adapters.md](docs/adapters.md).

### Changed

- The fact part of `schema/profile-v1.schema.json` is generated from the
  modules. A setting of another fact type now says so (`"layer" is not a
  setting of this fact type`) instead of `must NOT be valid`.
- A `FACTS_*` setting that no chosen module reads is a config error. Each
  module sees only its own settings.
- A profile version whose facts no chosen module answers fails before the
  model is asked (a config error), instead of after it.
- Detours are answered by `@pointsman/facts-valhalla`; the GSI provider no
  longer forwards them. With `FACTS_MODE: gsi` and no
  `FACTS_ROUTING_URL`, detours are unavailable, as before.
- The decision logic moved from `src/app.ts` to `src/decide.ts`, and the
  Cloudflare stores to their own files (`log-d1.ts`, `auth-kv.ts`,
  `profiles/store-kv.ts`) (#153).

### For deployments

- Move `ref` in `engine.json` to the commit of `v0.5.0` as usual. Without
  `"modules"`, nothing else changes.
- Optional: add `"modules"` to `engine.json` to bundle only what your
  profiles need. Then also remove the `FACTS_*` settings and secrets of the
  modules you leave out, or the engine refuses every request (a config
  error). The scripts read `engine.json` from the config repository's
  root, so the workflows need no change. The config repository template
  lists all three modules.
- The deploy applies migration `0007_versions.sql` as usual.

## 0.4.0 (2026-10-22)

Facts from GitHub (#135, #141): Pointsman reads a pull request itself, so
rules can use its state (draft, changed files, required checks, signed
commits, who pushed, code owners, repository properties, changed GitHub
Actions files). The client names only the pull request, `{ repo, number,
head }`; it cannot claim "docs only" or "the checks passed". Off unless a
deployment turns it on.

### Added

- GitHub fact types `github_pr`, `github_paths`, `github_checks` and
  `github_property` (#135): see
  [GitHub pull requests](docs/profile-format.md#github-pull-requests). All
  facts of a decision come from one read of the pull request; when its head
  commit is not the `head` the client sent, every GitHub fact is missing.
- `github_pr` fields `pushed_by_author` (who pushed the commits, from the
  repository's activity list, up to 500 entries, #142) and
  `author_sole_code_owner` (by the base branch's `CODEOWNERS`, with bounded
  work, #143).
- GitHub fact type `github_workflows` (#141): reads and parses the GitHub
  Actions files a pull request changes and counts known unsafe patterns
  (pwn requests, untrusted input in scripts, write permissions, unpinned
  actions, persisted credentials and more): see
  [GitHub workflows](docs/profile-format.md#github-workflows).
- Settings `FACTS_GITHUB` (`off`, `mock`, `token`, `app`),
  `FACTS_GITHUB_TOKEN`, `FACTS_GITHUB_APP_ID`,
  `FACTS_GITHUB_APP_PRIVATE_KEY` and `FACTS_GITHUB_IGNORE_CHECK`. Read
  permissions only; the token and the key are never logged.
- Example profiles `pr-docs-check` (is a light review enough?, #135, #140)
  and `workflow-check` (are the workflow changes safe?, #141), with test
  cases.
- Explanations (`explain_profile`) and test cases cover GitHub facts.
- Threat model: GitHub as a fact source (#138, #144).

### Changed

- Facts can be missing for two more reasons: `no_pr` (no pull request at
  the fact's path) and `stale` (GitHub has another head commit), also in
  the API (`Fact.reason` in `openapi.yaml`): clients that check the reason
  must accept them. Rules that test `facts.<name>.reason` may want to
  handle them.
- `FACTS_MODE` and `FACTS_GITHUB` are separate: `FACTS_MODE: mock` does
  not answer GitHub facts, and `FACTS_GITHUB: mock` does not answer
  spatial ones.
- Config repository template: AGENTS.md says how to make and revoke a
  short-lived replay token; `actions/setup-node` 7.1.0; Dependabot also
  watches the template's workflows (#136).

### For existing deployments

Move `ref` in `engine.json` to the commit of `v0.4.0` as usual. Nothing
changes until `FACTS_GITHUB` is set. To turn GitHub facts on, set the
secret first, then the setting: with `FACTS_GITHUB: "token"` and no
`FACTS_GITHUB_TOKEN`, the engine refuses every request (a config error).
It also refuses every request when another `FACTS_GITHUB_*` setting does
not fit `FACTS_GITHUB` (for example `FACTS_GITHUB_TOKEN` without
`"token"`), or `FACTS_GITHUB` has another value than `off`, `mock`,
`token` or `app`. See [docs/deployment.md](docs/deployment.md), step 7.

## 0.3.0 (2026-10-21)

Tools for writing and changing profiles, with an AI assistant or by hand
(#128): put a profile into plain sentences, run example cases against it,
and try a changed policy on the decisions already made. The guide
[docs/authoring.md](docs/authoring.md) puts them together.

### Added

- Explain a profile as plain sentences, in English or Japanese, for the
  people who approve it: `GET /v1/profiles/{id}/explain` (JSON, or Markdown
  with `?format=text`), the MCP tool `explain_profile`, and
  `scripts/explain-profile.mjs` for a draft file. The rules are read with the
  engine's own parser (#129).
- Test cases: examples with the action a person expects, in their own
  files (`cases/<id>.yaml`). Cases with answers check the rules without a
  model; cases with a real request are answered by a deployed profile's
  model and facts (`--url`, test token), and the rules of the file are
  applied. `scripts/test-profile.mjs`; the examples have cases in
  `examples/cases/`, run by CI (#131).
- Replay a changed policy on the newest logged decisions of a version:
  how many actions would change, how many decisions would go to a person,
  and how often the new rules give the answer a person gave. No model is
  called; only the policy may change. `POST /v1/profiles/{id}/replay`, the
  MCP tool `replay_profile`, and `scripts/replay-profile.mjs` for a draft
  file (#132).
- Authoring guide [docs/authoring.md](docs/authoring.md), and
  `AGENTS.md` / `CLAUDE.md` in the config repository template, so an AI
  assistant in a config repository follows the same steps (#133).
- Website: a FAQ (#124), and a shorter menu (#127). Examples by use case:
  `examples/README.md` and one README per topic, with a section on the
  website (#126).

### Changed

- Test tokens may also read `GET /v1/profiles/{id}/explain` (it reads no
  decisions). A replay needs a token that is not a test token, and that may
  use the profile and every profile it requires.
- Error codes: `invalid_policy` (400) and `not_policy_only` (409), from
  the replay.
- MCP lists two more tools, `explain_profile` and `replay_profile`.
- `DecisionLog` has a new method, `recent` (only matters for code that
  implements its own decision log).

### For existing deployments

The config repository template has new files. A config repository made from
an older template does not get them by moving `engine.json`; copy them from
`template/config-repo/` when wanted, after `engine.json` points to 0.3.0
(the new workflow step runs a script that 0.2.0 does not have):

- `.github/workflows/validate.yml`: the step that runs `cases/` when the
  folder exists.
- `AGENTS.md` and `CLAUDE.md`: the steps for an AI assistant.

Every token that is not a test token can now replay the profiles in its
scope. A replay lists up to 50 changed decisions of a profile from every
client, with their ids and refs, as the review queue does. A token already
sees the decisions of the profiles in its scope, but check that each token's
scope is what you want.

## 0.2.0 (2026-10-21)

### Added

- API tokens can expire: `scripts/tokens.mjs create|rotate --expires <when>`
  (a duration such as `90d`, or a date). The Worker refuses an expired token
  like an unknown one (401), and KV deletes the key then. `rotate` asks for
  `--expires` or `--no-expiry` when the old token had an expiry; `list`
  shows the expiry. The README has a rotation procedure without downtime
  (#121).
- Detour facts name the date of the routing data in `source`, like the GSI
  facts: `… routed with Valhalla (routing data 2026-10-17 時点)`, from the
  routing server's `GET /status` (`tileset_last_modified`), kept for a day.
  `日付不明` when the server cannot say or answers more than a second after
  the routes; a failed `/status` is asked again after five minutes. It is one
  more call to the routing server (with its API key), about once a day per
  Worker instance (#120).
- Example profile `road-restriction-check` v4 looks up the way around by
  car (`drive`) for a closed section, as context: no rule reads it (#122).

### Changed

- The `source` text of detour facts is longer (the date is added). Code
  that compares it with the old fixed text must match the start instead.
- Dependencies: wrangler 4.149, zod 4.6.6, @cloudflare/vitest-plugin 1.4,
  @cloudflare/workers-oauth-provider 1.2.3; actions/setup-node 7.1.0.

## 0.1.0 (2026-10-21)

The first release: what the proof of concept and the FIWARE demo built.

### Decisions

- `POST /v1/decide/{profile}`: typed questions (yes/no, choice, score)
  answered by a model, with probabilities; a policy of rules turns the
  answers into one action. A small condition language, checked when a
  profile is loaded, never run as code.
- Profiles in YAML with a JSON Schema, validated in CI, published
  write-once per version from a private config repository (template
  included).
- Facts from public data in the rules: river flood zones and the nearest
  evacuation site (GSI), the way around a closed road by car or on foot
  (Valhalla on OpenStreetMap). The model never sees them; each fact names
  its source, and `facts.<fact>.reason` says why one is missing.
- Decision chains: a profile `requires` earlier decisions about the same
  `ref`, read from the decision log by id. A final decision can be rules
  only. A person's answer on an earlier step counts, and a final decision a
  person resolved is never replaced. An optional earlier step that was based
  on an older version of another step in the same request is left out.
- `GET /v1/profiles/{id}/graph`: the chain as JSON, SVG (a left-to-right
  flow) or DMN 1.3 with DMNDI for DMN tools.

### People in the loop

- A review queue for decisions below the thresholds, resolved through the
  API (`POST /v1/reviews/{id}/resolve`) or the FIWARE bridge; the final
  answer is sent, signed, to the request's `callback_url` if it gave one.
- Feedback and corrections next to the answers; accuracy per profile
  version and `GET /v1/stats/{profile}`.

### Access

- Per-client API tokens, limited to profiles; test tokens check profiles
  without logging decisions.
- MCP server: `list_profiles`, `decide` and `get_decision` for API tokens;
  people log in with GitHub and can also correct decisions
  (`submit_feedback`).
- OpenAPI description of the REST API.

### Models

- Cloudflare Workers AI (`clef-flash`, `clef`), optionally through AI
  Gateway, with fallback models; an HTTP adapter for your own model server
  (for example a local Strands Decider); a mock model for development.

### Integrations

- FIWARE bridge (`bridge/`): NGSI-LD notifications in, decisions written
  back to the entity, with `Decision` and `Task` entities (datamodels.jp
  models), reviews resolved in the broker or by work orders from other
  apps, chains of routes, and an optional queue for reliable delivery.
- GitHub Actions: issue triage (`actions/triage`) and a deploy watch that
  stops stuck CloudFormation deploys (`actions/deploy-watch`).

### Security

- Threat model (`threat-model.md`) from the Alpha-Omega pilot, and
  `SECURITY.md` for reporting.
