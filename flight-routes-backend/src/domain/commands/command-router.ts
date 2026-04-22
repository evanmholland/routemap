import { ScopeType } from "@prisma/client";
import { ImportDispatcherService } from "../jobs/import-dispatcher.service";
import { stateCodeFromInput } from "../utils/us-states";
import { resolveCountryCode } from "../utils/country-codes";

export type ParsedCommand =
  | { type: "seed-us"; includeMajorInternational: boolean }
  | { type: "add-country"; country: string }
  | { type: "add-major-international" }
  | { type: "refresh-routes"; scopeType: ScopeType; scopeValue: string }
  | { type: "sync-airport"; airportCode: string };

export function parseCommand(input: string): ParsedCommand {
  const raw = input.trim();
  if (!raw) {
    throw new Error("Command cannot be empty");
  }

  const tokens = raw.split(/\s+/);
  const [root] = tokens;

  if (root === "seed-us") {
    return { type: "seed-us", includeMajorInternational: true };
  }

  if (root === "add-country") {
    const country = tokens.slice(1).join(" ").trim();
    if (!country) {
      throw new Error("add-country requires a country value, e.g. add-country france");
    }
    return { type: "add-country", country };
  }

  if (root === "add-major-international") {
    return { type: "add-major-international" };
  }

  if (root === "refresh-routes") {
    const target = tokens.slice(1).join(" ").trim();
    if (!target) {
      throw new Error("refresh-routes requires a target scope, e.g. refresh-routes us");
    }
    const inferred = inferScope(target);
    return { type: "refresh-routes", scopeType: inferred.scopeType, scopeValue: inferred.scopeValue };
  }

  if (root === "sync-airport") {
    const airportCode = tokens[1]?.trim().toUpperCase();
    if (!airportCode) {
      throw new Error("sync-airport requires an airport code, e.g. sync-airport DFW");
    }
    return { type: "sync-airport", airportCode };
  }

  return parsePlainLanguage(raw);
}

export async function executeParsedCommand(command: ParsedCommand, commandText: string) {
  const dispatcher = new ImportDispatcherService();

  switch (command.type) {
    case "seed-us":
      return dispatcher.enqueueSeedUs(command.includeMajorInternational, commandText);
    case "add-country":
      return dispatcher.enqueueAddCountry(command.country, commandText);
    case "add-major-international":
      return dispatcher.enqueueAddMajorInternational(commandText);
    case "refresh-routes":
      return dispatcher.enqueueRefresh(command.scopeType, command.scopeValue, commandText);
    case "sync-airport":
      return dispatcher.enqueueAirportSync(command.airportCode, commandText);
    default:
      throw new Error("Unsupported command");
  }
}

function parsePlainLanguage(input: string): ParsedCommand {
  const normalized = input.trim().toLowerCase();

  if (normalized === "seed us" || normalized === "seed-us") {
    return { type: "seed-us", includeMajorInternational: true };
  }

  const addCountryMatch = normalized.match(/^add\s+airports\s+in\s+(.+)$/i);
  if (addCountryMatch) {
    return { type: "add-country", country: addCountryMatch[1].trim() };
  }

  const refreshMatch = normalized.match(/^refresh\s+routes\s+for\s+(.+)$/i);
  if (refreshMatch) {
    const inferred = inferScope(refreshMatch[1].trim());
    return { type: "refresh-routes", scopeType: inferred.scopeType, scopeValue: inferred.scopeValue };
  }

  const syncMatch = normalized.match(/^sync\s+airport\s+([a-z0-9]{3,4})$/i);
  if (syncMatch) {
    return { type: "sync-airport", airportCode: syncMatch[1].toUpperCase() };
  }

  throw new Error(`Could not parse command: ${input}`);
}

function inferScope(value: string): { scopeType: ScopeType; scopeValue: string } {
  const clean = value.trim();
  if (!clean) {
    return { scopeType: ScopeType.nationwide, scopeValue: "US" };
  }

  if (["us", "usa", "united states", "united states of america"].includes(clean.toLowerCase())) {
    return { scopeType: ScopeType.nationwide, scopeValue: "US" };
  }

  const stateCode = stateCodeFromInput(clean);
  if (stateCode) {
    return { scopeType: ScopeType.state, scopeValue: stateCode };
  }

  if (clean.length === 2) {
    return { scopeType: ScopeType.country, scopeValue: clean.toUpperCase() };
  }

  const resolvedCountryCode = resolveCountryCode(clean);
  if (resolvedCountryCode) {
    return { scopeType: ScopeType.country, scopeValue: resolvedCountryCode };
  }

  return { scopeType: ScopeType.country, scopeValue: clean };
}
