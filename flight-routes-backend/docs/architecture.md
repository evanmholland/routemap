# Architecture

## Runtime components
- `src/main.ts`: Fastify API process
- `src/worker.ts`: BullMQ worker process
- `src/domain/jobs/import-queue.ts`: queue + Redis connection

## Ingestion flow
1. API/CLI enqueues import task (`ImportDispatcherService`).
2. Worker pulls queue job and loads DB `ImportJob` payload.
3. `ImportOrchestratorService` runs adapters by scope.
4. Normalize -> dedupe -> upsert airports, airlines, routes.
5. Write provenance to `SourceRecord` and progress logs/stats to `ImportJob`.

## Idempotency strategy
- Deterministic matching + unique keys + upsert/update-on-match.
- Route direction preserved by dedupe key ordering.
- Re-running imports updates `last_seen_at` and metadata without duplicates.
