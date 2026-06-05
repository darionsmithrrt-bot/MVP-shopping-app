import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const indexPath = new URL('../supabase/functions/discover-local-deals/index.ts', import.meta.url);
const source = fs.readFileSync(indexPath, 'utf8');
const startMarker = '// SHELFPROOF_FIRST_RUN_BASKET_PLANNER_START';
const endMarker = '// SHELFPROOF_FIRST_RUN_BASKET_PLANNER_END';
const startIndex = source.indexOf(startMarker);
const endIndex = source.indexOf(endMarker);

assert.ok(startIndex >= 0, 'planner start marker missing');
assert.ok(endIndex > startIndex, 'planner end marker missing');
assert.ok(/const ENABLE_SHELFPROOF_DEAL_BRAIN\s*=\s*false/.test(source), 'deal brain flag must remain false');
assert.ok(/const ENABLE_SHELFPROOF_FIRST_RUN_LIVE_FETCH_PROBE\s*=\s*false/.test(source), 'live fetch probe flag must remain false');

const plannerBlock = source.slice(startIndex, endIndex);
const helperName = 'function buildShelfProofReviewerAuditTrailEventForContract';
const helperStart = plannerBlock.indexOf(helperName);
assert.ok(helperStart >= 0, 'reviewer audit trail helper missing');

const helperSource = plannerBlock.slice(helperStart);
const bannedTokens = [
  /fetch\s*\(/,
  /\bSupabase\b/,
  /\bDeno\.env\b/,
  /\bAI\b/,
  /localStorage/,
  /indexedDB/,
  /navigator\.sendBeacon/,
  /document\./,
  /window\./,
  /\bdocument\.cookie\b/i,
  /\bcookieStore\b/i,
];

for (const token of bannedTokens) {
  assert.ok(!token.test(helperSource), `unexpected side-effect token in reviewer audit helper: ${token}`);
}

const sandbox = {
  console,
  Math,
  Number,
  String,
  Boolean,
  Array,
  Object,
  Date,
  JSON,
  Set,
  Map,
  URL,
  RegExp,
  normalizeText(value) {
    if (value === null || value === undefined) {
      return '';
    }
    return String(value);
  },
  SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION: 1,
  module: { exports: {} },
  exports: {},
};

vm.createContext(sandbox);
vm.runInContext(plannerBlock, sandbox, { timeout: 1000 });

const buildShelfProofReviewerAuditTrailEventForContract = sandbox.buildShelfProofReviewerAuditTrailEventForContract;
assert.equal(typeof buildShelfProofReviewerAuditTrailEventForContract, 'function', 'reviewer audit trail helper should be defined');

const baseContext = {
  city: 'Austin',
  state: 'TX',
  store_name: 'Central Market',
  merchant_name: 'H-E-B',
  item_intent_key: 'ground_beef',
  radiusMiles: 10,
};

const cases = [
  {
    name: 'approval_ready',
    queueInput: {
      submitted_source_url: 'https://example.com/deals',
      source_domain: 'example.com',
      source_family: 'official',
      queue_status: 'queued_for_future_diagnostics',
      reviewer_action: 'approve_for_future_diagnostics',
      reviewer_role: 'reviewer',
      reviewer_id: 'rev-001',
      reviewer_notes: 'Looks good',
      reviewer_confidence: 'high',
      reviewer_action_valid: true,
      status_transition_allowed: true,
    },
    reviewerWorkflowResult: {
      reviewer_workflow_status: 'review_approved_for_future_diagnostics',
      reviewer_decision: 'approve_for_future_diagnostics',
      current_queue_status: 'queued_for_future_diagnostics',
      next_queue_status: 'queued_for_future_diagnostics',
      reviewer_action_valid: true,
      status_transition_allowed: true,
    },
    expected: {
      audit_event_type: 'source_review_approved',
      audit_event_status: 'audit_ready_later_but_not_persisted',
    },
  },
  {
    name: 'rejection_ready',
    queueInput: {
      submitted_source_url: 'https://example.com/bad',
      source_domain: 'example.com',
      source_family: 'unverified',
      queue_status: 'held_for_manual_review',
      reviewer_action: 'reject_source_submission',
      reviewer_role: 'reviewer',
      reviewer_id: 'rev-002',
      reviewer_notes: 'Unreliable content',
      reviewer_confidence: 'high',
      reviewer_action_valid: true,
      status_transition_allowed: true,
      rejection_reasons: ['untrusted-domain'],
    },
    reviewerWorkflowResult: {
      reviewer_workflow_status: 'review_rejected',
      reviewer_decision: 'reject_source_submission',
      current_queue_status: 'held_for_manual_review',
      next_queue_status: 'removed_from_queue',
      reviewer_action_valid: true,
      status_transition_allowed: true,
      rejection_reasons: ['untrusted-domain'],
    },
    expected: {
      audit_event_type: 'source_review_rejected',
      audit_event_status: 'audit_ready_later_but_not_persisted',
    },
  },
  {
    name: 'escalation_ready',
    queueInput: {
      submitted_source_url: 'https://example.com/escalate',
      source_domain: 'example.com',
      source_family: 'unverified',
      queue_status: 'escalated_for_reviewer_attention',
      reviewer_action: 'escalate_to_reviewer',
      reviewer_role: 'moderator',
      reviewer_id: 'mod-001',
      reviewer_notes: 'Needs senior reviewer',
      reviewer_confidence: 'medium',
      reviewer_action_valid: true,
      status_transition_allowed: true,
      escalation_reasons: ['suspicious metadata'],
    },
    reviewerWorkflowResult: {
      reviewer_workflow_status: 'reviewer_escalation_pending',
      reviewer_decision: 'escalate_to_reviewer',
      current_queue_status: 'escalated_for_reviewer_attention',
      next_queue_status: 'escalated_for_reviewer_attention',
      reviewer_action_valid: true,
      status_transition_allowed: true,
      escalation_reasons: ['suspicious metadata'],
    },
    expected: {
      audit_event_type: 'source_review_escalated',
      audit_event_status: 'audit_ready_later_but_not_persisted',
    },
  },
  {
    name: 'returned_for_context_missing_requirements',
    queueInput: {
      submitted_source_url: 'https://example.com/context',
      source_domain: 'example.com',
      source_family: 'official',
      queue_status: 'held_for_manual_review',
      reviewer_action: 'hold_for_more_context',
      reviewer_role: 'reviewer',
      reviewer_id: 'rev-003',
      reviewer_notes: 'Need receipt details',
      reviewer_action_valid: true,
      status_transition_allowed: true,
      required_before_status_transition: [],
    },
    reviewerWorkflowResult: {
      reviewer_workflow_status: 'review_returned_for_more_context',
      reviewer_decision: 'hold_for_more_context',
      current_queue_status: 'held_for_manual_review',
      next_queue_status: 'held_for_manual_review',
      reviewer_action_valid: true,
      status_transition_allowed: true,
      required_before_status_transition: [],
    },
    expected: {
      audit_event_type: 'source_review_returned_for_context',
      audit_event_status: 'audit_missing_required_fields',
      missingField: 'required_before_status_transition',
    },
  },
  {
    name: 'duplicate_resolution_ready',
    queueInput: {
      submitted_source_url: 'https://example.com/dup',
      source_domain: 'example.com',
      source_family: 'official',
      queue_status: 'held_for_duplicate_review',
      reviewer_action: 'resolve_duplicate',
      reviewer_role: 'lead_reviewer',
      reviewer_id: 'lead-001',
      reviewer_notes: 'Mirror source confirmed',
      reviewer_action_valid: true,
      status_transition_allowed: true,
      duplicate_resolution: 'same_source_mirror',
    },
    reviewerWorkflowResult: {
      reviewer_workflow_status: 'review_approved_for_future_diagnostics',
      reviewer_decision: 'resolve_duplicate',
      current_queue_status: 'held_for_duplicate_review',
      next_queue_status: 'queued_for_future_diagnostics',
      reviewer_action_valid: true,
      status_transition_allowed: true,
      duplicate_resolution: 'same_source_mirror',
    },
    expected: {
      audit_event_type: 'source_duplicate_resolved',
      audit_event_status: 'audit_ready_later_but_not_persisted',
    },
  },
  {
    name: 'no_action_required',
    queueInput: {
      submitted_source_url: 'https://example.com/none',
      source_domain: 'example.com',
      source_family: 'official',
      queue_status: 'review_not_required',
      reviewer_action: 'no_review_action_required',
    },
    reviewerWorkflowResult: {
      reviewer_workflow_status: 'review_not_required',
      reviewer_decision: 'no_review_action_required',
      current_queue_status: 'review_not_required',
      next_queue_status: 'review_not_required',
      reviewer_action_valid: false,
      status_transition_allowed: false,
    },
    expected: {
      audit_event_type: 'source_review_no_action',
      audit_event_status: 'audit_no_action_required',
    },
  },
  {
    name: 'invalid_action_blocked',
    queueInput: {
      submitted_source_url: 'https://example.com/invalid',
      source_domain: 'example.com',
      source_family: 'official',
      queue_status: 'queued_for_future_diagnostics',
      reviewer_action: 'approve_for_future_diagnostics',
      reviewer_role: 'reviewer',
      reviewer_id: 'rev-004',
      reviewer_notes: 'Attempted invalid action',
      reviewer_confidence: 'medium',
      reviewer_action_valid: false,
      status_transition_allowed: true,
    },
    reviewerWorkflowResult: {
      reviewer_workflow_status: 'review_approved_for_future_diagnostics',
      reviewer_decision: 'approve_for_future_diagnostics',
      current_queue_status: 'queued_for_future_diagnostics',
      next_queue_status: 'queued_for_future_diagnostics',
      reviewer_action_valid: false,
      status_transition_allowed: true,
    },
    expected: {
      audit_event_type: 'source_review_approved',
      audit_event_status: 'audit_blocked_invalid_reviewer_action',
    },
  },
  {
    name: 'missing_notes_and_confidence',
    queueInput: {
      submitted_source_url: 'https://example.com/missing',
      source_domain: 'example.com',
      source_family: 'official',
      queue_status: 'queued_for_future_diagnostics',
      reviewer_action: 'approve_for_future_diagnostics',
      reviewer_role: 'reviewer',
      reviewer_id: 'rev-005',
      reviewer_notes: '',
      reviewer_confidence: '',
      reviewer_action_valid: true,
      status_transition_allowed: true,
    },
    reviewerWorkflowResult: {
      reviewer_workflow_status: 'review_approved_for_future_diagnostics',
      reviewer_decision: 'approve_for_future_diagnostics',
      current_queue_status: 'queued_for_future_diagnostics',
      next_queue_status: 'queued_for_future_diagnostics',
      reviewer_action_valid: true,
      status_transition_allowed: true,
    },
    expected: {
      audit_event_type: 'source_review_approved',
      audit_event_status: 'audit_missing_required_fields',
      missingField: 'reviewer_notes',
    },
  },
  {
    name: 'unknown_event_fallback',
    queueInput: {
      submitted_source_url: 'https://example.com/unknown',
      source_domain: 'example.com',
      source_family: 'unknown',
      queue_status: 'unknown_queue_state',
      reviewer_action: 'unexpected_action',
      reviewer_action_valid: false,
      status_transition_allowed: false,
    },
    reviewerWorkflowResult: {
      reviewer_workflow_status: 'unknown_review_state',
      reviewer_decision: 'unknown_review_decision',
      current_queue_status: 'unknown_queue_state',
      next_queue_status: 'unknown_queue_state',
      reviewer_action_valid: false,
      status_transition_allowed: false,
    },
    expected: {
      audit_event_type: 'source_review_unknown_event',
      audit_event_status: 'audit_unknown_state',
    },
  },
];

for (const testCase of cases) {
  const resultOne = buildShelfProofReviewerAuditTrailEventForContract(
    testCase.queueInput,
    testCase.reviewerWorkflowResult,
    baseContext,
  );
  const resultTwo = buildShelfProofReviewerAuditTrailEventForContract(
    testCase.queueInput,
    testCase.reviewerWorkflowResult,
    baseContext,
  );

  assert.deepEqual(resultOne, resultTwo, `${testCase.name}: helper must be deterministic for same input`);

  assert.equal(resultOne.schema_version, 1, `${testCase.name}: schema version should stay stable`);
  assert.equal(resultOne.audit_event_type, testCase.expected.audit_event_type, `${testCase.name}: audit event type mismatch`);
  assert.equal(resultOne.audit_event_status, testCase.expected.audit_event_status, `${testCase.name}: audit event status mismatch`);
  assert.equal(resultOne.audit_event_persisted, false, `${testCase.name}: audit persistence must remain disabled`);
  assert.equal(resultOne.safe_for_public_output, false, `${testCase.name}: public output guard must stay false`);
  assert.equal(resultOne.would_persist_audit_event, false, `${testCase.name}: persistence side effect must stay false`);
  assert.equal(resultOne.would_return_public_cards, false, `${testCase.name}: public output side effect must stay false`);
  assert.equal(resultOne.would_write_database, false, `${testCase.name}: database side effect must stay false`);
  assert.equal(resultOne.would_call_ai, false, `${testCase.name}: ai side effect must stay false`);
  assert.equal(resultOne.would_call_api, false, `${testCase.name}: api side effect must stay false`);
  assert.equal(resultOne.would_fetch, false, `${testCase.name}: network side effect must stay false`);
  assert.equal(resultOne.would_set_cookies, false, `${testCase.name}: cookie side effect must stay false`);
  assert.equal(resultOne.would_write_cache, false, `${testCase.name}: cache side effect must stay false`);

  assert.equal(resultOne.diagnostics.no_network_called, true, `${testCase.name}: network guard must stay true`);
  assert.equal(resultOne.diagnostics.no_api_called, true, `${testCase.name}: api guard must stay true`);
  assert.equal(resultOne.diagnostics.no_ai_called, true, `${testCase.name}: ai guard must stay true`);
  assert.equal(resultOne.diagnostics.no_database_write, true, `${testCase.name}: database guard must stay true`);
  assert.equal(resultOne.diagnostics.no_audit_persist_attempted, true, `${testCase.name}: audit persistence guard must stay true`);
  assert.equal(resultOne.diagnostics.no_public_cards_returned, true, `${testCase.name}: public output guard must stay true`);

  assert.ok(Array.isArray(resultOne.immutable_event_fields), `${testCase.name}: immutable fields should be an array`);
  assert.ok(Array.isArray(resultOne.missing_audit_fields), `${testCase.name}: missing fields should be an array`);
  assert.ok(Array.isArray(resultOne.audit_reasons), `${testCase.name}: audit reasons should be an array`);

  if (testCase.expected.missingField) {
    assert.ok(
      resultOne.missing_audit_fields.includes(testCase.expected.missingField),
      `${testCase.name}: expected missing field ${testCase.expected.missingField}`,
    );
  }
}

console.log('PASS - reviewer audit trail contract passed all assertions.');
