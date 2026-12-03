import { api, ApiError, resetCsrf } from '../api';
import type { AuthService, AccountUser } from './contracts';

export const authService: AuthService = {
  async register({ name, email, password }) {
    const { user } = await api<{ user: AccountUser }>('/api/auth/register', 'POST', { name, email, password });
    return user;
  },
  async login({ email, password }) {
    const { user, csrfToken } = await api<{ user: AccountUser; csrfToken: string }>('/api/auth/login', 'POST', { email, password });
    resetCsrf(csrfToken);
    return user;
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
