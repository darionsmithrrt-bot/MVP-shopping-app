# ShelfProof Verified Source Submissions Freshness And Staleness Contract

## Purpose And Scope
This is a docs-only planning note for the future freshness and staleness contract for verified source submissions.

It defines proposed meanings for fresh, stale, expired, and unknown freshness, and how those states relate to submission timestamps, canonical URLs, source families, reviewer decisions, and the public-output safety gate.

This document does not authorize migrations, Supabase schema changes, runtime writes, source fetching, AI parsing, public deal output, Deal Intent changes, or live network calls.

## Contract Summary
Planned default posture:
- freshness is source-family-specific when a family is known
- source-type-specific rules may refine the family rule when a family has distinct source surfaces or refresh behavior
- a global minimum safety floor may exist for public output, but it must not replace family-specific freshness rules
- unknown freshness is a distinct blocked state, not a synonym for fresh or stale

In other words, the system should prefer family-scoped freshness logic, fall back to source-type guidance only when family information is incomplete, and keep the public-output gate stricter than any single freshness signal.

## Freshness States
### Fresh
A source submission is proposed to be fresh when all of the following are true:
- the submitted source URL can be normalized to a canonical URL or a stable family identity
- the source family is known or confidently inferred
- the most recent verification timestamp is within the family-specific freshness window
- no later reviewer or admin decision has invalidated the verified state
- no known canonical URL change, family change, or trust downgrade makes the earlier verification obsolete
- the public-output safety gate still passes

Fresh does not mean newly submitted. A submission can be old and still fresh if it was recently reverified.

### Stale
A source submission is proposed to be stale when:
- it was once verified, but the last verification timestamp is older than the allowed family-specific freshness window, or
- the canonical URL or source family has drifted and the old verification no longer safely applies, or
- the source has changed in a way that requires revalidation before any public-facing use

Stale means the source may still be known and valuable, but it should not be treated as safe for public-facing deal output without renewed verification.

### Expired
A source submission is proposed to be expired when stale has crossed a harder cutoff or the source has been revoked, withdrawn, or superseded.

Expired means the earlier verification should no longer be treated as usable for public-facing output, even as a soft assumption.

### Unknown Freshness
Unknown freshness is the blocked uncertainty state used when the system cannot confidently determine freshness.

Unknown freshness applies when one or more of the following are missing or unresolved:
- canonical URL normalization
- source family mapping
- last verification timestamp
- reviewer decision timestamp needed to interpret verification history
- a family-specific freshness policy
- trust state required to interpret the verification

Unknown freshness is not equivalent to stale. Unknown freshness means the contract lacks enough information to classify the source safely.

## Timestamp Relationships
### Submitted Source URL
The submitted source URL is the intake artifact. It identifies what the user proposed, but it does not prove freshness by itself.

### Source Family
Source family is the main freshness partition for the proposed contract.
- if a family is known, freshness should be evaluated against that family’s rule
- if a family is unknown, the system may use source-type guidance only as a temporary planning fallback
- if both family and type are unknown, freshness remains unknown

### Canonical URL
Canonical URL is the identity anchor used to compare whether the same source surface has already been verified.

Freshness should be judged against the canonical URL, not raw URL text alone, to avoid treating tracking variants or trivial URL reshaping as new evidence.

### User-Submitted Timestamp
The user-submitted timestamp measures when the submission entered the system. It can support queue ordering, age checks, and audit history, but it does not establish freshness.

### Reviewer Decision Timestamp
The reviewer decision timestamp marks a governance action. It can indicate when a source was approved, rejected, or sent back for more context, but it is not automatically the same as verification time.

### Last Verification Timestamp
The last verification timestamp is the primary freshness clock.

If the future system stores more than one verification event, the freshness contract should use the most recent valid verification that applies to the current canonical URL and family mapping.

### Public-Output Safety Gate
The public-output gate is the final safety boundary.

Even if a source appears fresh, public-facing deal output should still require:
- approved source eligibility
- valid family mapping or approved fallback behavior
- acceptable canonical URL identity
- current freshness state within policy
- no active reviewer/admin block
- no unresolved moderation, queue, or trust issue that would suppress output

## Proposed Policy Hierarchy
The contract should be evaluated in this order:
1. canonical URL identity
2. source family classification
3. freshness state
4. reviewer/admin governance state
5. public-output gate

This order matters because a source cannot be considered fresh if the system does not know what source it is comparing against.

## Proposed Future Metadata
Planning-only metadata that may eventually be stored or derived:
- submitted_source_url
- normalized_source_url
- canonical_source_url
- source_family
- source_type
- submitted_at
- reviewer_decision_at
- last_verified_at
- freshness_status
- freshness_reason
- freshness_window_hours
- freshness_expires_at
- verification_source
- verification_confidence
- trust_level_snapshot
- canonical_url_hash or canonical_identity_key
- freshness_policy_version
- family_policy_version

These are planning sketches only. They do not imply a required schema shape.

## Reviewer And Role Boundaries
Planned role boundaries:
- submitters may propose source URLs, but they may not mark a source fresh
- reviewers may approve or reject verification evidence within their workflow boundaries
- admins may resolve escalations and policy exceptions with audit coverage
- service-role automation may only update freshness-related metadata if a later policy explicitly allows it and if the action is immutably audited
- public users may never mutate freshness state

Freshness should be an auditable governance state, not a user-editable flag.

## What Must Happen Before Public Output
Before a source can contribute to any public-facing deal output, the future contract should require:
- a known or safely inferred source family
- canonical URL normalization
- a current freshness determination of fresh, not stale, not expired, and not unknown
- completed reviewer or admin governance for any required exception path
- no unresolved moderation, queue, or duplicate conflict that would make the source unsafe
- passage through the public-output safety gate

If any of these conditions are missing, the source should remain non-public.

## Deferred Decisions
Still deferred:
- exact family-specific freshness windows
- whether freshness windows differ by source type within a family
- whether freshness is measured in hours, days, or event counts per family
- whether a canonical URL change always forces reverification
- whether reviewer approval can override a stale state for a limited time
- whether expired sources can ever be revived without a new verification event
- whether source families with unstable surfaces need separate refresh cadences
- whether freshness metadata is stored directly or derived from audit history
- whether a global minimum freshness floor should exist for all families
- whether cache age and verification age are the same signal or separate signals

## Relationship To Existing Planning Documents
This note is intended to stay aligned with:
- [docs/source-family-registry-planning-note.md](docs/source-family-registry-planning-note.md)
- [docs/verified-source-submissions-schema-plan.md](docs/verified-source-submissions-schema-plan.md)
- [docs/verified-source-submissions-migration-design-draft.md](docs/verified-source-submissions-migration-design-draft.md)
- [docs/verified-source-submissions-migration-readiness-review.md](docs/verified-source-submissions-migration-readiness-review.md)
- [docs/verified-source-submissions-phase-1-sql-sketch.md](docs/verified-source-submissions-phase-1-sql-sketch.md)
- [docs/reviewer-admin-role-model-plan.md](docs/reviewer-admin-role-model-plan.md)
- source moderation and abuse-control contract
- verified source queue contract
- public output gate contract

## Explicit Non-Authorization
This document does not authorize migration creation, Supabase schema changes, runtime writes, source fetching, AI parsing, public deal output, Deal Intent changes, or any runtime freshness enforcement.