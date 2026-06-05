# ShelfProof Source Submission Acceptance Criteria

## Purpose
This document defines acceptance criteria for user-submitted source URLs used for future diagnostics and source discovery planning only.

This document does not authorize:
- Public deal output
- Live fetching or scraping
- API calls
- AI calls
- Cache reads or writes
- Database writes
- Runtime activation

## Scope
These criteria apply to submission triage and manual source confirmation alignment before any future implementation of UI, queue, moderation, or storage layers.

## Migration Readiness Acceptance Criteria Cross-Reference
Canonical migration-readiness acceptance criteria are frozen in:
- docs/verified-source-submissions-migration-design-draft.md under Migration Readiness Acceptance Criteria

This document remains the source of truth for source URL intake and triage criteria, while migration-readiness freeze criteria for table naming, status/check values, RLS requirements, duplicate key and URL canonicalization rules, append-only audit requirements, and migration gates are maintained in the migration design draft.

## Submission Outcomes
Use the following canonical submission status values:

- accepted_for_future_diagnostics_queue
- requires_manual_review
- rejected_private_or_account_url
- rejected_unsupported_domain
- rejected_synthetic_fixture_url
- rejected_missing_locality_context
- rejected_spam_or_abuse_risk
- rejected_malformed_or_missing_url
- rejected_manual_confirmation_failed
- unknown_submission_state

## Triage Decisions
Use the following canonical triage decision values:

- queue_for_future_readability_probe
- queue_for_manual_review
- reject_submission
- hold_for_source_family_mapping
- hold_for_store_context
- hold_for_locality_context
- hold_for_trust_review

## Accepted Source Patterns
Accepted-for-queue submissions should match official source surfaces and include sufficient context:

- Official weekly ad root URL on supported domain
- Official store page URL on supported domain
- Official local store page URL on supported domain
- Official source-family URL with enough store/locality metadata

Supported source families:
- kta
- market_basket
- heb
- safeway
- unknown (requires mapping before queue)

Supported official domains include:
- ktasuperstores.com
- marketbasket.com
- heb.com
- safeway.com
- local.safeway.com

## Rejected Source Patterns
Reject submissions when any of the following apply:

- Private/account/login/profile/checkout/receipt/cart/order pages
- Unsupported coupon, promo-code, spam, cashback, or rebate domains
- Missing URL or malformed URL
- Synthetic fixture-style paths (for example locality-item fake slugs)
- Obvious fake item plus location path combinations not known official
- Spammy notes such as free money, promo code, login required
- Missing required locality/store context where locality is required

## Manual Review Cases
Hold for manual review when the URL may be valid but confidence or context is incomplete:

- Official domain with uncertain or ambiguous path
- Item-specific URL that may be real but is not confirmed
- Local store page missing store metadata
- Prior failed source family context (for example prior KTA failures)
- Ambiguous or unknown source family mapping
- User notes requiring human judgment

## Minimum Required Metadata
Minimum metadata before a source is considered for future queueing:

- Source URL
- Source family or merchant name
- Store name or merchant name
- City
- State
- Item intent when applicable
- Submitter ID or account context
- Submission timestamp
- Expected source purpose

## Safety Invariants
A submission being accepted for future diagnostics queue does not mean:

- It is approved for public output
- It is verified to contain a deal
- It is approved for live fetch
- It is approved for API calls
- It is approved for AI parsing
- It is approved for cache/database write

All contract and diagnostics layers must keep public output disabled and side-effect flags false.

## Relationship To Existing Contracts
This document aligns with and constrains behavior across the existing source-quality chain:

- User-submitted source triage
- Manual source URL confirmation
- Readability classifier
- Source registry classification
- JS/store-selector strategy
- Store-selector prerequisites
- API endpoint discovery planning
- Parser/adapter/normalization/output gate contracts
- Cache revalidation contract
- Disabled live-fetch safety contract

## Examples
| Submitted URL / pattern | Source family | Context present? | Expected outcome | Reason |
| --- | --- | --- | --- | --- |
| https://www.marketbasket.com/weekly-ad | market_basket | Yes | accepted_for_future_diagnostics_queue | Official weekly ad root with valid locality/merchant context |
| https://www.heb.com/weekly-ad/katy | heb | Yes | accepted_for_future_diagnostics_queue or requires_manual_review | Official family URL; may depend on store/session planning context |
| https://local.safeway.com/va/alexandria/weeklyad/laundry-detergent | safeway | Partial | requires_manual_review | Local path may be valid but needs complete store metadata |
| /weekly-ad/brockton-eggs style synthetic slug | market_basket | Any | rejected_synthetic_fixture_url | Fixture-like or fake item plus locality pattern |
| https://www.marketbasket.com/account/login | market_basket | Any | rejected_private_or_account_url | Private/account path blocked |
| https://coupon-hub.example.com/deals | unknown | Any | rejected_unsupported_domain | Unsupported coupon/spam domain |
| Missing or malformed URL | Any | Any | rejected_malformed_or_missing_url | URL integrity requirement failed |
| Trusted domain but high abuse signal submitter | Any | Yes | requires_manual_review or rejected_spam_or_abuse_risk | Trust and abuse controls require hold or rejection |

## Future Implementation Notes
Do not proceed with UI, database, or runtime integration until all of the following are defined and approved:

- Acceptance criteria are documented (this document)
- Abuse controls are defined
- Verified source queue behavior is defined
- Source review roles and status transitions are defined
- Public-output gates remain enforced across all paths

Until those conditions are satisfied, source submission flows remain planning-only and no-network.
