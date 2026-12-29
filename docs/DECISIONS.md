# Architecture Decision Log

Use one section per decision: `ADR-### — Title`, Status, Context, Decision, Consequences, Alternatives.

## ADR-001 — TypeScript modular monolith
**Status:** Proposed. **Decision:** pnpm monorepo, React/Vite frontend, NestJS API, PostgreSQL/Prisma persistence. **Rationale:** Small-team maintainability, shared types, and future module extraction if needed.

## ADR-002 — Immutable published assessments
**Status:** Proposed. **Decision:** Publishing creates versioned question snapshots; attempts bind to one version. **Rationale:** Prevent history corruption and ensure grading reproducibility.

## ADR-003 — AI is optional
**Status:** Proposed. **Decision:** Deterministic Markdown parsing and manual grading are the MVP baseline; AI behind optional adapters. **Rationale:** Cost, predictability, privacy, and offline operability.

## ADR-008 — Immutable question media URLs

**Status:** Accepted.
**Context:** Published question snapshots can contain image references in Markdown and must survive later edits.
**Decision:** Authenticated uploads create a new UUIDv4 asset. `/api/v1/media/<uuid>` is a public, shareable URL, not an authorization boundary. There are no list, delete, or overwrite routes. PostgreSQL retains ownership and metadata; a pluggable storage adapter holds the bytes.
**Consequences:** Replacing an image means uploading a new asset and updating the draft reference. The owner foreign key restricts hard deletion of owners with assets. Roll back by disabling the routes without dropping media metadata or files. Keep a persistent, backed-up volume; multi-instance deployment needs shared storage.
**Alternatives:** Signed URLs can expire in snapshots; overwriting objects would change historical assessments.

## Open ADRs
Email delivery, guest identity, exact import grammar, timeouts, data retention. The timeout policy for attempts with no deadline, including whether they may remain open indefinitely or affect release, is unresolved.

## ADR-004 — S01 toolchain choices
**Status:** Proposed. **Context:** S01 needs a concrete, minimal scaffold. **Decision:** Node 22 LTS; pnpm 10; ESLint 9 flat config + Prettier; Vite + React 19 + Tailwind CSS v4; NestJS 11 + Swagger; Prisma 6 (`prisma-client-js`) with PostgreSQL 16 via Docker Compose; Vitest (web, validation), Jest/Supertest (api), Playwright (Chromium smoke and golden path in CI). Shared packages are consumed as TypeScript source (no build output) until the API needs them at runtime (S03). **Consequences:** Dependency versions are caret ranges chosen without network access and MUST be verified at first install; commit the generated lockfile. **Alternatives:** Prisma 7 (config model differs), compiled shared packages (extra build ordering).

## ADR-005 — Authentication transport and token rotation strategy
**Status:** Accepted.
**Context:** S03 requires secure authentication with server-side revocation, session management, and low latency for API queries.
**Decision:**
- Passwords hashed using Argon2id (`argon2@0.41.1`) with 64 MB memory cost, 3 iterations, and 4 degrees of parallelism.
- Stateless short-lived JWT Access Tokens (default 15 minutes) transported via standard `Authorization: Bearer <token>` HTTP header.
- Stateful long-lived Refresh Tokens (default 7 days) generated as cryptographically secure 32-byte random hex strings, stored strictly as SHA-256 hashes in the PostgreSQL `refresh_tokens` table.
- Automatic single-use Token Rotation: refreshing an access token revokes the old refresh token and creates a new one in an atomic database transaction. Token replay detection immediately blocks reuse of revoked tokens.
- Explicit Logout marks refresh tokens as revoked (`revokedAt = now`).
- Google OAuth is opt-in on the API and web build. Disabled API endpoints return `503` before Passport can redirect or issue tokens.
- Launch v1 does not issue password-reset tokens because no mail provider is configured. Enabling email recovery fails startup; the request endpoint returns `503`. Reset still consumes existing unexpired SHA-256 hashed tokens atomically and revokes all active refresh tokens for the account.
**Consequences:** Frontend clients must store and transmit access tokens in headers and handle automatic refresh upon 401. Database query is required only during refresh, profile validation, or token revocation.
**Alternatives:** HttpOnly cookies (higher CSRF surface, tricky with cross-origin or native apps), database-only sessions (requires DB lookup on every single request).


## ADR-006 — Grading, finalization, and result release
**Status:** Accepted.
**Context:** S09 must grade objective questions deterministically, support manual review for essays/short answers, and prevent premature answer-key exposure.
**Decision:**
- Grading runs server-side against immutable `TestQuestionSnapshot` records. Attempts bind to one `TestVersion`.
- Multiple-choice questions default to `EXACT_MATCH`; `PARTIAL_CREDIT` is an explicit per-version policy.
- Short answers and essays are graded manually on new submissions. Short-answer references remain in snapshots; existing scores are not recalculated.
- Attempt lifecycle: `SUBMITTED → PENDING_REVIEW | FINALIZED → RELEASED`. Objective-only attempts auto-finalize; attempts with written answers wait for teacher grading.
- Release policies are `ON_FINALIZATION`, `AFTER_ALL_GRADED` (scoped to a `TestVersion`), and `MANUAL`. Results, scores, feedback, correct options, and explanations are hidden from students until `RELEASED`.
- Published results are immutable. Score overrides require an audit reason and are blocked after release.
**Consequences:** Teachers must finalize or release attempts explicitly under `MANUAL`; closing a test auto-submits in-progress attempts so grading/release cannot be blocked indefinitely.
**Alternatives:** Client-side grading (rejected: tamperable), global `AFTER_ALL_GRADED` across versions (rejected: republishing would block old results), exact text matching for short answers (rejected: equivalent responses can differ in presentation).

## ADR-007 — Independent attempt expiration processing
**Status:** Accepted.
**Context:** Expired `IN_PROGRESS` attempts must transition and be graded without student re-entry or teacher closure, and must not block `AFTER_ALL_GRADED` indefinitely.
**Decision:** The attempts module owns a lifecycle-managed periodic worker that scans expired attempts. A conditional `IN_PROGRESS` update is the claim; the transition to `SUBMITTED` and grading run in the same Prisma transaction. The worker uses the established 30-second grace period and stores `submittedAt = expiresAt`. Release checks serialize on the `TestVersion` row before counting pending states.
**Consequences:** Every running API instance may poll, with duplicate work prevented by the conditional database update. No schema migration or scheduler dependency is required. Process-local overlap is suppressed, while PostgreSQL row updates protect across instances.
Attempts with `expiresAt = null` are excluded from the expiration query and remain `IN_PROGRESS` until the student submits or the teacher closes the test; while the test remains open, they block `AFTER_ALL_GRADED` release. The timeout policy for these attempts remains part of the unresolved timeout Open Decision above.
**Alternatives:** Student re-entry or teacher-close-only expiry (rejected: can deadlock release); excluding `IN_PROGRESS` from release checks (rejected: bypasses required grading); adding a scheduler dependency or external queue (rejected: unnecessary for the current modular monolith).

## ADR-009 — Private answer image attachments

**Status:** Accepted.
**Context:** Student answer images need different access rules from immutable public question media (ADR-008).
**Decision:** Reuse the media validator and storage adapter, but mark answer images private at upload. Authorize reads for the uploader or through an existing attachment to an attempt for an owned test; never serve these assets through the public route. An ordered association on `Answer` bounds the list in PostgreSQL and is replaced under the same attempt lock as autosave. Changes to image lists stop at the attempt deadline; legacy text-only saves and result release retain their existing behavior.
**Consequences:** Unattached uploads remain private to their owner. The migration is additive. Do not mix with pre-attachment API instances while private uploads exist: older versions do not check the visibility flag on the public media route. For rollback, disable media serving or retain the private visibility check before reverting other application logic; keep metadata and files intact.
**Alternatives:** Reusing public asset IDs for answers was rejected because those assets are intentionally shareable and may already be cached.

## ADR-010 — Free-tier hosting and private object storage

**Status:** Accepted for Launch v1, within provider quotas; not an uptime commitment.

**Decision:** Cloudflare Pages serves the SPA and proxies only `/api/*` to Render over HTTPS without edge caching API responses. The free Render Node service uses Supabase PostgreSQL and a private Supabase Storage bucket. API authorization and cache headers remain authoritative; browsers never receive bucket URLs or privileged keys. Local development and CI keep the local-disk driver by default.

**Consequences:** Cold starts and project pauses can delay availability; the expiration worker cannot run while the API sleeps. Back up PostgreSQL and media separately, preserving media metadata and object keys. Follow the [deployment guide](DEPLOYMENT.md) for rollback and private-media checks.

**Alternatives:** A persistent local volume is unsuitable for Render Free; cross-origin browser API calls add cookie and CORS complexity; public or signed object URLs bypass the existing API boundary.
