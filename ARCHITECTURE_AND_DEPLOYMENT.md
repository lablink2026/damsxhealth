# Lablinks Architecture, Security & Production Deployment Runbook

## 1. System Architecture Overview

- **Framework:** Next.js 14 App Router (`src/app/`), React 18, TypeScript (`strict`), Tailwind CSS.
- **Database Engine:** PostgreSQL (`pg`) in production via `DATABASE_URL`; zero-config embedded `@electric-sql/pglite` (`.pglite-data/`) in local development and Vitest integration tests.
- **Schema & Migrations:** Additive SQL schema evolution in `src/db/schema.sql` plus `src/db/migrations/001` through `008`:
  - `001_phase2_foundation.sql`: OTP auth, bookings enhancements, verification tokens.
  - `002_phase3_labos_foundation.sql`: LabOS departments, staff invitations, private document storage, audit logs.
  - `003_phase4_labos_operations.sql`: Suppliers, inventory items, stock movements, purchase receipts, payments, refunds, reconciliation.
  - `004_phase5_samples_tests_results.sql`: 7-stage sample tracking, critical thresholds, clinical result validation/release separation.
  - `005_phase6_superadmin_subscriptions.sql`: Subscription plans, entitlements, tenant subscriptions, platform categories, support tickets.
  - `006_phase7_ai_governance.sql`: Traceable `ai_interactions` governance records and helpfulness feedback.
  - `007_phase8_analytics_automation.sql`: `equipment_assets`, `automation_rules`, and `automation_runs`.
  - `008_phase9_international_readiness.sql`: `country_configs` registry plus multi-currency, tax, unit-system, and locale columns.

## 2. Multi-Tenancy, RLS & RBAC

- **PostgreSQL Row-Level Security (RLS):** Every tenant-owned table enforces `tenant_isolation_policy` (`ENABLE` + `FORCE` RLS) keyed on `app.current_lab_id` / `app.is_platform_admin` via `withTenantContext()` in `src/db/rls.ts`.
- **RBAC Enforcement:** Every `/api/labs/[slug]/*` route validates authentication, active membership, and scoped permissions via `resolveTenantAccess()` (`src/modules/tenancy/service.ts` + `src/modules/auth/rbac.ts`).
- **Clinical Duty Separation:** Lab workers without `can_validate_results` / `can_release_results` cannot approve or publish clinical reports.

## 3. Cryptographic Integrity & AI Governance

- **Result Signing:** Released clinical reports are hashed (`SHA-256`) and signed with Ed25519 keys stored in `signing_keys`; public verification at `/api/verify/[token]` checks cryptographic integrity and latest revision status without exposing unauthorized private files.
- **AI Governance:** `LabLink AI` operates strictly server-side, never exposes API keys to client bundles, masks/avoids unnecessary PHI in aggregate analytics, blocks autonomous diagnosis, and records interactions in `ai_interactions` + `audit_logs`.

## 4. Security Headers & Hardening

Configured in `next.config.mjs`:
- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- `Strict-Transport-Security: max-age=31536000; includeSubDomains`
- `Cache-Control: no-store, no-cache, must-revalidate, proxy-revalidate` on `/api/:path*`
- HttpOnly, `SameSite=Lax`, production-`Secure` session cookies (`lablinks_session`) backed by revocable hashed rows in `sessions`.

## 5. Required Production Environment Variables

| Variable | Required in Prod | Purpose |
|---|---|---|
| `DATABASE_URL` | **Yes** | Managed PostgreSQL connection string (Neon / Supabase / RDS) |
| `JWT_SECRET` | **Yes** (min 32 chars) | HMAC session token & OTP challenge signing key |
| `PAYSTACK_SECRET_KEY` | Yes (for NG/GH/KE) | Live/test Paystack API secret (`sk_live_...` or `sk_test_...`) |
| `PAYSTACK_WEBHOOK_SECRET` | Yes (with Paystack) | HMAC-SHA512 webhook signature validation |
| `STRIPE_SECRET_KEY` | When enabling GB/US | Stripe Checkout adapter key for international markets |
| `STRIPE_WEBHOOK_SECRET` | With Stripe | Stripe webhook verification secret |
| `ALLOW_MOCK_PAYMENTS` | Keep `false` | Explicitly allow mock payment checkout only in preview environments |
| `TERMII_API_KEY` & `TERMII_SENDER_ID` | Optional (for SMS) | Nigeria SMS/WhatsApp alerts (`ConsoleNotificationProvider` otherwise) |
| `GEMINI_API_KEY` or `OPENAI_API_KEY` | Optional | Enables live LLM responses for LabLink AI alongside deterministic analytics |
| `STORAGE_PROVIDER` | Recommended `s3` | Vercel serverless filesystems are ephemeral; configure S3/R2 SDK (`@aws-sdk/client-s3`) for durable KYC vault storage |
| `SEED_DEMO_DATA` | Keep `false` in prod | Set `true` only for staging preview seeding |

## 6. Vercel Deployment & Verification Checklist

1. Provision PostgreSQL (with `pgcrypto` enabled) and set `DATABASE_URL` and a 32+ character `JWT_SECRET` in Vercel Project Settings.
2. Verify `GET /api/health` returns `200 { "status": "ok", "db": "connected" }`.
3. Configure Paystack webhook endpoint to `https://<domain>/api/webhooks/paystack`.
4. Run full verification gates before every release:
   - `npx tsc --noEmit`
   - `npm test`
   - `npm run eval:ai`
   - `npm run build`
5. Ensure automated scheduled calls (Vercel Cron -> `/api/labs/[slug]/automation`) and external KYC object storage (`S3_BUCKET`) are wired before onboarding live clinical tenants.
