import { getInitialState } from '../utils/domain.ts';

export const TEST_SESSION_KEY = 'app_futsal_test_session_v1';

export async function acceptsTestPassword(password: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(password));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') ===
    '289160db0d9f39f9ae1754c4ec9c16f90b50e32e09c5fb5481ae642b3d3d1a36';
}

export function newTestDay() {
  const state = getInitialState();
  const arrivedAt = Date.now();
  const presentPlayers = Object.values(state.players).map(({ id, name }) => ({ id, name, arrivedAt }));
  return { ...state, dayActive: true, dayId: 'test-' + crypto.randomUUID(), presentPlayers, dayAttendees: presentPlayers };
}
