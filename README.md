# Weather Activity Ranking Service

A backend service that takes a city name and ranks how good the next N days (default 7, max 16) will be for four activities — **Skiing**, **Surfing**, **Outdoor Sightseeing**, and **Indoor Sightseeing** — using live weather data from [Open-Meteo](https://open-meteo.com/).

Built as a take-home exercise. The focus was on the data strategy, scoring logic, persistence design, and production-quality structure rather than volume.

---

## How I worked

### Thought process (unpolished)

The first question was: **how do you persist weather data without calling the API on every request, while keeping it fresh?**

I considered two approaches before committing:

**Option 1 — ETL pipeline**
Pre-provision data for a fixed set of served cities. A scheduled job runs on Open-Meteo's update cadence and pushes fresh data into the DB. The API layer only ever reads from the DB — zero latency on requests.

_Why I didn't go with this:_ ETL adds operational overhead — you need to know which cities to serve upfront, manage the pipeline lifecycle, handle failures between pipeline runs, and the system isn't self-serve. A user querying a new city would get nothing until the next ETL cycle. For an exercise with unknown city inputs, this felt like over-engineering the wrong layer.

**Option 2 — Read-through cache with per-record staleness (what I built)**
Check the DB first. If records are fresh enough, return them. If any are missing or stale, fetch only what's needed from Open-Meteo, upsert, and return.

_Trade-off I accepted:_ The first request for a new city will be slower — it has to geocode and fetch before responding (~1–1.5s). All subsequent requests are DB reads (~50ms). I think this is the right call for a self-serve API: it scales to any city automatically, and the latency hit is one-time per city, not per user.

_Staleness concern:_ Read-through can serve stale data if the threshold is too high, or hammer the API if too low. I set it to 1 hour, matching Open-Meteo's update cadence. The per-record check (not per-city) means I only re-fetch the specific dates that have aged out — if day 3 of a 7-day window is stale, I fetch 3 days from Open-Meteo, not 7.

### Decisions made along the way

- **Exact city name matching** — Open-Meteo geocoding returns fuzzy results. I considered accepting the best match but decided against it: silently mapping "Londoon" to London feels wrong for an API. Better to fail loudly with a clear error. Logged as `city_not_found` in production.

- **Scoring design** — Finalized each scorer as a pure function (0–100) with additive point bands rather than a weighted formula. Point bands are more readable and easier to tune. Each scorer is unit-tested in isolation with edge-case inputs.

- **Variable days** — Originally hardcoded to 7. Changed to a query parameter after realising there's no reason to lock it — the API and DB both support any window. Capped at 16 (Open-Meteo free tier limit).

- **Indoor sightseeing floor** — I almost made indoor score 0 on a clear day. Then I thought: you'd go to a museum on a sunny day too. Floor of 30 felt honest.

- **Surfing without wave data** — Open-Meteo free tier has no wave height. I could have scored surfing 0 always (honest but useless) or used a proxy (useful but imperfect). I used wind speed as a proxy for offshore wind conditions and documented the assumption clearly. This is the right call for an exercise — a production version would integrate a marine API.

- **TypeORM over Prisma** — NestJS DI integrates cleanly with TypeORM, and I needed `ON CONFLICT DO UPDATE` for the upsert. TypeORM's `createQueryBuilder` makes this straightforward. Prisma would have required a raw query for the same upsert.

### What I'd do differently with more time

- Replace wind proxy for surfing with a marine forecast API (Stormglass or similar)
- Add a proper TTL configuration (env var for `STALE_THRESHOLD_HOURS`)
- E2E test suite hitting a real test database
- Rate limiting on the GraphQL endpoint
- Request ID propagation through all log lines for correlation

---

## Stack

| Layer | Technology |
|---|---|
| Framework | NestJS |
| API | GraphQL (code-first, Apollo) |
| Database | PostgreSQL 16 |
| ORM | TypeORM with explicit migration files |
| HTTP client | Axios |
| Tests | Jest (unit, mocked boundaries) |
| Containerisation | Docker multi-stage + docker-compose |

---

## How to run

### Option 1 — Docker (recommended, full stack)

```bash
docker compose up --build
```

- Starts postgres and the app together
- Postgres health check gates app startup
- Migrations run automatically on boot
- GraphQL at `http://localhost:3000/graphql`

### Option 2 — Local (existing postgres)

Start postgres first:

```bash
docker run -d \
  --name weather-postgres \
  -e POSTGRES_USER=postgres \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=weather_service \
  -p 5432:5432 \
  -v weather-postgres-data:/var/lib/postgresql/data \
  postgres:16-alpine
```

Then:

```bash
cp .env.example .env
npm install
npm run build
node dist/main.js
```

### Environment variables

```env
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=postgres
DB_NAME=weather_service
NODE_ENV=development
PORT=3000

# Open-Meteo (no API key required — free tier)
OPEN_METEO_GEOCODING_URL=https://geocoding-api.open-meteo.com/v1
OPEN_METEO_FORECAST_URL=https://api.open-meteo.com/v1
```

---

## GraphQL API

Single query, no mutations.

```graphql
query {
  getActivityForecast(city: "London", days: 7) {
    city
    latitude
    longitude
    days {
      date
      ranking          # activities sorted best → worst for that day
      scores {
        skiing
        surfing
        outdoorSightseeing
        indoorSightseeing
      }
    }
    bestDayPerActivity {
      activity
      date
      score
    }
  }
}
```

**Arguments:**
- `city` — exact city name (case-insensitive). Fuzzy matches are rejected with a clear error.
- `days` — optional integer, 1–16 (default 7). Capped at 16 by the Open-Meteo free tier.

**Example errors:**

```json
// Unknown city
{ "errors": [{ "message": "City \"Londoon\" not found.", "extensions": { "code": "NOT_FOUND" } }] }

// Open-Meteo down
{ "errors": [{ "message": "Open-Meteo Forecast unavailable: host unreachable (ENOTFOUND)", "extensions": { "code": "THIRD_PARTY_ERROR", "status": 502 } }] }
```

---

## Database schema

### `locations`

Stores geocoded cities. Populated on first request for a city, reused on all subsequent requests.

```sql
CREATE TABLE locations (
  id         SERIAL PRIMARY KEY,
  "cityName" VARCHAR NOT NULL UNIQUE,
  latitude   FLOAT   NOT NULL,
  longitude  FLOAT   NOT NULL,
  country    VARCHAR,
  "createdAt" TIMESTAMP NOT NULL DEFAULT now()
);
```

### `weather_records`

One row per city per forecast date. Unique constraint on `(location_id, forecast_date)` — upsert on conflict.

```sql
CREATE TABLE weather_records (
  id                SERIAL PRIMARY KEY,
  location_id       INTEGER NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  forecast_date     DATE    NOT NULL,
  temperature_max   FLOAT   NOT NULL,
  temperature_min   FLOAT   NOT NULL,
  precipitation_sum FLOAT   NOT NULL,
  snowfall_sum      FLOAT   NOT NULL,
  wind_speed_max    FLOAT   NOT NULL,
  uv_index_max      FLOAT   NOT NULL,
  weather_code      INTEGER NOT NULL,
  fetched_at        TIMESTAMP NOT NULL DEFAULT now(),
  CONSTRAINT UQ_weather_location_date UNIQUE (location_id, forecast_date)
);

CREATE INDEX IDX_weather_location_date ON weather_records (location_id, forecast_date);
```

---

## Data saving strategy

### Read-through with per-record staleness check

Every request follows this flow:

```
1. Resolve city
   └─ check locations table for exact cityName match
      ├─ HIT  → use existing lat/long
      └─ MISS → geocode via Open-Meteo → persist → use

2. Load weather records for date range from DB
   └─ SELECT WHERE location_id = ? AND forecast_date IN (day1..dayN)

3. Per-record staleness check (1-hour threshold)
   └─ for each record: age = now - fetched_at
      ├─ age < 1h → FRESH → keep in memory
      └─ age ≥ 1h → STALE → mark for re-fetch

4. Identify missing dates (no DB row at all)

5. Delta fetch (only if stale or missing dates exist)
   └─ compute furthest stale/missing date index
   └─ fetch that many days from Open-Meteo (not the full window)
   └─ UPSERT all returned records (ON CONFLICT DO UPDATE)
   └─ re-read from DB

6. Score + rank → return
```

### Why this approach

| Concern | Decision |
|---|---|
| Fresh data | Staleness checked **per record**, not per city. Five days can be fresh while two are stale. |
| API efficiency | Delta fetch: only fetch as many days as needed to cover the furthest stale/missing date. |
| First request latency | Accepted — new city must geocode + fetch (~1–1.5s). All subsequent requests are DB reads (~50ms). |
| Stale reads | Not possible. Stale records are always re-fetched before returning. |
| Concurrent requests | Upsert (`ON CONFLICT DO UPDATE`) is idempotent — concurrent fetches for the same city/date just overwrite each other harmlessly. |
| Open-Meteo constraint | The API always returns a window from today, so we can't fetch a single arbitrary date. The delta logic computes the minimum window needed. |

### Staleness window

**1 hour** — matches Open-Meteo's update cadence. Configurable as `STALE_THRESHOLD_MS` in `weather.service.ts`.

---

## Scoring logic

Each activity receives a **0–100 score** derived from Open-Meteo daily variables. Scores are independent and do not trade off against each other.

### Variables used

| Variable | Open-Meteo field |
|---|---|
| Max temperature | `temperature_2m_max` |
| Min temperature | `temperature_2m_min` |
| Precipitation | `precipitation_sum` (mm) |
| Snowfall | `snowfall_sum` (cm) |
| Max wind speed | `wind_speed_10m_max` (km/h) |
| UV index | `uv_index_max` |
| Weather code | `weather_code` (WMO standard) |

### Skiing (0–100)

| Signal | Points |
|---|---|
| `snowfall_sum ≥ 5cm` | +40 |
| `snowfall_sum ≥ 1cm` (partial) | +20 |
| `temperature_max ≤ 0°C` | +20 |
| `temperature_max ≤ 2°C` (partial) | +10 |
| `wind_speed_max < 40 km/h` | +20 |
| `wind_speed_max < 60 km/h` (partial) | +10 |
| `weather_code` in snow codes (71–77, 85–86) | +20 |

### Surfing (0–100)

> **Assumption:** Open-Meteo free tier has no wave height data. Wind speed is used as a proxy for surf quality — 15–30 km/h represents ideal offshore wind.

| Signal | Points |
|---|---|
| `wind_speed_max` 15–30 km/h (ideal) | +40 |
| `wind_speed_max` 10–40 km/h (acceptable) | +20 |
| `precipitation_sum < 2mm` | +20 |
| `precipitation_sum < 5mm` (partial) | +10 |
| `temperature_max ≥ 20°C` | +20 |
| `temperature_max ≥ 15°C` (partial) | +10 |
| `weather_code` clear/partly cloudy (0–2) | +20 |

### Outdoor Sightseeing (0–100)

| Signal | Points |
|---|---|
| `precipitation_sum < 1mm` | +30 |
| `precipitation_sum < 3mm` (partial) | +15 |
| `temperature_max` 15–25°C | +30 |
| `temperature_max` 10–30°C (partial) | +15 |
| `uv_index_max` 3–6 (pleasant, not scorching) | +20 |
| `uv_index_max` outside that range but ≤ 8 | +10 |
| `weather_code` clear/partly cloudy (0–2) | +20 |

### Indoor Sightseeing (0–100, floor = 30)

Museums, galleries, and cultural sites are always a valid option. Floor score of 30 applies even on perfect days.

| Signal | Points |
|---|---|
| Base floor | 30 |
| `precipitation_sum ≥ 10mm` | +40 |
| `precipitation_sum ≥ 5mm` (partial) | +25 |
| `precipitation_sum ≥ 2mm` (partial) | +10 |
| `weather_code` in rain or snow codes | +30 |

### Ranking

Per day: activities sorted descending by score. Ties preserve insertion order.
Union response: `bestDayPerActivity` finds the single highest-scoring day per activity across the window.

---

## Module structure

```
src/
├── app.module.ts                  # root: TypeORM + GraphQL + ConfigModule
├── main.ts                        # bootstrap, global pipes + filters + interceptors
├── data-source.ts                 # TypeORM DataSource for CLI migrations
│
├── common/
│   ├── open-meteo.client.ts       # Axios wrapper: geocode + fetchForecast
│   ├── errors.ts                  # ThirdPartyServiceError, GeocodingServiceError, ForecastServiceError
│   ├── http-exception.filter.ts   # global GraphQL exception filter
│   └── logging.interceptor.ts     # global request/response/failure logger
│
├── location/
│   ├── location.entity.ts         # TypeORM entity (locations table)
│   ├── location.service.ts        # resolveCity: DB lookup → geocode → persist
│   ├── location.module.ts
│   └── location.service.spec.ts   # unit tests (mocked repo + client)
│
├── weather/
│   ├── weather-record.entity.ts   # TypeORM entity (weather_records table)
│   ├── weather.service.ts         # getRecordsForLocation: staleness check → delta fetch → upsert
│   ├── weather.module.ts
│   └── weather.service.spec.ts    # unit tests (mocked repo + client)
│
├── activity/
│   ├── activity.resolver.ts       # GraphQL resolver: getActivityForecast(city, days)
│   ├── activity.service.ts        # orchestrates location → weather → score → rank
│   ├── scoring.service.ts         # pure scoring functions (0–100 per activity)
│   ├── activity.module.ts
│   ├── scoring.service.spec.ts    # unit tests for all scoring functions
│   └── dto/
│       └── activity-forecast.type.ts  # GraphQL output types
│
└── migrations/
    ├── 1700000000000-CreateLocationsTable.ts
    └── 1700000000001-CreateWeatherRecordsTable.ts
```

---

## Logging

All logs use NestJS structured logger. Every failure path has an explicit log before throwing.

### Log levels

| Level | When |
|---|---|
| `LOG` | Normal operation — request entry/exit, cache hits/misses, geocode results, fetch/upsert counts, best-day results |
| `DEBUG` | Verbose detail — per-record staleness age, per-date upsert confirmation, per-day score breakdown |
| `WARN` | Non-fatal issues — city name rejected (no exact match), zero records returned |
| `ERROR` | Failures — DB errors, Open-Meteo errors (with stack trace), unhandled exceptions |

### Example log trace (full request flow)

```
LOG  [GraphQL]          → getActivityForecast args={"city":"Tokyo","days":5}
LOG  [LocationService]  [resolveCity] looking up city="Tokyo"
LOG  [LocationService]  [resolveCity] cache miss city="Tokyo" — geocoding
LOG  [OpenMeteoClient]  [geocode] city="Tokyo"
LOG  [OpenMeteoClient]  [geocode] resolved city="Tokyo" lat=35.6895 lon=139.69171 country="Japan"
LOG  [LocationService]  [resolveCity] persisting city="Tokyo" lat=35.6895 lon=139.69171
LOG  [LocationService]  [resolveCity] saved location id=3 city="Tokyo"
LOG  [WeatherService]   [getRecords] city="Tokyo" id=3 days=5 range=2026-07-22..2026-07-26
LOG  [WeatherService]   [getRecords] city="Tokyo" total=5 fresh=0 stale=0 missing=5
LOG  [WeatherService]   [getRecords] missing dates: [2026-07-22, 2026-07-23, ...]
LOG  [WeatherService]   [getRecords] delta fetch city="Tokyo" stale/missing=[...] fetchDays=5
LOG  [WeatherService]   [fetchAndUpsert] calling Open-Meteo city="Tokyo" days=5
LOG  [OpenMeteoClient]  [forecast] lat=35.6895 lon=139.69171 days=5
LOG  [OpenMeteoClient]  [forecast] received 5 days lat=35.6895 lon=139.69171
LOG  [WeatherService]   [fetchAndUpsert] upserting 5 records city="Tokyo"
DEBUG [WeatherService]  [fetchAndUpsert] upserted date=2026-07-22 city="Tokyo"
...
LOG  [WeatherService]   [getRecords] refresh complete city="Tokyo" records=5
LOG  [ActivityService]  [getForecast] scoring 5 days for city="Tokyo"
DEBUG [ActivityService] [score] date=2026-07-22 skiing=20 surfing=40 outdoor=30 indoor=30 top=surfing
...
LOG  [ActivityService]  [getForecast] best_day activity=surfing date=2026-07-26 score=60
LOG  [GraphQL]          ← getActivityForecast completed in 1316ms
```

### Failure log examples

```
# Open-Meteo unreachable
ERROR [OpenMeteoClient] [forecast] FAILED lat=51.5 lon=-0.1 reason="host unreachable (ENOTFOUND)"
ERROR [GlobalExceptionFilter] [third_party_failure] service="Open-Meteo Forecast" status=502

# City not found  
WARN  [OpenMeteoClient] [geocode] city_not_found input="Londoon" apiReturned=null
WARN  [LocationService] [resolveCity] city_rejected city="Londoon" reason="no_exact_match"
ERROR [GraphQL] ✗ getActivityForecast failed after 1004ms — City "Londoon" not found.

# DB failure
ERROR [WeatherService] [getRecords] DB read failed city="London"
      <stack trace>
```

---

## Tests

```bash
npm test              # run all unit tests
npm run test:cov      # with coverage report
```

**18 tests across 3 suites:**

### `scoring.service.spec.ts` (10 tests)
Tests each scoring function in isolation with controlled weather inputs.
- `scoreSkiing`: max score with heavy snow + cold + snow weather code; zero for warm dry day; partial for light snow
- `scoreSurfing`: max for ideal wind range + dry + warm + clear; low for heavy rain + cold + storm
- `scoreOutdoorSightseeing`: max for dry + comfortable temp + moderate UV + clear; degrades with rain
- `scoreIndoorSightseeing`: floor of 30 always enforced; higher in heavy rain; capped at 100
- `rankActivities`: sorted descending by score
- `scoreAll`: returns all four activity keys

### `location.service.spec.ts` (3 tests)
Mocks TypeORM repository and OpenMeteoClient.
- Returns existing location from DB without calling geocode
- Geocodes and persists a new city when not in DB
- Throws `NotFoundException` for unknown city (geocode returns null)

### `weather.service.spec.ts` (5 tests)
Mocks TypeORM repository and OpenMeteoClient.
- Returns DB records when all 7 days are fresh (no API call)
- Calls Open-Meteo and upserts when records are missing
- Passes correct `days` parameter to `fetchForecast`
- Supports variable day count (16 days)
- Verifies fetch is triggered with correct city coordinates

---

## Assumptions

| # | Assumption | Reasoning |
|---|---|---|
| 1 | **Exact city name match** | Open-Meteo geocoding returns fuzzy matches. Accepting them would silently serve the wrong city (e.g. "Londoon" → London). Rejected with `NOT_FOUND`. |
| 2 | **Surfing uses wind as wave proxy** | Open-Meteo free tier has no wave height data. Wind speed 15–30 km/h is used as an offshore wind proxy. Noted in scoring logic. |
| 3 | **Staleness window = 1 hour** | Open-Meteo updates its forecast data hourly. Matching this cadence avoids serving stale data without hammering the API. |
| 4 | **Max 16 days** | Open-Meteo free tier hard limit. Values above 16 are clamped at the client. |
| 5 | **Indoor sightseeing floor = 30** | Cultural activities (museums, galleries) are weather-independent. A floor score prevents them from appearing unviable even on perfect days. |
| 6 | **Forecast window = today + N−1 days** | Matches Open-Meteo's `forecast_days` behaviour (day 0 = today). |
| 7 | **No mutation endpoints** | This is a read-only forecasting service. All writes are internal (triggered by reads). No CRUD API surface needed. |
| 8 | **TypeORM over Prisma** | TypeORM integrates natively with NestJS DI and supports `createQueryBuilder` for the `ON CONFLICT DO UPDATE` upsert needed here. |
