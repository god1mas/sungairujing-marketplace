# Merchant account lifecycle and WhatsApp reuse

## New permanent deletions

The Super Admin deletion transaction removes a merchant and its memberships, then evaluates each former member. It deletes a user only if the account is active, has role `USER`, has no admin username, has no other merchant membership, and has no remaining moderation, review, banner, featured-merchant, or suspension references. Deleting the user releases its unique WhatsApp number and cascades its password-reset tokens and notifications. A subsequent public registration creates a new user ID, password hash, merchant ID, and membership; it never reactivates the former account.

Accounts failing any eligibility check remain in the database. An ordinary active account with historical references is disabled; a previously disabled account or Super Admin account is left unchanged. Its WhatsApp number remains reserved. The admin UI reports this outcome and does not imply the number was released.

Storage object cleanup follows the committed database deletion. If Storage is unavailable or some removals fail, the UI reports that the merchant was deleted but file cleanup is incomplete. This outcome needs operator review; a retry of merchant deletion is not a safe cleanup procedure. A durable cleanup queue would require a separately reviewed schema/lifecycle change.

## Local release gate (2 December 2026)

Use only the disposable `srm_lifecycle_qa` PostgreSQL database on loopback port 55434 for lifecycle integration. The browser test preserves an actual merchant-A session cookie across permanent deletion and registration of merchant B with the same normalized WhatsApp number. The old session is redirected away from protected dashboard pages, and the database-backed mutation guard rejects its former identity against B. The old reset-token row cascades with A's User row; B has distinct User and Merchant IDs and can sign in with fresh credentials.

The 11 real PostgreSQL/Storage lifecycle cases passed, including signed authorized private-evidence access, denial of public/cross-tenant access, deletion of the target's database rows and Storage object, preservation of a neighbor's object, and accurate partial-success reporting on cleanup failure. Synthetic QA user, merchant, evidence, report, and private-object counts returned to zero. On this Windows Docker Desktop host, Supabase CLI 2.122.1 still publishes ports 54321 and 54322 on all interfaces despite a loopback-binding network option. The enabled `ActiveStore` Windows Firewall rule `Sungairujing-QA-Supabase-Block` blocks inbound non-loopback TCP on those ports for all profiles; a separate QA container could not connect through `host.docker.internal`, while localhost could. No second LAN device was available, so physical-LAN reachability was not independently tested. The Supabase and disposable PostgreSQL QA services were stopped after testing, without deleting their volumes; historical Production account discovery remains a separate Phase 6C task.

## Historical inactive accounts: read-only review first

Do **not** select historical accounts solely with `is_active = false`. That state may also mean security disabling, suspension-related administration, or another reason. The existing merchant-deletion moderation snapshot records the merchant name, not the former member's user ID, so it is insufficient by itself to prove ownership of a particular inactive account.

Before any historical recovery, an operator must:

1. Identify a candidate account using reliable independent deletion provenance that connects its user ID to the deleted merchant, without exposing credentials.
2. Dry-run a read-only check of its role, active state, admin username, remaining memberships, and all historical references listed above; check whether its WhatsApp number is currently claimed by another account.
3. Review the candidate and expected effect individually. Exclude uncertain, security-disabled, admin, and shared-membership accounts.
4. Obtain separate approval for a reviewed, transactional recovery procedure and a verified backup before any Production mutation.

No automatic historical cleanup or number reassignment is part of this change.

For a privately reviewed candidate ID, the following **read-only dry run** reports structural exclusions without selecting names, numbers, hashes, or IDs. Bind `$1` as a UUID through a private SQL client; never paste it into a public log. A zero in every relationship count is **not** deletion provenance and does not itself authorize release.

```sql
SELECT
  count(*) AS matching_users,
  count(*) FILTER (WHERE global_role = 'SUPER_ADMIN') AS admin_exclusions,
  count(*) FILTER (WHERE admin_username IS NOT NULL) AS username_exclusions,
  count(*) FILTER (WHERE is_active) AS active_exclusions,
  (SELECT count(*) FROM merchant_memberships WHERE user_id = $1::uuid) AS remaining_memberships,
  (SELECT count(*) FROM moderation_actions WHERE actor_user_id = $1::uuid) AS moderation_actions,
  (SELECT count(*) FROM banners WHERE created_by_user_id = $1::uuid) AS created_banners,
  (SELECT count(*) FROM featured_merchants WHERE created_by_user_id = $1::uuid) AS created_featured_merchants,
  (SELECT count(*) FROM merchants WHERE suspended_by_user_id = $1::uuid) AS suspended_merchants,
  (SELECT count(*) FROM products WHERE suspended_by_user_id = $1::uuid) AS suspended_products,
  (SELECT count(*) FROM verification_submissions WHERE reviewed_by_user_id = $1::uuid) AS reviewed_verifications,
  (SELECT count(*) FROM reports WHERE reviewed_by_user_id = $1::uuid) AS reviewed_reports
FROM users
WHERE id = $1::uuid;
```

For an audit-linked former account, the current non-null unique `whatsapp_number` column cannot release the number while preserving that User row. A nullable retired identity or another reviewed lifecycle design would require an additive migration and explicit approval. This patch deliberately leaves such numbers reserved.

An account-specific Production recovery must remain a separate, approved change: confirm independent deletion provenance and the exact User ID, verify a current backup, repeat the dry run immediately before a transactional operation, and abort on any new membership, administrative identity, security-disable uncertainty, or historical reference. The current schema does not support safe number release for a retained audit-linked User; that case requires a separately reviewed additive migration, not direct deletion or an ad-hoc number update. No candidate count or eligibility claim should be inferred from `is_active = false` alone.
