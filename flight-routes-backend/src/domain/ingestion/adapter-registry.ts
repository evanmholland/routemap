import { OpenFlightsAdapter } from "../adapters/openflights-adapter";
import { OurAirportsAdapter } from "../adapters/ourairports-adapter";
import { WikipediaRoutesAdapter } from "../adapters/wikipedia-routes-adapter";
import { SourceAdapter } from "../adapters/source-adapter";

export class AdapterRegistry {
  private readonly adapters: SourceAdapter[];

  constructor() {
    this.adapters = [new OurAirportsAdapter(), new OpenFlightsAdapter(), new WikipediaRoutesAdapter()];
  }

  all(): SourceAdapter[] {
    return this.adapters;
  }

  byNames(names?: string[]): SourceAdapter[] {
    if (!names || names.length === 0) {
      return this.adapters;
    }

    const lookup = new Set(names.map((name) => name.toLowerCase()));
    return this.adapters.filter((adapter) => lookup.has(adapter.getSourceName().toLowerCase()));
  }
}
