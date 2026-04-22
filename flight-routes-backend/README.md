# Flight Routes Backend

Production-minded TypeScript backend for the Flight Routes app, with:
- Fastify API
- PostgreSQL + Prisma data model
- BullMQ + Redis ingestion jobs
- Pluggable source adapters (real adapters included)
- Command router for structured and plain-language ingestion commands

## Stack choice
- **Fastify + TypeScript**: high-throughput API and low overhead.
- **PostgreSQL + Prisma**: reliable relational model for airports/routes/airlines + idempotent upserts.
- **BullMQ + Redis**: durable async ingestion/retry pipeline.
- **Zod**: request/config validation.

## What is implemented
- Full schema for `Airport`, `Airline`, `Route`, `ImportJob`, `SourceRecord`.
- Real airport ingestion via **OurAirports** (`airports.csv`, `countries.csv`).
- Real route + airline ingestion via **OpenFlights** (`routes.dat`, `airlines.dat`).
- Route enrichment via **Wikipedia + Wikidata** for airport-scope syncs (`sync-airport`):
  - parses airport page "Airlines and destinations" sections from English Wikipedia.
  - resolves destination airport IATA/ICAO codes via Wikidata item claims.
  - batches Wikipedia/Wikidata lookups and tolerates per-destination failures to keep partial route results.
- Duration strategy:
  - use sourced duration when available.
  - if missing: compute distance by haversine and estimate block time.
  - store `duration_source = sourced | estimated | unknown`.
- Idempotent import behavior:
  - airports dedupe by IATA/ICAO/FAA-LID and fallback normalized composite + coordinate proximity.
  - airlines dedupe by IATA/ICAO/normalized name+country.
  - routes dedupe by deterministic `dedupe_key` (`origin|destination|airline-or-none|routeType`).
- Source provenance (`SourceRecord`) for traceability and repeated import safety.
- Command layer for:
  - `seed-us`
  - `add-country france`
  - `add-country japan`
  - `add-major-international`
  - `refresh-routes us`
  - `refresh-routes france`
  - `sync-airport DFW`

## API endpoints
- `GET /health`
- `GET /airports/search?q=&limit=&offset=`
- `GET /airports/:id`
- `GET /airports/:id/routes?airlineId=&direction=outbound|inbound|both&limit=&offset=`
- `GET /airlines?q=&limit=&offset=`
- `POST /admin/import/seed-us`
- `POST /admin/import/add-country`
- `POST /admin/import/refresh`
- `POST /admin/import/command`
- `GET /admin/import/jobs/:id`

## Local setup
1. Copy env:
```bash
cp .env.example .env
```

2. Install deps:
```bash
npm install
```

3. Start infra:
```bash
docker compose up -d postgres redis
```

4. Generate Prisma client + run migration:
```bash
npm run prisma:generate
npm run prisma:migrate -- --name init
```

5. Run API and worker:
```bash
npm run dev
npm run dev:worker
```

## Command examples
```bash
npm run cli -- seed-us
npm run cli -- add-country france
npm run cli -- add-country japan
npm run cli -- add-major-international
npm run cli -- refresh-routes us
npm run cli -- refresh-routes france
npm run cli -- sync-airport DFW
npm run cli -- run "add airports in France"
npm run cli -- run "refresh routes for Texas"
```

## Source adapter notes and plug-in points
- Adapter interface: `src/domain/adapters/source-adapter.ts`
- Current adapters:
  - `ourairports-adapter.ts` (airports)
  - `openflights-adapter.ts` (airlines/routes)
  - `wikipedia-routes-adapter.ts` (airport-scope route enrichment)
- Add new provider by implementing the adapter interface and registering it in `adapter-registry.ts`.

### Realistic source caveats
- OpenFlights route feed does not provide duration. Durations are marked `estimated` when computed.
- Wikipedia route enrichment currently runs for airport scope jobs (`sync-airport`) to avoid broad crawl/rate-limit pressure.
- No routes are fabricated. If no source route exists, no route is created.
- If a source/API requires credentials, add adapter-specific env vars and implement auth logic inside that adapter.

## Deployment shape
- API and worker are separate processes.
- `docker-compose.yml` includes `api`, `worker`, `postgres`, `redis`.
- In production, run migrations (`prisma migrate deploy`) before deploying API/worker.
