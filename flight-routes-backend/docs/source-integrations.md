# Source Integrations

## Included real sources
- OurAirports
  - `https://ourairports.com/data/airports.csv`
  - `https://ourairports.com/data/countries.csv`
- OpenFlights
  - `https://raw.githubusercontent.com/jpatokal/openflights/master/data/airlines.dat`
  - `https://raw.githubusercontent.com/jpatokal/openflights/master/data/routes.dat`
- Wikipedia + Wikidata (airport-scope route enrichment)
  - `https://en.wikipedia.org/w/api.php` (airport page sections and route tables)
  - `https://www.wikidata.org/wiki/Special:EntityData/{QID}.json` (IATA/ICAO resolution)

## Adding credentialed/commercial sources
1. Add env vars in `.env`.
2. Implement adapter auth/fetch in a new adapter class.
3. Register adapter in `AdapterRegistry`.
4. Map source-specific fields to normalized entities.
5. Keep provenance in `SourceRecord` with source URL/key and external IDs.

## Duration policy
- Keep duration from source when present (`sourced`).
- If absent and distance can be computed, estimate block time (`estimated`).
- If neither is available, store `unknown`.
