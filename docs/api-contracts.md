# Core Backend API Contracts (Flutter / Frontend Integration Guide)

Complete endpoint-by-endpoint documentation for [`services/backend/`](../services/backend) (**33 operations** across 9 modules).
Machine-readable spec: [`contracts/openapi.yaml`](../contracts/openapi.yaml).

---

## Global Conventions

- **Base URL**: `http://localhost:3000` (local dev). Versioned API prefix: **`/api/v1`** (health probes live at root `/health/*`).
- **Authentication**: Send `Authorization: Bearer <access_token>` (HS256 JWT, default `24h` TTL).
- **JSON casing**: `snake_case` everywhere. Timestamps are ISO-8601 UTC strings; IDs are UUID v4.
- **Correlation header**: Every response includes `X-Request-Id`.
- **Single-resource envelope**: `{ "data": { ... } }`
- **Paginated-list envelope**: `{ "data": [ ... ], "pagination": { "page": 1, "limit": 20, "total": 42, "total_pages": 3 } }`
- **Error envelope**:
  ```json
  {
    "error": {
      "code": "VALIDATION_ERROR",
      "message": "Request validation failed",
      "details": [{ "path": "email", "message": "Valid email is required" }],
      "request_id": "8685ce79-dd6f-46e0-844b-6f572908f27d"
    }
  }
  ```
- **Signed image URLs**: `image_url` is a short-lived presigned GET URL (`900s` default TTL) from AWS S3 or Cloudflare R2 (or `null` when storage is unconfigured in dev). Never cache `image_url` permanently in Flutter.

### Common Error Codes
| HTTP | Code | Meaning |
| :---: | :--- | :--- |
| `400` | `VALIDATION_ERROR`, `INVALID_JSON`, `INVALID_IDENTIFIER`, `IMAGE_REQUIRED`, `DOCUMENT_REQUIRED`, `SCAN_NOT_ESCALATED`, `BAD_REQUEST` | Invalid input/UUID/field |
| `401` | `UNAUTHORIZED`, `TOKEN_EXPIRED`, `INVALID_CREDENTIALS` | Missing/expired/invalid JWT or bad login |
| `403` | `FORBIDDEN` | Valid JWT, wrong role |
| `404` | `NOT_FOUND` | Missing resource or owned by another farmer |
| `409` | `AUTH_EMAIL_EXISTS`, `CASE_ALREADY_RESOLVED`, `SELF_DELETE_FORBIDDEN`, `LAST_ADMIN_PROTECTED`, `CONFLICT` | Conflict / already resolved |
| `413` | `FILE_TOO_LARGE` | Image `> 10 MB` or KB doc `> 25 MB` |
| `415` | `UNSUPPORTED_IMAGE_TYPE`, `UNSUPPORTED_DOCUMENT_TYPE` | Bad MIME or spoofed magic bytes |
| `422` | `IMAGE_QUALITY_REJECTED` | Blurry/dark/low-res crop photo — display retake UI |
| `429` | `RATE_LIMITED` | Too many requests (`auth`, `scans`, `chat`) |
| `502` | `UPSTREAM_BAD_RESPONSE` | AI service returned non-2xx or invalid schema |
| `503` | `UPSTREAM_UNAVAILABLE`, `UPSTREAM_NOT_CONFIGURED`, `DB_NOT_CONFIGURED`, `STORAGE_NOT_CONFIGURED` | Dependency down or not configured |
| `504` | `UPSTREAM_TIMEOUT` | AI service timed out |

### Role Access Matrix
| Module | `farmer` | `agronomist` | `admin` |
| :--- | :---: | :---: | :---: |
| `/health/*`, `/auth/register`, `/auth/login` | Public | Public | Public |
| `/auth/me`, `/auth/logout` | Own | Own | Own |
| `/users/*` | — | — | Full |
| `/farms/*`, `/farms/:farmId/scans`, `/scans/*`, `/scans/:scanId/chat` | Own only | — | — |
| `GET /triage`, `GET /triage/:scanId` | — | Yes | Read-only |
| `POST /triage/:scanId/reviews` | — | Yes | — |
| `/analytics/disease-frequency`, `/trends`, `/regions`, `/risk-alerts` | — | Yes | Yes |
| `/analytics/system-metrics` | — | — | Yes |
| `GET /knowledge/protocols` | — | Yes | Yes |
| `POST /knowledge/documents`, `PUT /knowledge/documents/:documentId` | — | — | Yes |

### Enum Values
- `role`: `"farmer" | "agronomist" | "admin"`
- `planting_stage` (nullable): `"seedling" | "vegetative" | "flowering" | "fruiting" | "harvest" | "dormant"`
- `cv_category`: `"fungal" | "bacterial" | "viral" | "pest" | "nutrient_deficiency" | "healthy" | "unknown"`
- `status` (scan): `"completed" | "escalated" | "resolved"`
- `decision` (review): `"confirmed" | "corrected"`
- `risk_level`: `"low" | "moderate" | "high"`

---

## 1. Health

### `GET /health/live` — Public
Returns `200 OK`:
```json
{ "status": "ok", "uptime_seconds": 128, "timestamp": "2026-12-27T06:00:00.000Z" }
```

### `GET /health/ready` — Public
Returns `200` when PostgreSQL is reachable (`503` otherwise). AI service probes are non-blocking; `cv_service` is marked `"down"` if it explicitly reports both `yolo_loaded: false` and `classifier_loaded: false`.
```json
{
  "status": "ready",
  "timestamp": "2026-12-27T06:00:00.000Z",
  "dependencies": {
    "database": "up",
    "cv_service": "up",
    "agent_service": "not_configured",
    "rag_service": "not_configured"
  }
}
```

---

## 2. Auth

### `POST /api/v1/auth/register` — Public *(rate-limited)*
Always assigns `role: "farmer"`. Extra keys (e.g. `role`) are rejected with `400`.
- **Body**:
  ```json
  { "name": "Abebe Kebede", "email": "abebe@example.com", "password": "Password123!" }
  ```
- **Response `201 Created`**:
  ```json
  {
    "data": {
      "access_token": "<jwt>",
      "token_type": "Bearer",
      "expires_in": "24h",
      "user": {
        "id": "10000000-0000-4000-8000-000000000001",
        "name": "Abebe Kebede",
        "email": "abebe@example.com",
        "role": "farmer",
        "created_at": "2026-12-27T06:00:00.000Z",
        "updated_at": "2026-12-27T06:00:00.000Z"
      }
    }
  }
  ```
- **Errors**: `400 VALIDATION_ERROR`, `409 AUTH_EMAIL_EXISTS`, `429 RATE_LIMITED`.

### `POST /api/v1/auth/login` — Public *(rate-limited)*
- **Body**: `{ "email": "farmer@demo.local", "password": "DemoPass123!" }`
- **Response `200 OK`**: Same `{ "data": { access_token, token_type, expires_in, user } }` shape as register.
- **Errors**: `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS` (identical for unknown email and wrong password), `429 RATE_LIMITED`.

### `GET /api/v1/auth/me` — Authenticated (any role)
- **Response `200 OK`**: `{ "data": { id, name, email, role, created_at, updated_at } }`.
- **Errors**: `401 UNAUTHORIZED` / `TOKEN_EXPIRED`, `404 NOT_FOUND`.

### `POST /api/v1/auth/logout` — Authenticated (any role)
Stateless acknowledgement (delete stored JWT on client).
- **Response `200 OK`**: `{ "data": { "message": "Logged out successfully. Discard the access token on the client." } }`.

---

## 3. Users *(Admin only)*

### `GET /api/v1/users`
- **Query**: `page` (default `1`), `limit` (`1..100`, default `20`), `role` (optional enum), `search` (optional partial match on `name`/`email`).
- **Response `200 OK`**: `{ "data": [ UserPublic, ... ], "pagination": { page, limit, total, total_pages } }`.

### `POST /api/v1/users`
Provisions any role (`farmer`, `agronomist`, `admin`).
- **Body**:
  ```json
  { "name": "Field Agronomist", "email": "agro2@demo.local", "password": "DemoPass123!", "role": "agronomist" }
  ```
- **Response `201 Created`**: `{ "data": UserPublic }`.
- **Errors**: `400`, `409 AUTH_EMAIL_EXISTS`.

### `GET /api/v1/users/:userId`
- **Response `200 OK`**: `{ "data": UserPublic }`.
- **Errors**: `400`, `404 NOT_FOUND`.

### `PATCH /api/v1/users/:userId`
At least one of `name` or `role` is required.
- **Body**: `{ "name": "Updated Name", "role": "agronomist" }`
- **Response `200 OK`**: `{ "data": UserPublic }`.
- **Errors**: `400`, `404`, `409 LAST_ADMIN_PROTECTED` (cannot demote the last admin).

### `DELETE /api/v1/users/:userId`
Hard delete (cascades farms/scans/chats; sets `expert_reviews.agronomist_id = NULL`).
- **Response**: `204 No Content`.
- **Errors**: `400`, `404`, `409 SELF_DELETE_FORBIDDEN`.

---

## 4. Farms *(Farmer only, strict ownership)*

### `POST /api/v1/farms`
`region` and `crop_type` are trimmed and lowercased automatically. `planting_stage` is optional/nullable.
- **Body**:
  ```json
  {
    "farm_name": "Green Valley Plot",
    "region": "oromia",
    "latitude": 8.9806,
    "longitude": 38.7578,
    "crop_type": "tomato",
    "planting_stage": "flowering"
  }
  ```
- **Response `201 Created`**:
  ```json
  {
    "data": {
      "id": "20000000-0000-4000-8000-000000000001",
      "user_id": "10000000-0000-4000-8000-000000000001",
      "farm_name": "Green Valley Plot",
      "region": "oromia",
      "latitude": 8.9806,
      "longitude": 38.7578,
      "crop_type": "tomato",
      "planting_stage": "flowering",
      "created_at": "2026-12-27T06:00:00.000Z",
      "updated_at": "2026-12-27T06:00:00.000Z"
    }
  }
  ```

### `GET /api/v1/farms`
- **Query**: `page` (`1`), `limit` (`20`, max `100`), `region` (optional), `crop_type` (optional).
- **Response `200 OK`**: `{ "data": [ Farm, ... ], "pagination": { ... } }`.

### `GET /api/v1/farms/:farmId`
- **Response `200 OK`**: `{ "data": Farm }`. Returns `404` if missing or owned by another farmer.

### `PATCH /api/v1/farms/:farmId`
Partial update of `farm_name`, `region`, `latitude`, `longitude`, `crop_type`, `planting_stage` (at least one field required).
- **Response `200 OK`**: `{ "data": Farm }`.

### `DELETE /api/v1/farms/:farmId`
Hard delete (cascades scans, reviews, and chat messages).
- **Response**: `204 No Content`.

---

## 5. Scans & Field History *(Farmer only, strict ownership)*

### `POST /api/v1/farms/:farmId/scans` *(rate-limited)*
- **Content-Type**: `multipart/form-data`
  - `image` *(required)*: JPEG or PNG file (`<= 10 MB`, verified by magic bytes)
  - `farmer_notes` *(optional)*: text, max `1000` chars
- **Behavior**:
  - Sends image (+ `crop_hint: farm.crop_type`) to `cv-service` `POST /predict`.
  - Bad photo quality → returns **`422 IMAGE_QUALITY_REJECTED`** immediately (show `error.message` as retake instructions; nothing saved).
  - Good quality → parallel Weather fetch (fail-open) + object upload (AWS S3 or Cloudflare R2) → `agent-service` `POST /diagnose` → backend safety gate (`confidence < 0.70` or missing citations on non-healthy forces `needs_expert_escalation: true`, `status: "escalated"`, `dosage_and_timing: null`).
- **Response `201 Created`**:
  ```json
  {
    "data": {
      "id": "30000000-0000-4000-8000-000000000001",
      "farm_id": "20000000-0000-4000-8000-000000000001",
      "image_url": "https://...presigned...",
      "cv_label": "Early Blight",
      "cv_category": "fungal",
      "detected_crop": "tomato",
      "confidence": 0.89,
      "bounding_boxes_json": [
        { "label": "Early Blight", "category": "fungal", "confidence": 0.89, "bbox": [120, 85, 340, 290] }
      ],
      "weather_json": {
        "status": "ok",
        "provider": "open-meteo",
        "temperature_c": 23.4,
        "relative_humidity_pct": 84,
        "precipitation_probability_pct": 70,
        "rainfall_mm_current": 0.2,
        "forecast_summary": "High rain probability (70%) in next 24h",
        "latitude": 8.9806,
        "longitude": 38.7578,
        "fetched_at": "2026-12-27T06:00:00.000Z"
      },
      "treatment_plan_json": {
        "diagnosis_summary": "Early Blight (fungal) detected with 89% confidence.",
        "treatment_steps": ["Remove heavily infected lower leaves."],
        "dosage_and_timing": "Follow label rate; reapply every 7-10 days during humid weather.",
        "preventive_measures": ["Improve canopy airflow and avoid overhead watering."],
        "uncertainty_notice": null
      },
      "citations_json": [
        { "source_title": "FAO Integrated Pest Management Guide - Tomato", "source_url": "https://example.org/fao-tomato-ipm" }
      ],
      "farmer_notes": "Concentric dark rings on lower leaves.",
      "needs_expert_escalation": false,
      "status": "completed",
      "created_at": "2026-12-27T06:00:00.000Z",
      "updated_at": "2026-12-27T06:00:00.000Z",
      "expert_review": null,
      "advisory_disclaimer": "This output is an advisory decision-support aid..."
    }
  }
  ```
- **Errors**: `400 IMAGE_REQUIRED`, `401`, `403`, `404`, `413 FILE_TOO_LARGE`, `415 UNSUPPORTED_IMAGE_TYPE`, `422 IMAGE_QUALITY_REJECTED`, `429`, `502`, `503`, `504`.
- **Flutter note**: `bbox` coordinates are **pixel** `[x_min, y_min, x_max, y_max]` relative to the uploaded image dimensions.

### `GET /api/v1/farms/:farmId/scans`
Newest first.
- **Query**: `page` (`1`), `limit` (`20`, max `100`), `status`, `needs_expert_escalation` (`"true"|"false"`), `from`, `to`.
- **Response `200 OK`**: `{ "data": [ ScanDto, ... ], "pagination": { ... } }`.

### `GET /api/v1/scans`
All scans across the farmer's owned farms, newest first.
- **Query**: same as above plus optional `farm_id` (UUID) and `crop_type`.
- **Response `200 OK`**: `{ "data": [ ScanDto, ... ], "pagination": { ... } }`.

### `GET /api/v1/scans/:scanId`
- **Response `200 OK`**: `{ "data": ScanDto }`. When an agronomist resolves an escalated scan, `status` becomes `"resolved"` and `expert_review` is populated:
  ```json
  "expert_review": {
    "id": "40000000-0000-4000-8000-000000000001",
    "decision": "corrected",
    "verified_diagnosis": "Late Blight",
    "notes": "Lesion margins match Late Blight rather than Early Blight.",
    "resolved_at": "2026-12-27T07:00:00.000Z",
    "agronomist_name": "Demo Agronomist"
  }
  ```

---

## 6. Follow-Up Q&A Chat *(Farmer owner only)*

### `GET /api/v1/scans/:scanId/chat`
Chronological (`created_at ASC`).
- **Query**: `page` (`1`), `limit` (`1..100`, default `50`).
- **Response `200 OK`**:
  ```json
  {
    "data": [
      {
        "id": "50000000-0000-4000-8000-000000000001",
        "scan_id": "30000000-0000-4000-8000-000000000001",
        "sender": "user",
        "message_text": "Is it safe to spray before rain tonight?",
        "citations_json": [],
        "is_refusal": false,
        "created_at": "2026-12-27T06:05:00.000Z"
      }
    ],
    "pagination": { "page": 1, "limit": 50, "total": 2, "total_pages": 1 }
  }
  ```

### `POST /api/v1/scans/:scanId/chat` *(rate-limited)*
- **Body**: `{ "message": "Is it safe to spray before rain tonight?" }` (`1..2000` chars).
- **Response `201 Created`**:
  ```json
  {
    "data": {
      "user_message": { "...": "ChatMessage" },
      "assistant_message": { "...": "ChatMessage (citations_json = [] when is_refusal = true)" },
      "refusal_reason": null,
      "advisory_disclaimer": "This output is an advisory decision-support aid..."
    }
  }
  ```
- **Errors**: `400`, `401`, `403`, `404`, `429`, `502`, `503`, `504` (failed Agent call persists neither message).

---

## 7. Triage & Expert Reviews *(Agronomist & Admin read-only)*

Responses are **anonymized**: no farmer name, email, `farm_name`, `user_id`, `latitude`, or `longitude` (coordinates are stripped from `weather_json` too).

### `GET /api/v1/triage` — `agronomist`, `admin`
Oldest escalated cases first (`created_at ASC`).
- **Query**: `status` (`"escalated" | "resolved" | "all"`, default `"escalated"`), `region`, `crop_type`, `from`, `to`, `page` (`1`), `limit` (`20`, max `100`).
- **Response `200 OK`**:
  ```json
  {
    "data": [
      {
        "id": "30000000-0000-4000-8000-000000000004",
        "image_url": "https://...presigned...",
        "cv_label": "Unknown Lesion",
        "cv_category": "unknown",
        "detected_crop": "potato",
        "confidence": 0.42,
        "bounding_boxes_json": [],
        "weather_json": { "status": "ok", "provider": "open-meteo", "temperature_c": 19.2, "relative_humidity_pct": 62, "precipitation_probability_pct": 20, "rainfall_mm_current": 0, "forecast_summary": "Mild and dry", "fetched_at": "2026-12-27T06:00:00.000Z" },
        "farmer_notes": "Looks pale around the edges.",
        "needs_expert_escalation": true,
        "status": "escalated",
        "created_at": "2026-12-27T05:00:00.000Z",
        "updated_at": "2026-12-27T05:00:00.000Z",
        "farm_context": { "region": "amhara", "crop_type": "potato", "planting_stage": "vegetative" },
        "expert_review": null
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 1, "total_pages": 1 }
  }
  ```

### `GET /api/v1/triage/:scanId` — `agronomist`, `admin`
- **Response `200 OK`**: `{ "data": TriageCaseDto }`. Returns `404` if missing or not flagged for escalation.

### `POST /api/v1/triage/:scanId/reviews` — **`agronomist` ONLY** *(Admin gets `403`)*
- **Body**:
  ```json
  {
    "decision": "corrected",
    "verified_diagnosis": "Late Blight",
    "notes": "Confirmed Late Blight symptoms from dark water-soaked lesion margins."
  }
  ```
- **Response `201 Created`**: `{ "data": TriageCaseDto }` with `status: "resolved"` and populated `expert_review`.
- **Errors**: `400 SCAN_NOT_ESCALATED`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 CASE_ALREADY_RESOLVED`.

---

## 8. Analytics & Risk Alerts

All endpoints return **anonymized aggregates only**. Date queries default to the last 30 days and reject spans `> 366` days or `from > to`.

### `GET /api/v1/analytics/disease-frequency` — `agronomist`, `admin`
- **Query**: `region`, `crop_type`, `from`, `to`.
- **Response `200 OK`**:
  ```json
  {
    "data": {
      "range": { "from": "2026-11-27T06:00:00.000Z", "to": "2026-12-27T06:00:00.000Z" },
      "total_scans": 5,
      "items": [
        { "label": "Early Blight", "category": "fungal", "count": 3, "percentage": 60, "avg_confidence": 0.8467, "escalated_count": 0 }
      ]
    }
  }
  ```

### `GET /api/v1/analytics/trends` — `agronomist`, `admin`
- **Query**: `interval` (`"day" | "week" | "month"`, default `"day"`), `region`, `crop_type`, `label`, `from`, `to`.
- **Response `200 OK`**:
  ```json
  {
    "data": {
      "interval": "day",
      "range": { "from": "2026-11-27T06:00:00.000Z", "to": "2026-12-27T06:00:00.000Z" },
      "points": [
        { "period": "2026-12-22T00:00:00.000Z", "label": "Early Blight", "region": "oromia", "count": 2 }
      ]
    }
  }
  ```

### `GET /api/v1/analytics/regions` — `agronomist`, `admin`
- **Query**: `crop_type`, `from`, `to`.
- **Response `200 OK`**:
  ```json
  {
    "data": {
      "range": { "from": "2026-11-27T06:00:00.000Z", "to": "2026-12-27T06:00:00.000Z" },
      "regions": [
        {
          "region": "oromia",
          "total_scans": 3,
          "diseased_scans": 3,
          "escalated_scans": 0,
          "affected_farm_count": 1,
          "dominant_condition": "Early Blight",
          "avg_humidity_pct": 84,
          "risk_level": "moderate"
        }
      ]
    }
  }
  ```

### `GET /api/v1/analytics/risk-alerts` — `agronomist`, `admin`
Sorted `high` severity first. Evaluates `pathogen_spike` and `weather_risk` rules dynamically.
- **Query**: `region` (optional), `window_days` (`1..30`, default `7`).
- **Response `200 OK`**:
  ```json
  {
    "data": {
      "window_days": 7,
      "generated_at": "2026-12-27T06:00:00.000Z",
      "alerts": [
        {
          "type": "pathogen_spike",
          "severity": "moderate",
          "region": "oromia",
          "title": "Pathogen spike detected: Early Blight in oromia",
          "message": "3 confirmed or detected \"Early Blight\" cases reported in oromia over the past 7 days, from a baseline of 0 cases.",
          "condition": "Early Blight",
          "metrics": { "current_count": 3, "previous_count": 0, "ratio": null },
          "thresholds": { "min_count": 3, "multiplier": 2, "window_days": 7 },
          "detected_at": "2026-12-27T06:00:00.000Z"
        },
        {
          "type": "weather_risk",
          "severity": "high",
          "region": "oromia",
          "title": "Weather-driven disease risk in oromia",
          "message": "Favorable outbreak conditions observed in oromia (last 7 days): average humidity 84%, precipitation probability 70%, temperature 23.4°C across 3 scan snapshots.",
          "metrics": { "avg_humidity_pct": 84, "avg_precip_prob_pct": 70, "avg_temp_c": 23.4, "sample_count": 3 },
          "thresholds": { "humidity_pct": 80, "rain_prob_pct": 60, "temp_min_c": 15, "temp_max_c": 30, "window_days": 7 },
          "detected_at": "2026-12-27T06:00:00.000Z"
        }
      ]
    }
  }
  ```

### `GET /api/v1/analytics/system-metrics` — **`admin` ONLY**
- **Response `200 OK`**:
  ```json
  {
    "data": {
      "uptime_seconds": 3600,
      "memory_mb": { "rss": 92.4, "heap_used": 41.2, "heap_total": 54.0 },
      "counts": {
        "users_by_role": { "farmer": 1, "agronomist": 1, "admin": 1 },
        "total_farms": 2,
        "total_scans": 5,
        "scans_last_24h": 3,
        "open_escalations": 1,
        "resolved_escalations": 1
      },
      "dependencies": {
        "database": "up",
        "cv_service": "up",
        "agent_service": "not_configured",
        "rag_service": "not_configured"
      },
      "generated_at": "2026-12-27T06:00:00.000Z"
    }
  }
  ```

---

## 9. Knowledge Base Proxy *(proxies to `rag-service`)*

### `GET /api/v1/knowledge/protocols` — `agronomist`, `admin`
- **Query**: `q` (max `300`), `crop` (max `60`), `condition` (max `120`), `growth_stage` (max `60`), `top_k` (`1..20`, default `5`).
- **Response `200 OK`**: `{ "data": <raw JSON response from rag-service GET /protocols> }`.

### `POST /api/v1/knowledge/documents` — **`admin` ONLY**
- **Content-Type**: `multipart/form-data`
  - `file` *(required)*: `application/pdf`, `text/plain`, or `text/markdown` (`<= 25 MB`)
  - `source_title` *(required, `2..255` chars)*
  - `source_url` *(optional URI)*, `crop`, `condition`, `growth_stage` *(optional)*
- **Response `201 Created`**: `{ "data": <raw JSON response from rag-service POST /ingest> }`.
- **Errors**: `400 DOCUMENT_REQUIRED`, `403`, `413 FILE_TOO_LARGE`, `415 UNSUPPORTED_DOCUMENT_TYPE`, `502`/`503`/`504`.

### `PUT /api/v1/knowledge/documents/:documentId` — **`admin` ONLY**
- **Content-Type**: `multipart/form-data` (at least `file` or one metadata field required)
  - Optional: `file`, `source_title`, `source_url`, `crop`, `condition`, `growth_stage`
- **Response `200 OK`**: `{ "data": <raw JSON response from rag-service PUT /documents/:documentId> }`.
