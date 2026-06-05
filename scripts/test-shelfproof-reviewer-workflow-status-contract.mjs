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

const plannerBlock = source.slice(startIndex, endIndex);
const helperName = 'function planShelfProofReviewerWorkflowStatusForContract';
const helperStart = plannerBlock.indexOf(helperName);
assert.ok(helperStart >= 0, 'reviewer workflow helper missing');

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
  assert.ok(!token.test(helperSource), `unexpected side-effect token in reviewer helper: ${token}`);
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

const planShelfProofReviewerWorkflowStatusForContract = sandbox.planShelfProofReviewerWorkflowStatusForContract;
assert.equal(typeof planShelfProofReviewerWorkflowStatusForContract, 'function', 'reviewer workflow helper should be defined');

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
    name: 'approved_future_diagnostics',
    queueInput: {
      submitted_source_url: 'https://example.com/deals',
      source_domain: 'example.com',
      source_family: 'official',
      queue_status: 'queued_for_future_diagnostics',
      queue_decision: 'enqueue_future_diagnostics',
      queue_eligible: true,
      queue_reasons: ['future diagnostics'],
      required_reviewer_actions: ['approve_for_future_diagnostics'],
      audit_events_to_record_later: ['queue-entry'],
      reviewer_role: 'reviewer',
      reviewer_action: 'approve_for_future_diagnostics',
      reviewer_notes: 'Approved for future diagnostics',
      requested_status_transition: 'approve_for_future_diagnostics',
      reviewer_confidence: 'high',
    },
    moderationResult: {
      queue_status: 'queued_for_future_diagnostics',
      queue_eligible: true,
      should_enqueue_for_future_diagnostics: true,
    },
    manualConfirmationResult: {
      source_url: 'https://example.com/deals',
      source_domain: 'example.com',
      source_family: 'official',
    },
    expected: {
      reviewer_workflow_status: 'review_approved_for_future_diagnostics',
      reviewer_decision: 'approve_for_future_diagnostics',
      status_transition_allowed: true,
      next_queue_status: 'queued_for_future_diagnostics',
      reviewer_action_valid: true,
    },
  },
  {
    name: 'manual_review_pending',
    queueInput: {
      submitted_source_url: 'https://store.example.com/weekly',
      source_domain: 'store.example.com',
      source_family: 'official',
      queue_status: 'held_for_manual_review',
      queue_decision: 'hold_manual_review',
      queue_eligible: false,
      hold_reasons: ['manual review'],
      reviewer_role: 'reviewer',
      reviewer_action: 'hold_for_more_context',
      reviewer_notes: 'Need more context from source operator',
      requested_status_transition: 'hold_for_more_context',
    },
    moderationResult: {
      queue_status: 'held_for_manual_review',
      should_hold_for_manual_review: true,
    },
    manualConfirmationResult: {
      source_url: 'https://store.example.com/weekly',
      source_domain: 'store.example.com',
      source_family: 'official',
    },
    expected: {
      reviewer_workflow_status: 'review_returned_for_more_context',
      reviewer_decision: 'hold_for_more_context',
      status_transition_allowed: true,
      next_queue_status: 'held_for_manual_review',
    },
  },
  {
    name: 'duplicate_resolution_pending',
    queueInput: {
      submitted_source_url: 'https://duplicate.example.com/deals',
      source_domain: 'duplicate.example.com',
      source_family: 'official',
      queue_status: 'held_for_duplicate_review',
      queue_decision: 'hold_duplicate_review',
      duplicate_resolution: 'same source mirror',
      reviewer_role: 'lead_reviewer',
      reviewer_action: 'resolve_duplicate',
      reviewer_notes: 'Mirror confirmed',
      requested_status_transition: 'resolve_duplicate',
    },
    moderationResult: {
      queue_status: 'held_for_duplicate_review',
      should_hold_for_duplicate_review: true,
    },
    manualConfirmationResult: {
      source_url: 'https://duplicate.example.com/deals',
      source_domain: 'duplicate.example.com',
      source_family: 'official',
    },
    expected: {
      reviewer_workflow_status: 'review_approved_for_future_diagnostics',
      reviewer_decision: 'resolve_duplicate',
      status_transition_allowed: true,
      next_queue_status: 'queued_for_future_diagnostics',
      duplicate_resolution_required: true,
    },
  },
  {
    name: 'escalation_pending',
    queueInput: {
      submitted_source_url: 'https://suspicious.example.com/deals',
      source_domain: 'suspicious.example.com',
      source_family: 'unverified',
      queue_status: 'escalated_for_reviewer_attention',
      queue_decision: 'escalate_reviewer_attention',
      escalation_reasons: ['suspicious metadata'],
      reviewer_role: 'moderator',
      reviewer_action: 'escalate_to_reviewer',
      reviewer_notes: 'Escalate to senior reviewer',
      requested_status_transition: 'escalate_to_reviewer',
    },
    moderationResult: {
      queue_status: 'escalated_for_reviewer_attention',
      should_escalate_reviewer_attention: true,
    },
    manualConfirmationResult: {
      source_url: 'https://suspicious.example.com/deals',
      source_domain: 'suspicious.example.com',
      source_family: 'unverified',
    },
    expected: {
      reviewer_workflow_status: 'reviewer_escalation_pending',
      reviewer_decision: 'escalate_to_reviewer',
      status_transition_allowed: true,
      next_queue_status: 'escalated_for_reviewer_attention',
      escalation_required: true,
    },
  },
  {
    name: 'unknown_state_fallback',
    queueInput: {
      submitted_source_url: 'https://unknown.example.com/deals',
      source_domain: 'unknown.example.com',
      source_family: 'unknown',
      queue_status: 'unknown_queue_state',
      queue_decision: 'no_queue_action',
      reviewer_role: 'guest',
      reviewer_action: 'approve_for_future_diagnostics',
      reviewer_notes: '',
      requested_status_transition: 'approve_for_future_diagnostics',
    },
    moderationResult: {
      queue_status: 'unknown_queue_state',
    },
    manualConfirmationResult: {
      source_url: 'https://unknown.example.com/deals',
      source_domain: 'unknown.example.com',
      source_family: 'unknown',
    },
    expected: {
      reviewer_workflow_status: 'unknown_review_state',
      reviewer_decision: 'unknown_review_decision',
      status_transition_allowed: false,
      next_queue_status: 'unknown_queue_state',
      reviewer_action_valid: false,
    },
  },
];

for (const testCase of cases) {
  const result = planShelfProofReviewerWorkflowStatusForContract(
    testCase.queueInput,
    testCase.moderationResult,
    testCase.manualConfirmationResult,
    baseContext,
  );

  assert.equal(result.schema_version, 1, `${testCase.name}: schema version should stay stable`);
  assert.equal(result.submitted_source_url, testCase.queueInput.submitted_source_url, `${testCase.name}: submitted url mismatch`);
  assert.equal(result.source_domain, testCase.queueInput.source_domain, `${testCase.name}: source domain mismatch`);
  assert.equal(result.reviewer_workflow_status, testCase.expected.reviewer_workflow_status, `${testCase.name}: reviewer workflow status mismatch`);
  assert.equal(result.reviewer_decision, testCase.expected.reviewer_decision, `${testCase.name}: reviewer decision mismatch`);
  assert.equal(result.status_transition_allowed, testCase.expected.status_transition_allowed, `${testCase.name}: status transition gate mismatch`);
  assert.equal(result.next_queue_status, testCase.expected.next_queue_status, `${testCase.name}: next queue status mismatch`);
  assert.equal(result.no_review_persist_attempted, true, `${testCase.name}: review persistence guard must stay false`);
  assert.equal(result.safe_for_public_output, false, `${testCase.name}: public output guard must stay false`);
  assert.equal(result.would_persist_review_action, false, `${testCase.name}: persistence side effect must stay false`);
  assert.equal(result.would_return_public_cards, false, `${testCase.name}: public output side effect must stay false`);
  assert.equal(result.would_write_database, false, `${testCase.name}: database side effect must stay false`);
  assert.equal(result.would_call_ai, false, `${testCase.name}: AI side effect must stay false`);
  assert.equal(result.would_call_api, false, `${testCase.name}: API side effect must stay false`);
  assert.equal(result.would_fetch, false, `${testCase.name}: network side effect must stay false`);
  assert.equal(result.would_set_cookies, false, `${testCase.name}: cookie side effect must stay false`);
  assert.equal(result.would_write_cache, false, `${testCase.name}: cache side effect must stay false`);
  assert.equal(result.diagnostics.no_network_called, true, `${testCase.name}: network guard must stay true`);
  assert.equal(result.diagnostics.no_api_called, true, `${testCase.name}: api guard must stay true`);
  assert.equal(result.diagnostics.no_ai_called, true, `${testCase.name}: ai guard must stay true`);
  assert.equal(result.diagnostics.no_database_write, true, `${testCase.name}: database guard must stay true`);
  assert.equal(result.diagnostics.no_public_cards_returned, true, `${testCase.name}: public output guard must stay true`);
  assert.ok(Array.isArray(result.allowed_reviewer_actions), `${testCase.name}: allowed reviewer actions should be an array`);
  assert.ok(Array.isArray(result.audit_events_to_record_later), `${testCase.name}: audit events should be an array`);
  assert.ok(Array.isArray(result.required_before_status_transition), `${testCase.name}: required-before transitions should be an array`);

  if ('reviewer_action_valid' in testCase.expected) {
    assert.equal(result.reviewer_action_valid, testCase.expected.reviewer_action_valid, `${testCase.name}: reviewer action validity mismatch`);
  }

  if ('duplicate_resolution_required' in testCase.expected) {
    assert.equal(result.duplicate_resolution_required, testCase.expected.duplicate_resolution_required, `${testCase.name}: duplicate resolution gate mismatch`);
  }

  if ('escalation_required' in testCase.expected) {
    assert.equal(result.escalation_required, testCase.expected.escalation_required, `${testCase.name}: escalation gate mismatch`);
  }
}

console.log('PASS — reviewer workflow/status contract passed all assertions.');
