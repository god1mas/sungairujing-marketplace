# Local hotfix verification — 30 November 2026

Status: category and product-image fixes verified locally; Production database root-cause investigation remains PENDING. No release is authorized by this document.

## Phase 5A security release gate — 1 December 2026

Phase 5 stopped before any remote mutation when `npm audit --json` reported 11 moderate and 1 critical finding. The critical path was root development dependency `eslint@9.39.5` → `cross-spawn@7.0.6`. The upstream advisories [CVE-2026-137199](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), [CVE-2026-137197](https://github.com/moxystudio/node-cross-spawn/security/advisories/GHSA-w3gc-668g-rf8f), and [CVE-2026-137198](https://github.com/moxystudio/node-cross-spawn/security/advisories/GHSA-m6qr-m48x-3xhh) affect that installed version on Windows. Registry metadata confirms `7.1.2` is published and satisfies ESLint's existing `^7.0.6` range. A normal targeted `npm update cross-spawn` changed only its version, tarball URL, and integrity in `package-lock.json`; no override or direct dependency was added.

After the update, `npm ls cross-spawn --all` resolves only `7.1.2`. Both `npm audit --audit-level=high` and its `--omit=dev` variant exit successfully with zero high/critical findings; 11 moderate full-tree and 5 moderate production-tree findings remain outside this targeted remediation. Lint, typecheck, format check, six focused category/upload test files (26 tests), both bounded full-suite shards (112 files PASS / 2 SKIP; 418 tests PASS / 4 SKIP), and the Next.js/Serwist production build (30 pages) pass. The unchanged hotfix integration and browser evidence above still apply; no new Production mutation test was performed. Phase 5 GitHub release and deployment remain not started. Production P2024 remains an unverified root-cause risk.

## Phase 3 integration — 1 December 2026

This section supersedes the historical workspace and release-gate notes below; the 30 November evidence remains for traceability. The primary workspace now hosts `release/production-hotfix-20261130` based on `origin/main` at `3347c408`. Separate local recovery checkpoints preserve all 58 original primary changes (authentication and compact catalog UI) and all 31 original hotfix-worktree changes. The compact catalog UI is excluded from the hotfix release. Two focused local commits cover category mutations and product photos; the database mitigation and this documentation are the final focused commit. No push, merge, deployment, Production data mutation, or Production configuration change occurred.

Final candidate verification: 112 Vitest files PASS / 2 SKIP, 418 tests PASS / 4 SKIP across two complete bounded shards. One earlier unsharded run ended with two Windows worker-start timeouts after 413 PASS / 4 SKIP, not assertion failures; both affected files passed separately (5/5). Real local Storage/category integration passed 3/3 and disposable authentication database integration passed 1/1. Playwright passed 1/1 using synthetic accounts and local PostgreSQL/Storage: category create/edit/conflict/deactivation and Merchant denial, product creation with three realistic photos (1.44, 3.31, 5.08 MB decimal inputs), additions up to five stored photos, cover selection, public catalog image, and no document overflow at 320/360/390/1440 px. Lint, typecheck, full Prettier check, Next.js/Serwist production build (30 pages), and diff check passed in the primary workspace. The previous `vitest.config.mts` CRLF issue did not reproduce here; no unrelated line-ending change was needed. `npm audit --audit-level=high` passed with zero high/critical issues, while 11 moderate transitive advisories remain for separate review. Database QA fixtures were cleaned; development record counts remained 3 users, 0 merchants, 0 products. Local Supabase and disposable PostgreSQL QA services were stopped after testing; existing development PostgreSQL remained running.

The P2024/P1001 read recovery, sequential catalog reads, and per-instance PrismaClient reuse reduce contention only. Production pooler parameters, saturation metrics, long-term reliability, and the exact upstream cause remain unverified. Banner images above the Function request budget and multi-file private evidence still require separate upload designs. Production release requires explicit approval and controlled observation; never interpret the local tests as Production verification.

## Phase 4 pre-release verification — 1 December 2026

The latest `origin/main` remains `3347c408`; the three focused release commits are direct descendants and the primary worktree started clean. A focused browser regression now creates a second synthetic product with **five original smartphone-sized photos in one CREATE**. Browser preparation produced five WebP files of 343,598 / 421,204 / 483,858 / 343,598 / 421,204 bytes; the measured action request was 2,015,071 bytes, below the configured 4 MiB action limit. The database stored exactly five images with one cover; all five public Storage objects returned WebP, the cover rendered in the public catalog, and the form/catalog had no horizontal document overflow at 320/360/390/1440 px. Selecting six photos produced the expected safe validation feedback. The browser test passed 1/1, and the real local integration suite passed 3/3, including a failure at the fifth Storage upload and a post-upload database failure; both left no provisional product or product Storage object. The isolated QA database returned to zero users, merchants, and products, while the original development record counts remained unchanged.

Read-only Vercel inspection found READY Production deployment `dpl_e81vX7Fto8ZJAGZrSQQmdJ2M8jNg` from `3347c408`. The deployment lists `iad1`; a recent runtime-log window (2026-12-01 07:08–07:58 UTC) contained six records for the same deployment tagged `sin1`, with one `UnauthenticatedError` from a protected `/admin` request and no observed P2024/P1001. Vercel defines the log's Region field as the request's edge region, distinct from function-location metadata; the actual per-request function execution location was not independently obtained. The short window and missing historical pool metrics do **not** prove database stability. Supabase project metadata/metrics access was denied to this connection; pooler mode, pool utilization, database region, and sanitized connection parameters remain unverified. No Production request, SQL, environment mutation, deployment, or Git remote mutation was made for this audit.

## Source and isolation

- Existing workspace: `SungairujingMarketplace-catalog-ui-integration`, branch `feat/catalog-compact-filters`, base `f8138cbb19dce0f54950a9fd253bebb9fda31eca`.
- Production read-only inspection: READY deployment `dpl_e81vX7Fto8ZJAGZrSQQmdJ2M8jNg`, Git source `3347c408e9c24647cfe2458cda47ecf47c2b11d2`, branch `main`, region `iad1`.
- The branch already contains six unreleased catalog UI files. Review this hotfix against `f8138cbb`; do not deploy the whole feature branch as an unreviewed hotfix.
- The original workspace's 58 entries are preserved. No additional clone or worktree was created.

## 1. Category mutations

Confirmed code defect: one action chose CREATE when the ID was absent, did not validate edit IDs, and let expected Prisma P2002 errors escape. Production evidence confirms a slug conflict during CREATE; it does not establish which browser submission omitted an ID or whether the request was repeated. Existing edit HTML did contain a hidden ID. The service worker caches only static assets, not category HTML or mutation requests.

Create and edit now use distinct actions; edit uses a bound, UUID-validated ID and never falls back to CREATE. Names are normalized, conflicts are checked, and the database unique constraint remains authoritative for concurrent requests. P2002 and missing-category errors produce safe Indonesian feedback. Pending controls and a synchronous submit guard prevent duplicate requests from the same form. Referenced categories remain disabled rather than deleted, including a concurrent foreign-key race.

Revalidation targets category-dependent pages rather than both application layouts. Persistence and refresh failures have separate outcomes; successful persistence is never labeled a failed write. The category list has a safe read-failure state and preserves Next.js internal control-flow exceptions.

Local browser PASS: create, duplicate normalized name, update, immediate visible results, referenced-category deactivation, and Merchant denial. Unit tests cover invalid IDs, missing/forged hidden IDs, concurrent conflict feedback, authorization, pending state and refresh failure. A real PostgreSQL race allowed one normalized category insert and rejected the other safely.

## 2. Product images

Confirmed transport mismatch: original images may be 5 MiB each and up to five files, but Server Actions had the default 1 MiB limit. The standard Vercel Function request limit is 4.5 MB. Increasing a limit alone cannot safely support the original aggregate.

Browser processing now decodes and resizes each supported image sequentially, preserves its aspect ratio, produces WebP at at most 500 KiB per image, and retains the original 5 MiB/five-image selection limits. Five prepared files fit below a 3 MiB aggregate image budget, with a separate 64 KiB field budget and room for multipart/action overhead. The Server Action limit is bounded at 4 MiB. Inputs, count, decoded format, Sharp processing, ownership, cover selection, and Storage compensation remain server-validated. Invalid/compression-failed selections block submission and show safe feedback. Previews and preparation/upload loading states are available. Lost responses never automatically replay CREATE; feedback asks the user to inspect the product list first.

Actual local browser upload PASS with valid synthetic PNG files of 1,443,224 / 3,306,930 / 5,080,362 bytes, prepared to 343,494 / 421,338 / 484,392 bytes. Product creation sent one request, three files persisted, a fourth file was added, the cover changed, and the public catalog rendered the stored image. A 500 ms delayed submission verified loading controls. This is a real local PostgreSQL/Storage test with synthetic accounts and images, not a Production test or a field test with an actual phone.

A separate local-only rendering failure was reproduced: Next Image rejected the loopback Storage IP. Optimization of private IPs is enabled only in development when the configured Storage origin is HTTP loopback; the existing public-object path allowlist remains. Production retains the private-IP denial. CSP was not changed.

Real local failure tests PASS: a second-upload provider failure and an image-reference persistence failure removed previously uploaded objects and the provisional product. Network ambiguity after a committed CREATE still requires checking the list before manual retry; durable cross-request idempotency was not added.

### Related upload audit — separate scope

- Merchant logo: 3 MiB original limit; fits the new bounded request limit with normal metadata, but this gate did not test logo replacement.
- Banner: 8 MiB original limit still exceeds Function transport capacity. A separate browser-compression or direct-upload design is required for large banners. No banner-processing change was made.
- Private verification evidence: up to three files, 8 MiB each, likewise exceeds a single Function payload. Evidence/PDF processing and access control were not changed. Registration defers evidence to verification; no new registration upload path was added.

## 3. Database connection reliability

P2024 in supplied Production evidence confirms pool acquisition timeout, not its exact upstream cause. Source inspection found two catalog transactions launched in parallel for each page; there was no existing read recovery. The page now runs these reads sequentially, and a global PrismaClient is reused within each runtime instance in Production as well as development. There is no per-request disconnect, and Storage upload occurs outside database transactions.

Catalog reads alone may retry once after 150–299 ms for P2024 or P1001. Initialization P1001 is handled too. Other errors and all mutations are never automatically retried. Persistent failures still reject and render the existing error fallback, rather than reporting an empty catalog. Retry/failure logs contain fixed operation, category, safe code and attempt only.

Production connection parameters and Supabase connection saturation metrics are NOT VERIFIED. Vercel returned sensitive environment metadata without usable decrypted connection data; unavailable values must not be interpreted as missing/incorrect configuration. No Production values were changed, no Production SQL was executed, and no new live requests were generated to reproduce failures. Provider limits, latency, query competition from other routes and pool configuration remain hypotheses requiring operator metrics.

Recommended configuration review, not an applied change: Prisma 6 runtime uses the Supabase transaction pooler on port 6543 with `pgbouncer=true`; migration connection uses the session pooler on 5432 where appropriate. Verify the existing connection limit, timeout and region against actual concurrency and provider capacity before changing them. Do not raise limits/timeouts arbitrarily or weaken TLS.

## Verification and local resources

- Full Vitest: 112 files PASS, 2 integration files SKIP; 418 tests PASS, 3 SKIP. A preceding non-fork run was stopped without a completed result. The completed run used one fork and took about 14 minutes.
- Focused final regression: 19 tests PASS, including initialization-error recovery added after the full run.
- Separate real local integration: 3 tests PASS (two Storage compensation tests and a category race).
- Playwright: 1 complete local-provider workflow PASS; viewports 320, 360, 390 and 1440, no horizontal document overflow.
- Lint/typecheck: PASS; final production build/Serwist: PASS (30 pages processed); final `git diff --check`: PASS. The build does not load Production environment files and emits the existing sanitized catalog initialization diagnostic when build-time database configuration is absent.
- Full `format:check`: FAIL on pre-existing `vitest.config.mts` checkout line endings only. Git reports committed LF and working-tree CRLF; `core.autocrlf=true`, and `.gitattributes` lacks an `.mts` rule. The committed source passes Prettier's programmatic check. This unrelated baseline file was not changed.
- Screenshots: OS temporary directory `sungairujing-hotfix-20261130`, files `categories-{320,360,390,1440}.png` and `product-upload-{320,360,390,1440}.png`; not committed.
- Existing development DB remained at 3 users, 0 merchants, 0 products. Its schema was not migrated. The empty local QA database `sungairujing_hotfix_verify` on port 55432 received only the two existing reviewed migrations; no seed/reset was run. All synthetic test records were removed.
- Local Storage bucket visibility verified: public-media public, private-evidence private. Windows Firewall already has an enabled inbound block for ports 54321/54322 on all profiles. No firewall setting or bucket configuration was changed.
- After verification, the five Supabase local services were stopped again to match their initial state. Their containers/volumes and bucket configuration remain intact. PostgreSQL development remains available on its existing loopback port. No test database or existing volume was reset or deleted.
- Final changed-file audit: 31 files; no credential/environment/backup/generated files, dependency changes, Prisma schema changes or migration changes. The original workspace still has 58 preserved entries; remote main remains `3347c408`.
- Real Production persistence, smartphone/browser diversity, connection saturation/load behavior and deployment verification remain NOT TESTED.

## Files changed in this worktree

- `PROJECT-STATUS.md`
- `docs/PRODUCTION-HOTFIX-2026-11-30.md`
- `next.config.ts`
- `playwright.hotfix.config.ts`
- `src/app/(public)/products/page.tsx`
- `src/app/admin/categories/page.tsx`
- `src/components/admin/category-form.test.tsx`
- `src/components/admin/category-form.tsx`
- `src/components/dashboard/product-form.tsx`
- `src/components/dashboard/product-image-manager.tsx`
- `src/components/dashboard/product-image-picker.tsx`
- `src/features/admin-content/actions.ts`
- `src/features/admin-content/category-actions.test.ts`
- `src/features/admin-content/category-state.ts`
- `src/features/admin-content/schemas.ts`
- `src/features/products/actions.ts`
- `src/features/products/client-submit.ts`
- `src/features/products/prepare-images.ts`
- `src/features/products/upload-budget.test.ts`
- `src/features/products/upload-budget.ts`
- `src/lib/db/prisma.ts`
- `src/lib/db/transient-read.test.ts`
- `src/lib/db/transient-read.ts`
- `src/lib/security/upload-config.test.ts`
- `src/repositories/admin-content-repository.ts`
- `src/repositories/category-mutation.test.ts`
- `src/services/admin-content-service.ts`
- `src/services/hotfix-local.integration.test.ts`
- `src/services/public-catalog-service.ts`
- `tests/e2e/hotfix-local.spec.ts`
- `tests/hotfix-local-runner.mjs`

## Production approval gate

The 30 November audit made no commit, push, deployment, Production data mutation, Production migration, password reset or environment change. On 1 December, focused **local-only** checkpoint and hotfix commits were authorized and created; push and deployment remain prohibited. Review the integrated diff and obtain sanitized pooler settings and Supabase metrics to close the P2024 root-cause investigation. After a separately approved deployment, perform controlled category/upload checks and observe P2024/P1001 without replaying mutations.

Suggested focused commits: `fix: make category mutations conflict-safe`, `fix: compress product photos within upload budget`, and `fix: reduce catalog connection contention` (include their associated regression tests).

References: [Next.js Server Actions configuration](https://nextjs.org/docs/app/api-reference/config/next-config-js/serverActions), [Vercel Function limits](https://vercel.com/docs/functions/limitations), [Supabase Prisma connections](https://supabase.com/docs/guides/database/prisma), [Prisma 6 connection pool](https://www.prisma.io/docs/orm/v6/prisma-client/setup-and-configuration/databases-connections/connection-pool).
