# Weather Activity Ranking Service

NestJS + GraphQL backend that ranks outdoor/indoor activities for a city over a configurable forecast window (1–16 days), using weather data from Open-Meteo.

## What it does

Given a city name and an optional number of days, it returns a ranked list of how suitable the weather is for:
- **Skiing** — snow, cold temperatures, manageable wind
- **Surfing** — ideal wind range, dry, warm (wave height proxied via wind; Open-Meteo free tier has no wave data)
- **Outdoor Sightseeing** — no rain, comfortable temperature, moderate UV
- **Indoor Sightseeing** — always viable (floor score 30), boosted by bad weather

Each day gets a 0–100 score per activity. The response includes a per-day ranking and the best day for each activity across the window.

## Stack

- **NestJS** — framework
- **GraphQL (code-first)** — API layer via `@nestjs/graphql` + Apollo
- **PostgreSQL 16** — storage
- **TypeORM** — ORM with explicit migration files
- **Jest** — unit tests

## Run with Docker (recommended)

```bash
docker-compose up --build
```

Service starts at `http://localhost:3000/graphql` once postgres is healthy.

## Run locally (existing postgres)

Requires the postgres container already running:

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
npm run start:dev
```

Migrations run automatically on startup (`migrationsRun: true`).

## GraphQL API

Open `http://localhost:3000/graphql` for the Apollo Sandbox.

```graphql
query {
  getActivityForecast(city: "London", days: 7) {
    city
    latitude
    longitude
    days {
      date
      ranking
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

`days` is optional (default 7, max 16 — Open-Meteo free tier limit).

## Tests

```bash
npm test              # unit tests (18 tests)
npm run test:cov      # with coverage
```

## Data strategy

**Read-through with 1-hour staleness window:**

1. Check DB for all requested dates for the location
2. Any date missing or older than 1 hour → fetch only the missing/stale range from Open-Meteo → upsert
3. Return from DB

First request for a new city is slower (geocode + fetch). Subsequent requests are fast DB reads. Open-Meteo updates hourly, so 1-hour TTL keeps data fresh without hammering the API.

## Assumptions

| # | Assumption |
|---|---|
| 1 | City name must be an **exact match** (case-insensitive). Fuzzy matches are rejected with a 404. Ambiguous names (e.g. "Springfield") return the first Open-Meteo result. |
| 2 | Surfing score uses **wind speed as a wave proxy** — Open-Meteo free tier doesn't include wave height. |
| 3 | Staleness window = **1 hour**, matching Open-Meteo's update cadence. |
| 4 | Max forecast = **16 days** (Open-Meteo free tier hard limit). Values above 16 are clamped. |
| 5 | Indoor sightseeing has a **floor score of 30** — it's always a valid option. |
| 6 | "Today + N-1 days" defines the window (Open-Meteo `forecast_days` default behaviour). |
