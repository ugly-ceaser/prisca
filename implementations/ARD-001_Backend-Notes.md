# ARD-001 backend: contract, setup and provider findings

Companion to the [implementation plan](ARD-001_Implementation-Plan.md). Checked against Amplify Gen 3 local image 1.2.1 and `@aws-amplifygen3/auth-js` 1.0.0 on 2026-12-21.

## Decisions

| Topic | Decision |
|---|---|
| Email verification | Off (ARD section 18). Sign-up therefore answers `USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL` for a registered address, an accepted exception to AUTH-012. Sign-in and recovery stay neutral. |
| Admins | Rows in `public.admins`, added only by direct database access. |
| Purge trigger | Hourly EventBridge rule calling a protected route. Amplify Gen 3 has no scheduler. |
| Google | Ready to switch on, not active: no OAuth credentials yet. |
| Sections 3-7 of the ARD | Where they conflict with section 18 (deletion, Google, profile fields), section 18 wins. |

## API contract for the frontend

Send requests from the app's own pages. Replies are JSON, are never cached, and carry `X-Request-Id`.

| Request | Body | Success |
|---|---|---|
| `GET /api/me` | | `200 { email, emailVerified, profile }` |
| `PATCH /api/me` | any of the fields below | `200`, same shape |
| `PUT /api/me/photo` | the image file itself, not a form | `200 { photoUrl }` |
| `DELETE /api/me/photo` | | `200 { photoUrl: null }` |
| `GET /api/me/photo` | | `200` WebP; use `profile.photoUrl` |
| `POST /api/me/deletion` | `{ "confirm": true }` | `202 { state: "pending_deletion", purgeAt }` |
| `DELETE /api/me/deletion` | | `200 { state: "active", purgeAt: null }` |
| `PUT /api/admin/members/{id}/suspension` | `{ "suspended": true, "reasonCode": "spam" }` | `200 { state, purgeAt }`, admins only |

Profile fields: `displayName` (1-48 characters, can't be cleared), `pronouns` (40), `preferredLanguage` (`en`, `en-NG`, `nsi`), `city` (80), `region` (80), `countryCode` (`NG`). Send `null` to clear an optional one. `src/lib/profile.ts` exports the same check for use in the form. `displayName` is `null` until the member sets it.

| Status | `error` | Meaning |
|---|---|---|
| 400 | `invalid_profile` | `fields` lists the ones refused; an unknown field is refused too |
| 400 | `invalid_photo`, `invalid_request` | |
| 401 | `unauthenticated` | Signed out, expired or revoked: ask to sign in |
| 403 | `account_pending_deletion` | `purgeAt` included: show the cancel action |
| 403 | `account_suspended` | Show the neutral notice and the support contact |
| 403 | `forbidden`, `cross_site_request` | |
| 404, 409 | `not_found`, `conflict` | 409: the account changed meanwhile, so load it again |
| 413 | `photo_too_large` | Over 5 MB |
| 503 | `unavailable` | Try again; don't treat it as signed out |

**The browser client must be created with `{ auth: { sessionStore: "cookie" } }`.** Otherwise a deployed app keeps the session in `localStorage` and every call above answers 401. Local development works either way, so this only shows once deployed.

Requesting deletion ends every session, that browser's included. Show `purgeAt` from the reply; to cancel, the member signs in again.

## Provider findings

- **One account per email address.** Linking is off, so a Google sign-in whose email already has a password account is refused instead of creating a second account. The Google screen needs a message for it. With verification off, someone can also register an address they don't own and block its owner's Google sign-in.
- **The reset link carries its token in the URL** (`/account/reset?token=...`, 1 hour, single use). The page should remove it from the address bar on load. A completed reset ends all sessions.
- **Sessions** last 7 days and are checked with the provider on every request, so revocation is immediate. A 15-minute JWT is never accepted by our API.
- **Auth email**: at most 100 a day per AWS account until the app has its own SMTP server (`platform.customEmail.smtp`). Set this up before launch.
- **Built-in rate limits**, per IP and minute, on deployed backends only: 600 sign-ins or sign-ups, 100 on endpoints that send email; 5 emails per address.

## How the backend protects accounts

- Identity tables have no grants for signed-in users, so the Data API can't be used to get around the state checks.
- Every protected route starts with `requireActiveMember` (`src/server/session.ts`). New ones must too.
- Suspension and deletion are stored separately. A suspended account still purges on its date.
- Uploads are decoded and redrawn, which removes metadata such as GPS location.
- An automated abuse control calls `suspendMember(id, { source: "automated", actorId: null }, reasonCode, requestId)`. None exists yet.
- Audit events hold ids and codes only, and remain after a purge. **Open before production:** how long to keep them, and whether any legal hold is needed. There is no hold mechanism.

## Setup for each environment

These create billable AWS resources or change live settings. None has been run. The hackathon plan keeps the app unpublished until submission, so settle that before step 1.

1. `aws login`, then deploy to preview once to get its URL and backend.
2. Generate a secret (`openssl rand -hex 32`) and store it: `printf %s "$SECRET" | aws amplifygen3 var set PURGE_SECRET --secret --env preview`
3. Create the stack from `infra/identity.yaml` (`aws cloudformation deploy --capabilities CAPABILITY_IAM ...`), then confirm the alert email.
4. Connect the bucket: `aws amplifygen3 integration connect s3 --name photos --id <PhotoBucketName> --prefix PHOTOS --env preview`
5. Deploy again so the app gets both. Without the bucket, photo routes answer 503.
6. First admin: `aws amplifygen3 backend user get --env preview --email <email>`, then `aws amplifygen3 db query "insert into public.admins (user_id) values ('<id>')" --env preview`

### Switching on Google

1. In Google Cloud Console create a web OAuth client. Add the redirect URI `<backend URL>/auth/callback/google` for each environment (`http://localhost:3001` locally; `aws amplifygen3 backend info` prints the others).
2. Add to `backend.auth` in `amplify.jsonc`: `"socialProviders": { "google": { "clientId": "...", "clientSecret": "${env:GOOGLE_CLIENT_SECRET}" } }`
3. Local: put `GOOGLE_CLIENT_SECRET=...` in `.secrets/client_secrets.env`. Deployed: `printf %s "$VALUE" | aws amplifygen3 var set GOOGLE_CLIENT_SECRET --secret --scope BACKEND --env <env>`
4. Test a new Google account, a cancelled sign-in, and one whose email already has a password account.

### Firewall

`infra/waf-rules.json` keeps Amplify's three managed rule groups and adds two limits per IP over 5 minutes: 100 for registration and recovery, 300 for sign-in. They sit below the provider's limits and leave room for shared networks such as schools. Both start in Count mode: watch them, then change `Count` to `Block`. A custom firewall needs a paid Amplify plan. The [hackathon](../implementation/Hackathon-Priority-Plan.md) requires the free one, so for the submission only Amplify's managed firewall and the built-in limits above apply, and plan item B6 stays partly open.

## Tests

`npm test` runs everything and needs `aws amplifygen3 local run`. `npm run test:unit` needs nothing. Integration tests refuse any backend that isn't local.

Not tested, because it needs a deployment or credentials: Google sign-in, S3 storage, the cookie session on a deployed host, the EventBridge schedule, alarms and firewall rules.
