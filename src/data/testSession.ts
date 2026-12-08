import { getInitialState } from '../utils/domain.ts';

export const TEST_SESSION_KEY = 'app_futsal_test_session_v1';

const TEST_SALT = 'na-quadra-futsal-test-v2';

export async function acceptsTestPassword(password: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(TEST_SALT), iterations: 100_000 },
    key,
    256
  );
  return Array.from(new Uint8Array(bits), byte => byte.toString(16).padStart(2, '0')).join('') ===
    'c01a56e62d6a037e95c80340eb900e2ed038d4cfb42223f92d2e47b8ea40f416';
}

export function newTestDay() {
  const state = getInitialState();
  const arrivedAt = Date.now();
  const presentPlayers = Object.values(state.players).map(({ id, name }) => ({ id, name, arrivedAt }));
  return { ...state, dayActive: true, dayId: 'test-' + crypto.randomUUID(), presentPlayers, dayAttendees: presentPlayers };
}
