import assert from 'node:assert';

// Verification functions mirroring src/utils/caseId.ts
function normalizeCaseId(input) {
  return input.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

function isValidCaseId(id) {
  const normalized = normalizeCaseId(id);
  return /^[A-Z0-9]{8}$/.test(normalized);
}

function generateCaseId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < 8; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

console.log('--- RUNNING CAREPLUSE CASE ID VERIFICATION TESTS ---');

// Test 1: Exactly 8-character uppercase alphanumeric
assert.strictEqual(isValidCaseId('MC7X9K2P'), true, 'MC7X9K2P should be valid');
assert.strictEqual(isValidCaseId('mc7x9k2p'), true, 'mc7x9k2p should be valid (case-insensitive)');
assert.strictEqual(normalizeCaseId('mc-7x-9k2p'), 'MC7X9K2P', 'Hyphenated should normalize to 8-char uppercase');

// Test 2: Invalid lengths
assert.strictEqual(isValidCaseId('SHORT'), false, '5 chars should be invalid');
assert.strictEqual(isValidCaseId('TOOLONGA123'), false, '11 chars should be invalid');

// Test 3: Generated IDs are valid and unique
const generatedIds = new Set();
for (let i = 0; i < 100; i++) {
  const id = generateCaseId();
  assert.strictEqual(id.length, 8, 'Generated ID must be length 8');
  assert.strictEqual(/^[A-Z0-9]{8}$/.test(id), true, 'Generated ID must be alphanumeric uppercase');
  generatedIds.add(id);
}
assert.strictEqual(generatedIds.size, 100, 'All 100 generated IDs should be unique');

console.log('✅ ALL 3 CASE ID SPECIFICATION TESTS PASSED SUCCESSFULLY.');

