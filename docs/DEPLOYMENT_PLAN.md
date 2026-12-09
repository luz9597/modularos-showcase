# Deployment Plan

Status (2026-12-09): deployed. App on Vercel (Hobby) at https://modularos-showcase.vercel.app; database, Auth, Storage and Edge Functions on a Supabase free project in eu-central-1. Live model not configured (`LIVE_AI_ENABLED=false`). Steps 1 to 7 below are done; the production smoke test ran the Playwright journeys against the deployment with `E2E_BASE_URL` (see Smoke test).

## Targets

| Piece | Where | Plan tier |
|---|---|---|
| Next.js app | Vercel | Hobby (free) |
| Postgres, Auth, Storage, Edge Functions, pg_cron | Supabase Cloud | Free |
| Source and CI | GitHub (public repository) and GitHub Actions | Free |
| Live model (optional) | OpenAI API | pay as you go with a hard monthly cap |

No paid infrastructure is created without explicit approval.

## Environment variables

Names only. Values never enter the repository.

| Name | Where | Public |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Vercel, `.env.local` | yes |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Vercel, `.env.local` | yes |
| `WHATSAPP_APP_SECRET` | Supabase function secrets | no |
| `WHATSAPP_VERIFY_TOKEN` | Supabase function secrets | no |
| `LAB_DB_URL` | Supabase function secrets (pooler URL with the `lab_runner` user) | no |
| `LAB_RUNNER_PASSWORD` | set on the role with `scripts/set-lab-runner-password.sh`, never in a migration | no |
| `OPENAI_API_KEY` | Supabase function secrets (optional) | no |
| `OPENAI_MODEL` | Supabase function secrets (optional) | no |
| `LIVE_AI_ENABLED` | Supabase function secrets | no |

The Supabase service role (or secret) key is available to Edge Functions from the platform and is never set on Vercel.

## Steps

1. Create the GitHub repository and push (needs the account decision).
2. Create the Supabase project, enable anonymous sign-ins, set Auth rate limits, create the private `demo-assets` bucket.
3. `supabase link`, `supabase db push`, run the seed, upload demo photos.
4. `supabase functions deploy` for `whatsapp-webhook` (JWT verification off), `demo-inbound`, `gallery-access`, `lab-probe` (JWT verification on); set secrets.
5. Schedule `pg_cron` jobs: sandbox cleanup hourly, gallery reminders hourly.
6. Import the repository in Vercel, set the two public variables, deploy.
7. Smoke test: start demo, run all AI Safety scenarios, open a gallery on a phone, check the evidence page.
8. Record the deployed URL, commit and date in the release notes.

## Smoke test

```
E2E_BASE_URL=https://modularos-showcase.vercel.app NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co \
  pnpm exec playwright test --project=desktop-1440 tests/e2e/journey-*.spec.ts tests/e2e/recruitment.spec.ts tests/e2e/lab-architecture.spec.ts
```

Each journey starts its own demo sandbox, so it never touches another visitor's data. The first run on 2026-12-09 passed 16 of 17 on desktop; the gallery journey assumed local latency (selections are sent one at a time) and was fixed in the test, after which it passed 6 of 6 on the deployment at 375 and 1440. The fixture-only evidence test skips itself.

## CI

`.github/workflows/ci.yml` starts a fresh local Supabase stack on the runner, generates run-scoped secrets (no repository secret is needed), runs typecheck, lint and the business-name check, then `pnpm evidence` with `EVIDENCE_SOURCE=ci` and the run URL, and uploads `evidence/latest.json`, the runner logs and Playwright traces as an artifact. 

First green run: https://github.com/luz9597/modularos-showcase/actions/runs/48338305123 on a647f7c (pgTAP 157, unit 44, integration 32, e2e 59 with 27 skipped, mutations 29, all passing on a fresh stack). Its `evidence/latest.json` is the one committed. Two earlier runs were cancelled by newer pushes; the first also showed that artifact upload refuses file names with a colon, fixed in the recorder.

Planned, not written: a weekly scheduled job that pings the hosted project so the free tier does not pause.

## Rollback

Vercel keeps previous deployments for instant rollback. Database migrations are forward-only; a bad migration is fixed by a new one. Visitor sandboxes are disposable, so a reset of all sandboxes is always safe.
