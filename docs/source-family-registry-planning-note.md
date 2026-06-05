# ShelfProof Source Family Registry Planning Note

## Purpose And Scope
This is a docs-only planning note for the future `source_family_registry` table and its ownership model.

It describes how source families may be introduced, maintained, and deferred during planning. It does not authorize a migration, schema change, runtime write, live probe, or public output.

## Ownership Model
Planned ownership posture for the future registry:
- code may declare the initial known family list and family matching rules
- reviewers and admins may review or approve family mappings through an auditable workflow once that workflow exists
- system service-role paths may update registry state only if explicitly authorized by future policy and only with immutable audit coverage
- user submissions may not create source families directly
- user submissions may propose a candidate family only as triage input or manual-review input
- trusted submitters do not receive direct registry-write authority by default

Creation and update boundaries:
- create: code-owned defaults first, later reviewer/admin approved additions if the registry becomes table-backed
- update: reviewer/admin only by default, with narrow service-role automation only if separately approved
- delete: deferred; removal policy is not selected for Phase 1 planning

## Future Table Shape Sketch
Possible future `source_family_registry` fields, for planning only:
- id
- source_family
- official_domains
- source_strategy
- expected_readability_class
- requires_store_selector
- requires_api_discovery
- blocked_patterns
- accepted_patterns
- created_at
- updated_at
- owned_by
- notes
- trust_level
- canonical_url_rules

Non-executable sketch only:

```text
source_family_registry (planning sketch only)
- one row per source family
- canonical family name and aliases or matching hints
- official domains and allowed host patterns
- source strategy and readability expectations
- store-selector / API-discovery requirements
- blocked and accepted patterns
- ownership and audit metadata
```

## Relationship To Other Planning Artifacts
This registry is intended to remain consistent with:
- [docs/verified-source-submissions-schema-plan.md](docs/verified-source-submissions-schema-plan.md)
- [docs/reviewer-admin-role-model-plan.md](docs/reviewer-admin-role-model-plan.md)
- [docs/verified-source-submissions-migration-phases-plan.md](docs/verified-source-submissions-migration-phases-plan.md)
- [docs/verified-source-submissions-migration-design-draft.md](docs/verified-source-submissions-migration-design-draft.md)
- [docs/verified-source-submissions-migration-readiness-review.md](docs/verified-source-submissions-migration-readiness-review.md)
- [docs/verified-source-submissions-phase-1-sql-sketch.md](docs/verified-source-submissions-phase-1-sql-sketch.md)
- user-submitted verified source contract
- source moderation / abuse-control contract
- verified source queue contract
- public output gate

## Relationship To Source Freshness And Staleness
The registry may eventually inform freshness/staleness policy by describing:
- when a family should be revalidated
- what readability class or update cadence is expected
- whether a source family is stable enough for cached assumptions

That linkage remains deferred until a dedicated freshness/staleness contract exists.

## Relationship To Duplicate Handling
The registry may eventually help duplicate handling by clarifying:
- which normalized URLs belong to the same source family
- whether family-specific canonicalization is required
- whether duplicate-key fallback should differ by family

Duplicate-resolution logic remains deferred until the duplicate key contract is fully frozen.

## Relationship To Canonical URL Rules
The registry may eventually hold family-specific canonical URL rules, but only as planning metadata.

At this stage:
- canonicalization rules remain conservative
- store-selector URLs must not be over-normalized
- family-specific exceptions require explicit future approval

## Relationship To Public-Output Safety
This registry must never bypass the public-output gate.

Even if a family is recognized or trusted, that recognition only supports intake and triage planning. It does not authorize public deal output, runtime writes, or live fetching.

## Deferred Decisions
Still deferred:
- whether `source_family_registry` is code-backed first or table-backed first
- whether the registry belongs in Phase 1 or a later phase
- who may approve family creation in v1
- whether trusted submitters may ever propose families directly
- whether service-role automation is needed at all
- how ownership, audit, and change history are stored
- whether aliases, synonyms, or pattern groups are first-class rows or code-only metadata
- retention and deletion policy for retired families

## Explicit Non-Authorization
This document does not authorize migration creation, Supabase schema changes, runtime writes, source fetching, AI parsing, public deal output, or Deal Intent changes.