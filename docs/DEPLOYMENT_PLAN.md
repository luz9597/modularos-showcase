# Deployment Plan

Status: nothing is deployed and no remote resources exist. `.github/workflows/ci.yml` is written but has never run, because the repository has not been pushed.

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

## CI

GitHub Actions on every push to `main`:

1. Install pnpm dependencies, start the Supabase local stack.
2. Run pgTAP, Vitest (unit, integration, concurrency), Playwright (journeys, responsive, axe).
3. Write `evidence/report.json` and upload the raw reports as artifacts.
4. A weekly scheduled job pings the hosted project so the free tier does not pause.

## Rollback

Vercel keeps previous deployments for instant rollback. Database migrations are forward-only; a bad migration is fixed by a new one. Visitor sandboxes are disposable, so a reset of all sandboxes is always safe.

## CI

`.github/workflows/ci.yml` starts a fresh local Supabase stack on the runner, generates run-scoped secrets (no repository secret is needed), runs typecheck, lint and the business-name check, then `pnpm evidence` with `EVIDENCE_SOURCE=ci` and the run URL, and uploads `evidence/latest.json`, the runner logs and Playwright traces as an artifact. Not yet run; the first push will be its first test.

