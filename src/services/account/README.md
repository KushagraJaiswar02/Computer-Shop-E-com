# Storefront accounts

The authentication adapter in auth.ts talks to the Express API through the same origin. Vite proxies /api during development. In production Caddy forwards /api to Express and serves the storefront. The browser manages the HttpOnly session cookie.

The shared API client sends JSON when a body is present, accepts empty responses, and distinguishes network errors from HTTP errors. Before a write it obtains a session-bound token from POST /api/auth/csrf with X-CSRF-Bootstrap: 1. It holds the token in memory, sends it in X-CSRF-Token, and adopts the replacement returned by login. A rejected token invalidates the cache and prompts a session check. The user explicitly resubmits the form after checking the result.

Registration sends name, email and password and returns the customer to sign-in. Confirmation fields stay in the form. GET /api/auth/me restores the public profile and role. A password change ends the session. Profile name and email are read-only until the backend provides profile editing. Authentication is shared between tabs by cookie; a BroadcastChannel message prompts other tabs to verify with the server.

Orders, product requests, addresses, card display references, wishlists and admin catalogue editing still use their existing browser-local adapters. They use the current verified user ID to scope local records. Legacy mock user/password rows and the old mock session marker are dropped when the old account store is read. Fixture identities cannot sign in. Admin routes require the role returned by the server. Client checks control presentation; backend endpoints enforce authorization.

For browser verification, set MONGODB_TEST_PORT to the primary port of a local test replica set and run `pnpm test:auth:browser`. Use CHROMIUM_PATH for an existing Chrome/Chromium executable, or install the browser for the project's playwright-core version. The test starts Vite and Express on loopback, uses a new database and closes both servers and the browser after the run.

Customer carts use the authenticated /api/cart service. Legacy basket cart lines are ignored.
