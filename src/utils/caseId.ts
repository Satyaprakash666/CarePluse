/**
 * CarePluse - Case Identifier Management Utility
 * Requirement C:
 * - 8-character alphanumeric case ID
 * - Case-insensitive in UI and user input
 * - Stored and managed in uppercase in DB and application logic
 * - Validation and uniqueness constraints
 */

export function normalizeCaseId(input: string): string {
  // Remove non-alphanumeric characters, convert to uppercase
  return input.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

export function isValidCaseId(id: string): boolean {
  const normalized = normalizeCaseId(id);
  return /^[A-Z0-9]{8}$/.test(normalized);
}

export function generateCaseId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // exclude ambiguous chars like 0/O, 1/I
  let result = '';
  for (let i = 0; i < 8; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export function formatCaseDisplay(id: string): string {
  const normalized = normalizeCaseId(id);
  if (normalized.length === 8) {
    // Optional display format: first 4 - last 4 or simple 8-char
    return normalized;
  }
  return id.toUpperCase();
}

