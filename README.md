# Lablinks — Multi-Tenant Diagnostic Marketplace, LabOS & AI Platform

Lablinks connects patients to verified diagnostic laboratories while powering end-to-end laboratory operations, specimen traceability, regulatory compliance, operational intelligence, and multi-market readiness.

## Platform Ecosystem

1. **Marketplace (Patient Discovery & Booking)**
   - Accredited laboratory search by location, department, test catalog, price, and turnaround SLA (`/search`, `/labs/[slug]`, `/book`).
   - Home phlebotomy and walk-in scheduling with configurable payment providers (Paystack / Cash POS / Stripe adapter).
   - Patient portal (`/patient/dashboard`), trend tracking, downloadable reports, and public Ed25519 QR verification (`/verify`, `/verify/[token]`).

2. **LabOS (Multi-Tenant Laboratory Operating System)**
   - Isolated tenant workspaces (`/lab/[slug]/overview`, `bookings`, `samples`, `catalog`, `results`, `inventory`, `finance`, `staff`, `settings`, `audit`).
   - 7-stage traceable sample lifecycle (`REGISTERED → COLLECTED → RECEIVED → PROCESSING → COMPLETED → VALIDATED → RELEASED`) plus rejection & recollection workflows.
   - Separated result entry, critical threshold flagging, QA validation, authorised signatory release, amendment versioning, and SHA-256 + Ed25519 signing.
   - Reagent lot tracking, expiry alerts, supplier purchase receipts, atomic consumption movements, equipment maintenance tracking, and workflow automation rules (`/lab/[slug]/analytics`, `/lab/[slug]/automation`).
   - 8-role RBAC matrix (`lab_owner`, `lab_admin`, `lab_manager`, `scientist`, `phlebotomist`, `receptionist`, `finance_officer`, `qa_officer`) backed by PostgreSQL Row-Level Security (RLS).

3. **LabLink AI (Operations Copilot & Intelligence)**
   - Provider-independent AI routing (`GEMINI_API_KEY`, `OPENAI_API_KEY`, or deterministic rule fallback).
   - RBAC-gated Operations Copilot (`/lab/[slug]/ai`), operational bottleneck analytics, honest statistical depletion & workload checks (`insufficient_data` when history is inadequate), and traceable governance logs (`ai_interactions`).
   - Patient-facing non-diagnostic explanations and catalog grounding with strict emergency red-flag escalation.

4. **Super Administrator & International Readiness**
   - Central platform governance (`/admin`): facility KYC document verification, configurable subscription tiers & commissions, platform test categories, support queue, health telemetry, and **Markets & Localization** controls (`/api/admin/markets`).
   - Nigeria (`NG`, `NGN`, `Africa/Lagos`, `DD/MM/YYYY`, `SI`, `MLSCN`) is the active launch market; additional country blueprints (`GH`, `KE`, `GB`, `US`) stay staged cleanly until enabled.

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env.local

# 3. Seed database (uses PGlite locally when DATABASE_URL is unset)
npm run seed

# 4. Run full verification suites
npx tsc --noEmit
npm test
npm run eval:ai

# 5. Start development server
npm run dev
```

Visit `http://localhost:3000`. See [ARCHITECTURE_AND_DEPLOYMENT.md](./ARCHITECTURE_AND_DEPLOYMENT.md) for security controls, database migrations, and Vercel production deployment.
