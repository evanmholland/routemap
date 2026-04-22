import { Command } from "commander";
import { ScopeType } from "@prisma/client";
import { executeParsedCommand, parseCommand } from "./domain/commands/command-router";
import { ImportDispatcherService } from "./domain/jobs/import-dispatcher.service";

const program = new Command();
const dispatcher = new ImportDispatcherService();

program
  .name("flight-routes")
  .description("Flight routes ingestion command layer")
  .version("1.0.0");

program
  .command("seed-us")
  .option("--no-major-international", "Do not include major international airports")
  .action(async (options: { majorInternational: boolean }) => {
    const result = await dispatcher.enqueueSeedUs(Boolean(options.majorInternational), "seed-us");
    logDispatch(result);
  });

program.command("add-country <country>").action(async (country: string) => {
  const result = await dispatcher.enqueueAddCountry(country, `add-country ${country}`);
  logDispatch(result);
});

program.command("add-major-international").action(async () => {
  const result = await dispatcher.enqueueAddMajorInternational("add-major-international");
  logDispatch(result);
});

program
  .command("refresh-routes <scope>")
  .option("--scope-type <scopeType>", "country|state|region|nationwide|airport|refresh")
  .action(async (scope: string, options: { scopeType?: string }) => {
    const scopeType = (options.scopeType as ScopeType | undefined) ?? ScopeType.refresh;
    const result = await dispatcher.enqueueRefresh(scopeType, scope, `refresh-routes ${scope}`);
    logDispatch(result);
  });

program.command("sync-airport <code>").action(async (code: string) => {
  const result = await dispatcher.enqueueAirportSync(code.toUpperCase(), `sync-airport ${code}`);
  logDispatch(result);
});

program
  .command("run <commandText...>")
  .description("Parse either structured or plain-language command text")
  .action(async (parts: string[]) => {
    const commandText = parts.join(" ").trim();
    const parsed = parseCommand(commandText);
    const result = await executeParsedCommand(parsed, commandText);
    logDispatch(result);
  });

program.parseAsync(process.argv).catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});

function logDispatch(result: { importJobId: string; queueJobId: string }) {
  console.log(
    JSON.stringify(
      {
        status: "queued",
        importJobId: result.importJobId,
        queueJobId: result.queueJobId
      },
      null,
      2
    )
  );
}
