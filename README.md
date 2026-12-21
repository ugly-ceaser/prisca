# Prisca

**Prisca is being built so Nigerian Sign Language (NSL) users and English speakers can talk to each other directly.**

You sign, and they read it in English. They speak or type, and you see it signed. The first goal is a visit to a clinic,
starting with 30 signs such as *help*, *medicine*, *headache* and *yesterday*.

> **Early prototype.** Prisca doesn't translate yet, and fluent NSL signers haven't checked its signs. Please don't learn
> NSL from it or rely on it for medical care.

![The Prisca home page: a large 3D signer in a pale studio, signing beside the words "Everyone deserves to be understood."](docs/home.webp)

## What works today

| Feature | Status |
|---|---|
| **See a word signed** | Works. Pick one of six words and one of four 3D signers on the home page. The movements come from a public NSL dataset. |
| **Accounts** | Works locally: register, sign in, reset a password, edit a private profile and photo, delete an account with 30 days to change your mind. |
| **Recording signs** | Works locally, for volunteers with a private link. It saves movement points to train sign recognition, never video or sound. |
| **Starting a conversation** | Preview only. An invitation opens only in the browser tab that made it. |
| **Google sign-in** | Built, but not switched on or tested with Google. |
| **Reading signs from the camera, speech, live calls, translation** | Not built yet. |

![The register page: a falcon flies along a pale studio wall, beside the form](docs/register.webp)

## How it works

- **App:** [Next.js](https://nextjs.org) 16 and React 19, in TypeScript, for both the pages and the API.
- **Backend:** [AWS Amplify Gen 3](https://aws.amazon.com/amplify/) provides Postgres, sign-in and hosting. It is all described
  in `amplify.jsonc` and `migrations/`, and runs on your computer in Docker.
- **3D signers:** [three.js](https://threejs.org) moves the signers using cleaned-up movement data from the dataset.
- **Recording:** [MediaPipe](https://ai.google.dev/edge/mediapipe) finds the hands and body in the browser, so the video never
  leaves the device.

```text
Browser ── sign in ───────────▶ Amplify Auth
   │                                 ▲
   │                                 │ checks every session
   └── /api/me, /api/recordings ─▶ Next.js server ──▶ Postgres (Amplify)
                                     └──────────────▶ private photo storage (S3)
```

**Privacy choices**
- The server asks Amplify Auth about every request, so ending a session takes effect at once.
- Browsers can't read the profile or recording tables. Only the server can.
- Photos are private and are redrawn on upload, which removes hidden details such as location.
- Volunteers are known only by a random ID and can delete their recordings from the device they used.

| Folder | What's inside |
|---|---|
| `src/app` | Pages and API routes |
| `src/components`, `src/lib` | The 3D signer, sign data, hand tracking and shared code |
| `src/server` | Sessions, account rules and photo storage |
| `migrations` | Database tables and access rules |
| `infra` | Optional AWS resources: photo bucket, account deletion schedule and alarms |
| `scripts` | Python tools that prepared the signs and signers |
| `tests` | Unit and integration tests |

## Run it on your computer

You need:
- [Node.js](https://nodejs.org) 22.12 or later
- [Docker](https://docs.docker.com/get-docker/), running
- The latest [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html), which includes `aws amplifygen3`

You don't need an AWS account.

```bash
git clone https://github.com/ugly-ceaser/prisca.git
cd prisca
npm install
aws amplifygen3 local run
```

The first start downloads the backend image, then creates the database and starts the app. Open the address it prints, usually
http://localhost:3000. Emails such as password resets don't leave your computer: read them at http://localhost:8025.

Always start with `local run` rather than `npm run dev`. The backend only trusts the app it started itself.

### Settings

The app runs without any of these. For local use, put them in `.env.local`, which git ignores.

| Name | What it's for | Without it |
|---|---|---|
| `RECORDING_CODE` | A code you choose for volunteers. Their link is `/record#your-code`. | Recordings are refused |
| `SUPPORT_EMAIL` | Shown to suspended members. It is built in, so a change needs a new build. | The page says there's no address yet |
| `PURGE_SECRET` | Lets the schedule permanently delete accounts after 30 days | That route refuses every request |
| `PREVIEW_PASSWORD` | Puts a test deployment behind a password. The recording page keeps its own code. | The site is open to everyone |
| `PHOTOS_BUCKET_NAME`, `PHOTOS_BUCKET_REGION` | Photo storage once deployed | Photos are saved in `.local-photos/` locally, and refused when deployed |
| `AMPLIFY_BACKEND_URL`, `AMPLIFY_BACKEND_PUBLISHABLE_KEY` | The backend's address and public key | Amplify sets both for you |

### Checks

```bash
npm run lint
npm run typecheck
npm run test:unit   # needs nothing else running
npm test            # everything; needs "aws amplifygen3 local run"
npm run build
```

## Deploy it

Prisca has only run on Amplify as a test preview, first deployed on 15 December 2026. There's no public version yet.
You need an AWS account.

```bash
aws login
aws amplifygen3 deploy -e preview
```

This creates the app and its backend, applies the database migrations and prints the address. Profile photos, scheduled account
deletion and alarms need the extra resources in `infra/identity.yaml`. The
[backend notes](implementations/ARD-001_Backend-Notes.md#setup-for-each-environment) list those steps and explain how to switch
on Google sign-in.

## What it costs

**Not measured yet**, because there's no public version. It's designed for Amplify's free Basic plan:

| | Basic plan, checked 21 December 2026 |
|---|---|
| Price | $0 a month |
| Server and builds | 5 vCPU-hours and 400 GB-hours a month |
| Backend | 100 capacity unit hours a month |
| Database | 1 GB per branch |
| Traffic | 100 GB and 1 million requests a month |

When an allowance runs out, that part pauses instead of charging you. Amplify also pauses a free backend after 7 days without
use. The optional resources in `infra/identity.yaml` are billed separately by AWS. See
[Amplify pricing](https://aws.amazon.com/amplify/pricing/) for current figures.

## Known limits

- **Not reviewed by fluent signers.** Until they check the signs, treat them as a technical demo.
- **Movements only, so far.** The sign data covers the body and hands. NSL also uses the face, which the signers don't show yet.
- **30 signs, one at a time.** Prisca can't sign sentences, and a list of words isn't NSL grammar.
- **Email addresses aren't verified,** so someone could register an address that isn't theirs.
- **Not tested on a deployed address:** password reset emails, photo storage, the deletion schedule and alarms.

If you're a fluent NSL signer and would like to review the signs, please
[open an issue](https://github.com/ugly-ceaser/prisca/issues). Your review matters more than any feature here.

## Credits and license

- **Sign movements:** [Nigerian Sign Language 212 Landmark Benchmark](https://www.kaggle.com/datasets/adelekeadeniyan/nsl-212-benchmark-dataset)
  by Adeleke Adeniyan (CC0).
- **3D signer:** adapted from [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox)
  ([MIT](public/avatar/LICENSE-Microsoft-Rocketbox.md)).

Prisca's code is available under the [MIT License](LICENSE).
