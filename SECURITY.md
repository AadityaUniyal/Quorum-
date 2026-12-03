# Security

## Reporting a vulnerability

Please do not open a public issue. Report it privately through
[GitHub security advisories](https://github.com/AadityaUniyal/Quorum-/security/advisories/new) with a description,
steps to reproduce, and the impact you expect. This is a portfolio project maintained by one person, so there is no
guaranteed response time, but reports are read and fixed.

Please test only against your own account or a local instance, and do not access other users' data.

## What is in place

Each item below exists in the code; the ones marked *tested* have regression tests in `backend/tests`.

* **Tenant isolation** (*tested*): deny by default. Documents, search, Ask (RAG), analytics, alerts, FinOps, the
  activity feed and the vendor-memory agent only see the caller's own documents or their organization's.
* **Admin role** (*tested*): in production only the emails in `ADMIN_EMAILS` become admin; there is no
  "first sign-up wins". Admin endpoints live under `/api/admin` and return 403 to everyone else.
* **Passwords and sessions:** bcrypt hashes, a zxcvbn strength check, short-lived access tokens with refresh
  rotation, `token_version` revocation on password change, httpOnly cookies (`Secure` in production), optional TOTP 2FA.
* **Secrets:** the app refuses to start in production with the development JWT secret. No secrets are committed;
  production values live in the hosting provider's environment settings.
* **Uploads:** file type checked by magic bytes, 10 MB limit, de-duplicated by content hash.
* **Outbound requests (SSRF):** webhook and crawler URLs are resolved first and refused if they point at private,
  loopback, link-local (including cloud metadata) or reserved addresses. Webhook payloads are signed with
  HMAC-SHA256 (`X-Quorum-Signature-256`).
* **Concurrent review:** a review lock per document, acquired and released atomically.
* **Tamper evidence:** each verification is sealed with a SHA-256 Merkle root over its field set.
* **HTTP headers:** `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`,
  and HSTS in production. Rate limits on sign-in, sign-up, password and admin endpoints.
* **AI keys:** model API keys are read from the environment only; the admin AI status endpoint reports whether a
  provider is configured, never the key.

## Known gaps

* Access tokens are also kept in `localStorage` (alongside the httpOnly cookies), so an XSS bug could read them.
* No Content-Security-Policy header yet.
* Upload and Ask (RAG) have no per-user rate limit yet; AI provider calls are protected only by the response cache
  and the providers' own quotas.
* Refresh-token reuse detection is not implemented, and TOTP secrets are stored unencrypted.
* Without Redis, rate limits and token revocation are per process (fine for the single free-tier instance).
* No third-party audit or compliance certification (SOC 2, ISO 27001, HIPAA) is claimed.
