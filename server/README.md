# Computer Shop API

This Node.js 22.18+ API uses MongoDB for accounts, sessions and request quotas. Run `pnpm install` from the repository root. For local development, copy `server/.env.example` to `server/.env` and use the included command to generate an independent 32-byte hex session secret.

```sh
pnpm --filter @compshop/server build
pnpm --filter @compshop/server start
```

## Browser integration

Use `credentials: 'include'` on requests and `Content-Type: application/json` for JSON bodies. The browser supplies the Origin header on unsafe requests.

| Method and path | Input | Success |
| --- | --- | --- |
| POST /api/auth/csrf | Empty body or `{}`, header `X-CSRF-Bootstrap: 1` | 200, `{ csrfToken }` and session cookie |
| POST /api/auth/register | `{ name, email, password }` | 201, `{ user }`. Login separately. |
| POST /api/auth/login | `{ email, password }` | 200, `{ user, csrfToken }` and replacement session cookie |
| GET /api/auth/me | Session cookie | 200, `{ user }`, or 401 |
| POST /api/auth/logout | Empty body or `{}` | 204, cookie cleared |
| PATCH /api/auth/change-password | `{ currentPassword, newPassword }` | 204, all earlier logins revoked |
| GET /health | None | 200 when connected, 503 when disconnected |

Bootstrap before registration or login. Keep the CSRF token in memory and send it in `X-CSRF-Token` on every subsequent POST or PATCH except bootstrap. Bootstrap can retrieve a session's token after a page reload. Login replaces the token and cookie. Use `/me` to restore the public user. After logout or a password change, discard the token and bootstrap again before signing in.

Public users contain only `id`, `name`, `email`, `role`, `isActive` and `emailVerified`. Registration trims names (2–80 characters), normalizes email, and accepts passwords of 15–128 characters. Unexpected fields and invalid inputs return 400. Duplicate registration returns 409. Incorrect passwords, unknown emails and inactive accounts receive the same login failure (401). Origin, CSRF, insecure production transport and incorrect current-password failures return 403. Quota exhaustion returns 429 with Retry-After in seconds. Error bodies use `{ error }`.

## Sessions and writes

The default idle timeout is eight hours. Activity renews the browser cookie and MongoDB expiry together. There is no absolute lifetime cap. Sessions carry a CSRF token and, after login, a user ID and keyed credential tag. Protected requests check the current account and tag. Password changes atomically compare the previous hash before replacing it. The new hash invalidates all old tags immediately. Cleanup removes sessions for the superseded credential. A stale record written after cleanup cannot authorize another request.

Passwords use Argon2id with 64 MiB memory, three iterations and one lane. Controllers use validated account-service operations and explicit public-field allowlists. Keep that boundary for future endpoints. MongoDB collection validation also covers bulk writes. When upgrading an existing database, review its existing records separately.

MongoDB-backed fixed-window quotas allow 30 login attempts per client IP and 10 per normalized email per 15 minutes, five registrations per IP per hour, 60 CSRF bootstraps per IP per five minutes, and 10 password changes per user per 15 minutes. Both successful and failed attempts consume quota. Counter keys are keyed digests.

## Deployment

Set NODE_ENV explicitly. Deploy with `NODE_ENV=production`, an independently generated SESSION_SECRET from a secret manager, a MONGODB_URI naming the intended database, and comma-separated HTTPS FRONTEND_ORIGINS. PORT defaults to 3001. The database principal needs collection creation, collMod, index management and application read/write access.

Terminate TLS at a trusted reverse proxy, restrict direct API ingress to it and overwrite forwarded headers. Set TRUST_PROXY to that proxy's IP or dedicated CIDR. Production authentication requires Express to see HTTPS. Remote production MongoDB connections require verified TLS. The local test exception requires directConnection=true and a literal loopback IP. Keep certificate verification enabled.

Production uses a host-only `__Host-compshop.sid` cookie with Secure, HttpOnly and Path=/. SameSite defaults to Lax. A cross-site frontend requires SameSite=None, HTTPS and browser support for third-party cookies. Origin and session-bound CSRF checks apply independently of CORS.

Keep DEBUG, NODE_DEBUG and MongoDB command logging disabled. Redact Cookie, Set-Cookie, CSRF headers, authorization data and request/response bodies in proxy and telemetry logs. Secret rotation invalidates existing sessions. Configure edge request limits and size Argon2 capacity for the deployment.

## Verification

```sh
pnpm --filter @compshop/server typecheck
pnpm --filter @compshop/server test
```

For CI and release verification, set MONGODB_TEST_PORT to a local MongoDB test instance and run `pnpm --filter @compshop/server test:live`. This command requires the port. Integration tests use unique loopback databases and register cleanup before setup. The ordinary test command supports unit-only verification when a database is unavailable.
