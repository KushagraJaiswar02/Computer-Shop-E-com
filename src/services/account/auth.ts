import { api, ApiError, resetCsrf } from '../api';
import type { AuthService, AccountUser } from './contracts';
import { solveChallenge } from './proofOfWork';

export const authService: AuthService = {
  async register({ name, email, password }) {
    const { user } = await api<{ user: AccountUser }>('/api/auth/register', 'POST', { name, email, password });
    return user;
  },
  async login({ email, password, code }) {
    // The server asks for verification only after suspicious activity; answer it without bothering the person.
    let challenge: { token: string; solution: string } | undefined;
    for (let round = 0; ; round++) {
      try {
        const { user, csrfToken } = await api<{ user: AccountUser; csrfToken: string }>('/api/auth/login', 'POST',
          { email, password, ...(code && { code }), ...(challenge && { challenge }) });
        resetCsrf(csrfToken);
        return user;
      } catch (error) {
        const issued = error instanceof ApiError && error.status === 403
          ? (error.data as { challenge?: { token: string; difficulty: number } } | undefined)?.challenge : undefined;
        if (!issued || round === 2) throw error;
        challenge = { token: issued.token, solution: await solveChallenge(issued.token, issued.difficulty) };
      }
    }
  },
  async getCurrentUser() {
    try { return (await api<{ user: AccountUser }>('/api/auth/me')).user; }
    catch (error) { if (error instanceof ApiError && error.status === 401) return null; throw error; }
  },
  async logout() {
    await api<void>('/api/auth/logout', 'POST');
    resetCsrf();
  },
  async changePassword({ currentPassword, newPassword }) {
    await api<void>('/api/auth/change-password', 'PATCH', { currentPassword, newPassword });
    resetCsrf();
  },
};
