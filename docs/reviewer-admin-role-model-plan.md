# ShelfProof Reviewer / Admin Role Model Plan

## Purpose And Scope
This document defines a planning-only role model for future reviewer and admin operations related to verified source submissions.

This document does not authorize:
- database migrations
- Supabase schema changes
- deployments
- runtime database writes
- cache writes
- public deal-card output
- runtime role activation
- Supabase production changes

Deal Intent remains closed after Step 102A and is out of scope.

## Future Role Categories
Planned role categories:
- submitter
- trusted_submitter
- source_reviewer
- senior_reviewer
- admin
- system_service_role

## Role Responsibilities

### submitter
May view:
- own source submissions
- own submission status and queue-facing summary fields

May submit:
- new source submissions
- additional context requested for own submissions

May review:
- none

May approve:
- none

May reject:
- none

May escalate:
- may request reconsideration through structured feedback only

May not:
- edit reviewer/admin decisions
- write queue status fields
- write reviewer workflow status
- write audit event rows
- override prior decisions

### trusted_submitter
May view:
- own submissions and related decision summaries
- trust-related guidance relevant to own submissions

May submit:
- same as submitter, with potentially higher default confidence intake routing

May review:
- none

May approve:
- none

May reject:
- none

May escalate:
- may request review escalation through formal request path

May not:
- bypass moderation, queue checks, reviewer workflow, or output gate
- write reviewer/admin fields
- write audit records directly

### source_reviewer
May view:
- pending and reviewable submissions assigned to reviewer scope
- required context fields and moderation outputs needed for review decisions

May submit:
- reviewer notes and reviewer confidence
- reviewer decisions in allowed action set

May review:
- assigned or eligible pending submissions

May approve:
- approve for future diagnostics (contract-aligned)

May reject:
- reject source submission with required reason

May escalate:
- escalate to senior_reviewer or admin with required reason

May not:
- perform unrestricted override of completed decisions
- alter immutable audit events
- bypass output gate policy
- perform privileged system transitions reserved to admin/service role

### senior_reviewer
May view:
- all reviewer-visible submissions
- escalated submissions and conflict decisions

May submit:
- reviewer notes, confidence, escalation resolution notes

May review:
- escalated and contested submissions
- unresolved duplicate and trust-review outcomes

May approve:
- approve for future diagnostics
- complete trust/manual review outcomes where policy allows

May reject:
- reject submission with explicit reason category

May escalate:
- escalate to admin for policy override decisions

May not:
- silently replace prior decisions without additive audit entries
- bypass append-only audit requirements

### admin
May view:
- all submission, review, queue, and audit planning data needed for oversight

May submit:
- override decisions with strict reason, role, notes, and confidence metadata
- policy-level administrative resolution notes

May review:
- any submission, including escalated and exception queues

May approve:
- policy-approved administrative outcomes

May reject:
- policy-approved rejection outcomes

May escalate:
- may escalate to system-level action path only via auditable workflow

May not:
- mutate past audit events in place
- perform unaudited policy overrides
- bypass public output gate constraints

### system_service_role
May view:
- system-required operational fields for queue/review/audit orchestration

May submit:
- system-generated transition events and metadata updates that are explicitly authorized

May review:
- none as a human reviewer; automation only

May approve:
- none as policy reviewer

May reject:
- none as policy reviewer

May escalate:
- system-generated escalation flags only if rule-based and auditable

May not:
- perform human-judgment reviewer actions without explicit policy mapping
- write unaudited transitions
- bypass role and guardrail checks

## Reviewer Action Permissions
Planned action matrix:

- approve for future diagnostics:
  - allowed: source_reviewer, senior_reviewer, admin
- reject source submission:
  - allowed: source_reviewer, senior_reviewer, admin
- return for more context:
  - allowed: source_reviewer, senior_reviewer, admin
- resolve duplicate:
  - allowed: source_reviewer, senior_reviewer, admin
- complete trust review:
  - allowed: senior_reviewer, admin
- complete manual review:
  - allowed: senior_reviewer, admin
- escalate to senior reviewer or admin:
  - allowed: source_reviewer, senior_reviewer
- override previous review decision:
  - allowed: admin (and senior_reviewer only if policy later permits)
  - requires additive override audit event and reason metadata

## Audit Event Permissions
Future audit event generation ownership:

- submitter action events:
  - generated for submission and context-update actions by submitter/trusted_submitter
- moderation action events:
  - generated by moderation workflow and/or authorized system_service_role transitions
- reviewer action events:
  - generated for source_reviewer and senior_reviewer decisions
- admin override events:
  - generated for admin override actions with mandatory reason fields
- system-generated queue transition events:
  - generated only by narrowly scoped system_service_role automation

Append-only principle:
- audit events should be append-only in future schema design
- correction or override should add a new event, not edit existing events

## RLS Planning Implications
Planned RLS considerations:
- submitters may view their own submissions
- submitters should not edit reviewer/admin decision fields
- reviewers may view pending/reviewable submissions in assigned policy scope
- senior reviewers/admins may view escalated submissions
- admin/system_service_role may perform restricted override/system tasks only
- public users should not directly write queue/review/audit statuses
- reviewer notes visibility should be role-gated and not publicly readable

## Reviewer Notes And Confidence Requirements
Minimum planning rules for action quality:

- reviewer notes required for:
  - reject source submission
  - return for more context
  - escalate to senior/admin
  - override-related decisions

- reviewer confidence required for:
  - approve for future diagnostics
  - reject source submission
  - complete trust review
  - complete manual review

- reviewer role attribution required for:
  - all reviewer/admin decision events

- duplicate resolution details required for:
  - resolve duplicate decisions (include duplicate linkage key/reference)

- escalation reason required for:
  - all escalation actions

- rejection reason required for:
  - all rejection actions

- more-context reason required for:
  - all return-for-more-context actions

## Trust Model Considerations
Planning considerations:
- submitter trust level should influence routing priority, not policy bypass
- reviewer trust should derive from explicit role assignment and governance
- high-rejection submitters should trigger stricter moderation/escalation pathways
- abuse/spam indicators should feed escalation and reviewer attention pathways
- trusted_submitter status should not bypass moderation, queue controls, or reviewer workflow
- trust should never bypass public-output gates

## Immutability And Override Rules
Planning rules:
- audit events should not be edited after creation
- override actions should create new audit entries
- reviewer/admin override actions require role, notes, confidence, and explicit reason
- system_service_role actions should be tightly scoped and fully auditable
- all override paths should preserve event lineage from original decision to final state

## Relationship To Existing Contracts
This role model plan is intended to align with:
- user-submitted verified source contract
- source moderation and abuse-control contract
- verified source queue contract
- reviewer workflow/status contract
- reviewer audit trail contract
- verified source submissions schema plan
- app-identified public output gate contract
- live-network preflight safety contract

## Future Implementation Notes
Database/schema/UI/runtime implementation should not proceed until:
- role names are finalized
- RLS policy shape is reviewed
- audit append-only behavior is planned
- reviewer actions and required fields are mapped
- admin override rules are accepted

## Open Questions
- How should reviewers be assigned (manual assignment, policy queue, or hybrid)?
- Should reviewer/admin roles live in profiles, auth claims, or a dedicated role table?
- Can admins review their own submissions, and under what guardrails?
- How should military and family testers be separated from future public-user pathways?
- Can system_service_role automation transition queue statuses directly, and which transitions are allowed?
- Which roles can view reviewer notes and confidence details?
- What retention policy should apply to submissions, reviews, and audit events?
- Should senior_reviewer be allowed limited override powers or admin-only overrides?
- What is the minimum confidence scale and validation for reviewer decisions?
