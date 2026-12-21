# ARD-001 frontend notes

What the account screens do and what they need. The API they call is described in `ARD-001_Backend-Notes.md`.

## Where things are

| Path | What it is |
|---|---|
| `src/lib/auth-client.ts` | The only code that talks to Amplify Auth in the browser, and every sign-in message |
| `src/lib/account-api.ts` | Calls to `/api/me*`, and what each answer means for the account |
| `src/app/account/provider.tsx` | Who is signed in: loading, signed out, signed in, pending deletion, suspended, unavailable |
| `src/app/account/ui.tsx`, `account.module.css` | The shared screen, fields and messages |
| `src/app/account/{register,login,recover,reset,profile}` | The screens. `/account` leads to the profile |
| `src/components/AuthReturn.tsx` | Finishes a Google sign-in, which returns to the home page once deployed |

## Settings

- `SUPPORT_EMAIL`: shown to suspended members. Until it is set, the screen says there is no address yet.
- `AMPLIFY_BACKEND_URL`, `AMPLIFY_BACKEND_PUBLISHABLE_KEY`: supplied by Amplify.

All three are built into the pages, so a new value needs a new build. Never add a secret to `env` in `next.config.ts`.

## Good to know

- `PREVIEW_PASSWORD` puts a deployment behind a password (`src/proxy.ts`), remembered per browser for
  30 days. A new password cancels every remembered browser. Leave it unset for the public site.
- Account pages are drawn on request, because Amplify's Next.js adapter (1.1.0) answers in-app navigation to prebuilt
  pages with a full page load.
- The Google button appears by itself once the backend offers Google. Nothing in the frontend needs changing.
- The password length lives in `amplify.jsonc` and in `PASSWORD_MIN`. Change both.
- The browser and the server must use the same backend address: the session cookie is named after it.
- Amplify puts the reset token in the link's address. The page removes it on arrival and the dev server doesn't log it,
  but a deployed app's access log may record that first request. The token works once, for one hour.
- Changing the email address isn't offered: ARD-001 needs a verified flow for it, which doesn't exist yet.

## Not tested yet

A real Google sign-in. On a deployed address: password reset emails and photo storage. Registering, signing in and out,
editing the profile, and deleting then keeping an account were checked on the Amplify preview on 21 December 2026.
