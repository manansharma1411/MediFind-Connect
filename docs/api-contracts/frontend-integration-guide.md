# MediFind Connect — Frontend Integration Guide & API Contract Readiness

**Prepared by:** Person B (Backend Architect)  
**Target Audience:** Person A (Frontend Lead)  
**Contract Sources:**
* OpenAPI 3.1 Specification: [openapi.yaml](./openapi.yaml)
* Shared TypeScript Models: [models.ts](./models.ts)

---

## 1. API Base URL & Environment Conventions

The frontend must resolve all backend requests dynamically via `NEXT_PUBLIC_API_BASE_URL` (never hardcode URLs):

* **Production (Render):** `https://medifind-connect-vh5s.onrender.com`
* **Local Development:** `http://localhost:5000`

### Route & Naming Conventions
* System probes are mounted at both `/health` and `/api/health` (and `/readiness`, `/api/readiness`).
* All domain endpoints will be versioned under **`/api/v1/`**:
  * `/api/v1/medicines`
  * `/api/v1/pharmacies`
  * `/api/v1/transfers`
  * `/api/v1/intelligence`
  * `/api/v1/auth`
* Use `camelCase` for all JSON request and response keys.
* All IDs are UUID v4 strings; all timestamps are ISO-8601 UTC (`YYYY-MM-DDTHH:mm:ss.sssZ`); all currency amounts are numeric INR.

---

## 2. Standard Response & Error Formats

### 2.1 Success Envelope
```json
{
  "success": true,
  "message": "Optional human-readable message",
  "data": { ... },
  "timestamp": "2026-11-26T17:00:00.000Z"
}
```

### 2.2 Error Envelope
Every `4xx` and `5xx` error conforms strictly to:
```json
{
  "success": false,
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Requested quantity exceeds available stock.",
    "details": [
      { "path": "quantityRequested", "message": "Available: 4, Requested: 10" }
    ]
  },
  "timestamp": "2026-11-26T17:00:00.000Z"
}
```

### 2.3 Pagination Convention
List endpoints accept `?page=1&limit=20` (max `limit=100`) and return:
```json
{
  "success": true,
  "data": {
    "items": [ ... ],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 142,
      "totalPages": 8
    }
  },
  "timestamp": "2026-11-26T17:00:00.000Z"
}
```

---

## 3. Authentication & Authorization Approach (Planned)

* **Provider:** Supabase Auth issuing cryptographic JWT tokens.
* **Transport:** Frontend sends `Authorization: Bearer <access_token>` on all protected requests.
* **Roles:** `consumer`, `pharmacy_staff`, `pharmacy_admin`, `network_admin`.
* **Tenant Isolation:** Pharmacy staff can only read or mutate inventory, dashboard KPIs, and transfer records belonging to their assigned `pharmacyId`. Unauthorized access returns `403 FORBIDDEN`.

---

## 4. Endpoints Available NOW vs. Planned for Later

### Available NOW (Operational & Implemented)
* `GET /api/health` (and `GET /health`) — Liveness check returning `status: "ok"`.
* `GET /api/readiness` (and `GET /readiness`) — Supabase PostgreSQL connectivity probe.
* `GET /api/v1/medicines` — Ranked medicine search (`q`, `form`, `page`, `limit`) with separate `items` and `suggestions`.
* `GET /api/v1/medicines/:id` — Public medicine details and brands.
* `GET /api/v1/medicines/:id/availability` — Geo-sorted availability (`lat`, `lng`, `radiusKm`) excluding expired stock and private fields.
* `GET /api/v1/medicines/:id/prices` — INR price comparisons across compatible formulations (`sortBy=price_asc|distance_asc`).
* **Pharmacy Management:**
  * `POST /api/v1/pharmacies/register` — Canonical self-service (email + password) or authenticated pharmacy registration with drug license validation, `PENDING_VERIFICATION` status, `Idempotency-Key` retry safety, and automatic Auth rollback on partial failure.
  * `POST /api/v1/pharmacies` — Backward-compatible authenticated registration alias (requires `Authorization: Bearer <Supabase_JWT>`).
  * **Admin License Verification & Pharmacy Management (Requires Administrator JWT via `app_metadata.role` or `platform_administrators`):**
    * `GET /api/v1/admin/me` — Verify authenticated administrator role (`super_admin`, `network_admin`, `admin`).
    * `GET /api/v1/admin/pharmacies` — List all registered pharmacies (`q`/`search`, `status`, `isActive`, `sortBy`, `sortOrder`, `page`, `limit`).
    * `GET /api/v1/admin/pharmacies/pending` — List pharmacies by verification status (`PENDING` default).
    * `GET /api/v1/admin/pharmacies/:id` — Retrieve full pharmacy store, license, operational status, and audit history.
    * `PATCH /api/v1/admin/pharmacies/:id/status` — Suspend (`SUSPEND`) or reactivate (`REACTIVATE`) a pharmacy with mandatory `reason`.
    * `GET /api/v1/admin/users` — List platform users with `q`/`search`, `role`, `status`, `sortBy`, `sortOrder`, and pagination.
    * `GET /api/v1/admin/users/:id` — Retrieve user profile, role, status, associated pharmacy, and immutable `activityHistory`.
    * `PATCH /api/v1/admin/users/:id/status` — Suspend (`SUSPEND`) or reactivate (`REACTIVATE`) a user with mandatory `reason` (last-admin protected).
    * `PATCH /api/v1/admin/users/:id/role` — Assign or revoke platform admin roles (`super_admin`, `network_admin`, `admin`, `user`) with mandatory `reason` and last-admin protection.
    * `GET /api/v1/admin/pharmacies/:id/verification` — View submitted license details and immutable verification audit history.
    * `PATCH /api/v1/admin/pharmacies/:id/verification` — Approve (`VERIFIED`, `isLicensedVerified: true`) or reject (`REJECTED` with mandatory reason); blocks self-approval.
  * *(Protected `/me/*` routes below require `Authorization: Bearer <Supabase_JWT>`):*
  * `GET / PUT /api/v1/pharmacies/me` — Retrieve / update authorized pharmacy profile.
  * `GET /api/v1/pharmacies/:id` and `PUT /api/v1/pharmacies/:id/profile` — Retrieve (`owner`/`manager`/`dispenser`) or update (`owner`/`manager` only) pharmacy profile, address, and operating hours; strictly rejects protected verification/ownership fields.
  * `GET / PUT /api/v1/pharmacies/me/operating-hours` — Retrieve / update IST operating hours.
  * `GET /api/v1/pharmacies/me/dashboard` — Real inventory KPIs and recent movements.
  * `GET /api/v1/pharmacies/me/alerts` and `GET /api/v1/pharmacies/:id/alerts` — Configurable alerts (`?nearExpiryDays=30`, requires active `pharmacy_staff` membership for `:id`).
  * `GET / POST /api/v1/pharmacies/me/inventory` — Search/filter/paginate or add batch.
  * `GET / PUT /api/v1/pharmacies/me/inventory/:itemId` — View or update batch metadata.
  * `POST /api/v1/pharmacies/me/inventory/:itemId/adjust` — Atomic stock adjustment with audit history.
  * `GET /api/v1/pharmacies/me/inventory/:itemId/history` — Item stock movement ledger.
  * `GET /api/v1/pharmacies/me/history` and `GET /api/v1/pharmacies/:id/history` — Pharmacy-wide stock movement history (filterable by `movementType`, `reason`, `medicineId`, `q`, `from`/`to`, paginated).
* **Pharmacy-to-Pharmacy Collaboration (Requires `Authorization: Bearer <Supabase_JWT>`):**
  * `GET /api/v1/collaboration/stock` — Discover eligible transfer stock (excludes expired, controlled, and private counts).
  * `GET / POST /api/v1/collaboration/transfers` and `GET / POST /api/v1/transfers` — List participant transfers (`?direction=incoming&page=1&limit=20`) or create a new transfer request.
  * `GET /api/v1/collaboration/transfers/:transferId` and `GET /api/v1/transfers/:transferId` — View transfer details and immutable audit history.
  * `POST /api/v1/collaboration/transfers/:transferId/{approve|reject|dispatch|receive|cancel}` and `POST /api/v1/transfers/:transferId/{approve|reject|dispatch|receive|cancel}` — Atomic state transitions (supports `Idempotency-Key` header).
* **Local Demand Intelligence (Requires `Authorization: Bearer <Supabase_JWT>` + Authorized Pharmacy):**
  * `GET /api/v1/intelligence/demand/overview` — Area-scoped aggregated demand, unmet signals, eligible supply indicators, and period-over-period change.
  * `GET /api/v1/intelligence/demand/trends` — Day/week aggregated search trends (`medicineId`, `area`, `fromDate`, `toDate`, `granularity`, `page`, `limit`).
  * `GET /api/v1/intelligence/demand/areas` — Coarse area-wise aggregated demand and supply indicators.
  * `GET /api/v1/intelligence/demand/unmet` — Aggregated unmet demand signals (`NO_MATCH`, `NO_ELIGIBLE_NEARBY_STOCK`, `PARTIAL_AVAILABILITY`).
  * `GET /api/v1/intelligence/demand/medicines/:medicineId` — Per-medicine local demand level, trend, supply indicators, and data confidence.
  * `GET /api/v1/pharmacies/me/intelligence/demand` — Demand intelligence strictly scoped to the authenticated pharmacy's permitted area.
  * `GET /api/v1/intelligence/shortages` & `GET /api/v1/intelligence/shortages/:medicineId` — Multi-factor area shortage-risk radar (`LOW | MODERATE | HIGH | INSUFFICIENT_DATA`).
  * `GET /api/v1/pharmacies/me/intelligence/restock` & `/:medicineId` — Pharmacy-specific restock review recommendations (`DEMAND_SIGNAL_BASED` when sales absent; never auto-orders).
  * `GET /api/v1/intelligence/forecast` — Walk-forward exponential-smoothing demand-signal forecast with MAE/RMSE/MAPE & Naive baseline evaluation.
  * `GET /api/v1/intelligence/matches` — Potential peer-to-peer transfer matches for verified pharmacies (excludes expired/reserved/controlled/cold-chain; never auto-creates transfers).
  * *Privacy & Thresholds:* Minimum group threshold (`DEMAND_MIN_THRESHOLD`, default `5`) suppresses small groups and prevents differencing; no raw events, IPs, or exact timestamps are exposed; 90-day aggregate retention and 15-minute SHA-256 deduplication window.

### Operational Public Pharmacy Directory
* `GET /api/v1/pharmacies` — Public (no Bearer JWT), returns verified, licensed, active, non-demo pharmacies with `search`, `city`, `area`, `pincode`, `is24x7`, `lat`/`lng`/`radiusKm`, `page`, `limit`.

---

## 5. Page-by-Page Frontend Integration Map

| Frontend Page | Route | Required Data & Operations | Auth & Authz | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Landing Page** | `/` | Backend liveness (`GET /health`) | Public | **Available Now** |
| **Medicine Search** | `/medicines` | `GET /api/v1/medicines?q=...`, `GET /api/v1/medicines/:id/availability`, `.../prices` | Public | Planned |
| **Pharmacy Discovery** | `/pharmacies` | `GET /api/v1/pharmacies?search=...&city=...&area=...&pincode=...&is24x7=...&lat=...&lng=...&radiusKm=...` | Public | **Available Now** |
| **Pharmacy Login / Reg** | `/pharmacy/login`, `/register` | `POST /api/v1/auth/login`, `POST /api/v1/pharmacies/register` | Public | Planned |
| **Pharmacy Dashboard** | `/pharmacy/dashboard` | `GET /api/v1/pharmacies/:id/dashboard`, `GET /api/v1/pharmacies/me/dashboard` (inventory summary, expiry monitoring, stock alerts, recent movements, verification status) | `Bearer` (owner/staff of `:id` or platform admin) | **Available Now** |
| **Inventory Management** | `/pharmacy/inventory` | `GET/POST /api/v1/pharmacies/:id/inventory`, `GET/PUT /api/v1/pharmacies/:id/inventory/:itemId`, `POST /api/v1/pharmacies/:id/inventory/:itemId/adjust`, `GET /api/v1/pharmacies/:id/inventory/:itemId/history` (and `/me/inventory*`) | `Bearer` (`pharmacy_staff` of `:id` with active membership) | **Available Now** |
| **Pharmacy Collaboration** | `/collaboration` | `GET /api/v1/collaboration/stock`, `GET/POST /api/v1/collaboration/transfers`, `POST /api/v1/collaboration/transfers/:id/{approve\|reject\|dispatch\|receive\|cancel}` | `Bearer` (authorized pharmacy participant) | **Available Now** |
| **Intelligence Overview** | `/intelligence` | `GET /api/v1/intelligence/demand/overview`, `/trends`, `/areas`, `/unmet`, `GET /api/v1/pharmacies/me/intelligence/demand` | `Bearer` (authorized pharmacy) | **Available Now** |
| **Shortage Radar** | `/intelligence/shortage-radar` | `GET /api/v1/intelligence/shortages`, `/shortages/:medicineId` | `Bearer` (authorized pharmacy) | **Available Now** |
| **Smart Restock** | `/intelligence/smart-restock` | `GET /api/v1/pharmacies/me/intelligence/restock`, `/restock/:medicineId` | `Bearer` (authorized pharmacy) | **Available Now** |
| **Super Admin Portal** | `/admin`, `/admin/pharmacies`, `/admin/users`, `/admin/medicines`, `/admin/analytics`, `/admin/audit-logs`, `/admin/settings` | Sign in via `/admin/login` (`GET /api/v1/admin/me`); manage pharmacies (`/admin/pharmacies*`), users/roles (`/admin/users*`), Master Medicine Catalog (`/admin/medicines*`), Platform Analytics (`GET /api/v1/admin/analytics`), Audit Logs (`GET /api/v1/admin/audit-logs`), and Platform Settings (`GET/PATCH /api/v1/admin/settings`) | `Bearer` (`super_admin` / `network_admin` / `admin` verified via `app_metadata.role` or `platform_administrators`) | **Available Now** |

### Loading & Error Handling Expectations
* **Cold Starts (Render Free Tier):** Initial requests after 15 minutes of inactivity may take 30–50s. Use non-blocking loading skeletons and timeouts >= 15s on interactive queries.
* **401 / 403 Handling:** Redirect to `/pharmacy/login` on `401 UNAUTHORIZED`; display permission-denied banner on `403 FORBIDDEN`.
* **409 Conflict Handling:** Display exact backend message on `INSUFFICIENT_STOCK` or `INVALID_STATE_TRANSITION` (e.g., trying to approve an already-approved transfer).

---

## 6. Security, Privacy & Business Rules

1. **Tenant Isolation:** Pharmacy staff can strictly access/modify only their own pharmacy's private inventory.
2. **Non-Negative & Race-Safe Stock:** Inventory quantities can never drop below `0`; concurrent sales/transfers use atomic row-level database locks.
3. **Transfer State Machine & Cancellation Rules:**
   * Permitted forward transitions: `REQUESTED` -> `APPROVED` / `REJECTED` -> `DISPATCHED` -> `RECEIVED`.
   * Permitted `CANCELLED` transitions:
     * From `REQUESTED`: `requesting_pharmacy` or `network_admin` (no stock effect).
     * From `APPROVED`: `requesting_pharmacy`, `fulfilling_pharmacy`, or `network_admin` (releases reserved stock back to `quantityAvailable`).
     * From `DISPATCHED`: `fulfilling_pharmacy` or `network_admin` only, with mandatory audit reason (in-transit recall/damage reconciliation).
   * Terminal states (`REJECTED`, `RECEIVED`, `CANCELLED`) allow **no** further transitions; duplicate actions return `409 CONFLICT`.
4. **Patient Privacy:** Demand analytics are aggregated at the geographic `area` level. Individual patient search histories or PII are never stored or exposed.
5. **Explainable AI:** Shortage and Restock insights always include `evidence`, `generatedAt` timestamps, and `confidence` / `uncertaintyNote` fields.
6. **Regulatory Compliance:** Controlled and prescription-only medicines (`isPrescriptionRequired: true`) must enforce prescription flags before dispensing or transfer.

---

## 7. Fields the Frontend Must NOT Assume

* **Do NOT expect `licenseNumber` or internal `email`** in public `/api/v1/pharmacies` discovery responses — public endpoints return `PublicPharmacy`, while `InternalPharmacy` is restricted to authorized staff/admins.
* **Do NOT expect `unitCostPrice` (wholesale cost)** in public `/medicines/:id/availability` responses — it is strictly confidential to the owning pharmacy.
* **Do NOT expect exact batch counts** in public patient search results — use `status` (`IN_STOCK`, `LOW_STOCK`, `OUT_OF_STOCK`) and `isApproximateStockHigh`.
* **Do NOT expect `SUPABASE_SERVICE_ROLE_KEY`** in frontend `.env` — it belongs exclusively on the Render backend.
* **Do NOT expect live AI alerts without `confidence` / `uncertaintyNote`** — low-volume areas may return low-confidence notices rather than definitive predictions.

---

## 8. Remaining Contract Work (Planned Phase 5+)

* All `/api/v1/*` endpoints in `openapi.yaml` are currently **drafts/planned** and will have full `requestBody` and concrete `200`/`201` response schema `$ref` bindings finalized prior to backend implementation in Phase 5.
