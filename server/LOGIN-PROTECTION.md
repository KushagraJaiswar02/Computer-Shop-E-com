# Login protection

## Thresholds

Windows are fixed 15-minute periods. "Failure" means a rejected email and password; a busy server or a throttled request is not counted.

| Control | Scope | Value | Effect |
|---|---|---|---|
| Network limit | IPv4 address or IPv6 /64, all requests | 30 per window | 429 |
| Network suspicion | Failures from one network, all accounts | more than 10 | Challenge required |
| Account ceiling | Failures for one email, all networks | more than 50 | Challenge required from unrecognised devices |
| Source limit | Email plus device, or email plus network | 10 per window | 429 |
| Source limit under attack | Unrecognised source once over the ceiling | 3 per window | 429 |
| Progressive delay | Email plus source | 5 free attempts, then 2, 4, 8 ... up to 900 seconds | 429 with `Retry-After` |
| Delay reset | | A successful login, or one hour idle | |
| Challenge | SHA-256 proof of work | 16 bits, plus 1 per further 50 account failures, maximum 19 | 403 with `challenge` |
| Challenge lifetime | Signed, bound to the email, single use | 5 minutes | |
| Recognised device | Signed HttpOnly cookie set by a successful login, per account | 90 days | Own source budget; exempt from challenges |

Counters live in MongoDB (`loginFailures`, `loginThrottles`, `loginChallenges`, `authRateLimits`) and are updated atomically, so all instances sharing the database and `SESSION_SECRET` enforce one set of limits. Stored keys are keyed digests, not email addresses. The first time a threshold is crossed, `login_verification_required` is logged with a digest of the address.

## Rationale

- There is no account lock. Knowing an email address lets a stranger make new devices solve a challenge, not shut the owner out.
- A device that has signed in before is untouched by other people's failures, including on the same network.
- Limits are applied to email addresses whether or not an account exists, and login errors are identical.
- Attempts are counted before the password is checked, so parallel requests cannot pass a threshold together.

## Trade-offs

- **There is no hard cap on total guesses per account.** Past 50, each unrecognised network gets 3 guesses per window and must solve a challenge for each. A large botnet can therefore make more than the previous ceiling of 100 guesses. A hard cap and "a stranger cannot lock the owner out" cannot both be had without a second factor or emailed recovery. To prefer the cap, refuse unrecognised devices above 50 instead of challenging them.
- **Proof of work is not a CAPTCHA.** It does not show that a person is present, and it is cheap for specialised hardware. It raises the cost of simple scripts. Replace `solved` and the browser solver with a CAPTCHA service when the owner has keys for one.
- A person on a new or cleared browser during an attack waits for one challenge (about 0.3 to 7 seconds measured on a 4-core test machine at the hardest setting; slower on phones) and has 3 tries per window.
- Shared networks share the 30-request limit, and a verified sign-in uses two requests.
- A password change, suspension or reactivation revokes every recognised device for that account. There is no screen to revoke a single device. The cookie never signs anyone in; it only gives its holder a separate 10-attempt budget.
- Device cookies are signed, not looked up, so no token is stored or needs hashing on the server.
- Signing in needs HTTPS (or localhost) when a challenge is issued.

## Administrator two-step verification

- Time-based one-time codes (RFC 6238, 30 seconds, one step of clock difference allowed). Secrets are AES-256-GCM encrypted; the ten recovery codes are stored as keyed hashes.
- A code or recovery code works once, including under concurrent requests. A wrong code counts like a wrong password, so the limits above apply to guessing it. A recognised device never skips it.
- Enrolment needs the current password, ends every other session for the account and renews the current one.
- In production every `/api/admin` route refuses an administrator who has not enrolled. Elsewhere enrolment is not enforced.
- Enrolment is self-service: whoever first signs in with an unenrolled administrator's password can attach their own authenticator. Enrol each administrator immediately after creating the account.
- Lost phone and codes: `reset:admin-mfa` (see `docs/DEPLOYMENT.md`).

## Still required

- No staff unlock. Customers and administrators have separate emailed recovery; see `docs/DEPLOYMENT.md`.
- Registration still answers 409 for an email that already has an account. Login does not reveal this, but registration does. Closing it needs email verification, so that both cases can give the same answer.
- Passwords need only 8 characters, with no breached-password check.

Tests: `server/test/login-protection.test.mjs`.
