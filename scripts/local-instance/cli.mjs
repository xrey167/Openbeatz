#!/usr/bin/env node
/**
 * Baut eine lokale OpenBeatz-Instanz auf: PostgreSQL, alle Migrationen, alle Daten von TicketPAY
 * und GET, Projektion in den OpenBeatz-Store, Identitätsauflösung und Prüfung.
 * Aufruf über `pnpm local:setup` (siehe docs/openbeatz-local-instance.md).
 *
 * Gedruckt werden nur Schrittnamen, Zähler und Datenbanknamen, nie ein Schlüssel, eine
 * Datenbank-URL oder ein personenbezogener Wert.
 */
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  buildDatabaseUrl,
  databaseNames,
  formatDuration,
  generateSecret,
  generatedSecretNames,
  missingCredentials,
  parseArguments,
  parseEnvironmentFile,
  parseIdentifierList,
  planSteps,
  stepNames,
  updateEnvironmentFile
} from "./library.mjs";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const environmentPath = join(repositoryRoot, ".env.local");
const environmentTemplatePath = join(repositoryRoot, "infra/local/env.local.example");
const composePath = join(repositoryRoot, "infra/local/compose.yml");
const stateDirectory = join(repositoryRoot, ".local-instance");
const statePath = join(stateDirectory, "state.json");
const noEnvironmentFile = join(stateDirectory, "keine-env-datei");
const defaultPort = "55432";
// Diese Werte dürfen statt aus .env.local auch aus der Umgebung kommen; sie werden nie in eine Datei geschrieben.
const overridableNames = [
  "TICKETPAY_API_KEY",
  "OPENBEATZ_GET_BEARER_TOKEN",
  "TICKETPAY_EVENT_IDS_JSON",
  "OPENBEATZ_GET_PROJECT_IDS_JSON",
  "TICKETPAY_EXPORT_FROM",
  "OPENBEATZ_STORE_TENANT_KEY"
];

const say = (message) => console.log(message);
const fail = (message) => {
  console.error(`\nFehler: ${message}`);
  process.exit(1);
};

const usage = `Lokale OpenBeatz-Instanz

  pnpm local:setup                 alles aufbauen (setzt bei einem Abbruch dort fort)
  pnpm local:setup --dry-run       nur anzeigen, was passieren würde
  pnpm local:status                Stand der Schritte und Zeilenzahlen aller Tabellen
  pnpm local:down                  PostgreSQL stoppen (die Daten bleiben erhalten)
  pnpm local:reset --yes           alles löschen: Container, Daten und Stand

Optionen für setup:
  --only schritt,schritt           nur diese Schritte, auch wenn sie schon fertig sind
  --skip schritt,schritt           diese Schritte überspringen
  --include analytics              optionalen Schritt mitlaufen lassen
  --force schritt,schritt          fertige Schritte erneut ausführen
  --events 118605,125447           nur diese TicketPAY-Events laden (Standard: alle)
  --projects <id>,<id>             nur diese GET-Projekte laden (Standard: alle)
  --sources ticketpay,get          nur eine Quelle verwenden (Standard: beide)
  --postgres-url postgresql://benutzer:kennwort@host:port
                                   eigenen PostgreSQL-Server statt Docker verwenden
  --database-prefix openbeatz_     Präfix der Datenbanknamen

Schritte: ${stepNames.join(", ")}`;

const readState = () => {
  if (!existsSync(statePath)) return { completed: {} };
  try {
    return JSON.parse(readFileSync(statePath, "utf8"));
  } catch {
    return { completed: {} };
  }
};

const writeState = (state) => {
  mkdirSync(stateDirectory, { recursive: true });
  writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`);
};

const runCommand = (command, commandArguments, environment) =>
  new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, commandArguments, {
      cwd: repositoryRoot,
      env: environment,
      stdio: "inherit"
    });
    child.on("error", rejectPromise);
    child.on("close", (code) => resolvePromise(code ?? 1));
  });

const commandSucceeds = async (command, commandArguments) => {
  try {
    const child = spawn(command, commandArguments, { cwd: repositoryRoot, stdio: "ignore" });
    return await new Promise((resolvePromise) => {
      child.on("error", () => resolvePromise(false));
      child.on("close", (code) => resolvePromise(code === 0));
    });
  } catch {
    return false;
  }
};

/** Loads `.env.local`, creates it from the template when it is missing and generates the secrets once. */
const prepareEnvironment = (options) => {
  const created = !existsSync(environmentPath);
  let text = created
    ? readFileSync(environmentTemplatePath, "utf8")
    : readFileSync(environmentPath, "utf8");
  let values = parseEnvironmentFile(text);
  const updates = {};
  for (const name of generatedSecretNames) {
    if ((values.get(name) ?? "").trim() === "") updates[name] = generateSecret();
  }
  if (Object.keys(updates).length > 0) {
    text = updateEnvironmentFile(text, updates);
    values = parseEnvironmentFile(text);
  }
  const changed = created || Object.keys(updates).length > 0;
  if (changed && !options.dryRun) {
    writeFileSync(environmentPath, text, { mode: 0o600 });
    chmodSync(environmentPath, 0o600);
    say(
      created
        ? "  .env.local angelegt (nur für dich lesbar, von Git ignoriert)."
        : `  ${Object.keys(updates).length} erzeugte Schlüssel in .env.local ergänzt.`
    );
  }
  const overrides = new Map();
  for (const name of overridableNames) {
    const fromProcess = (process.env[name] ?? "").trim();
    if (fromProcess !== "") overrides.set(name, fromProcess);
  }
  return { values, text, created, overrides };
};

const persistEnvironment = (context, updates) => {
  context.text = updateEnvironmentFile(context.text, updates);
  context.values = parseEnvironmentFile(context.text);
  writeFileSync(environmentPath, context.text, { mode: 0o600 });
  chmodSync(environmentPath, 0o600);
};

const buildContext = (options) => {
  const environmentContext = prepareEnvironment(options);
  const values = environmentContext.values;
  const port = values.get("OPENBEATZ_LOCAL_POSTGRES_PORT") ?? defaultPort;
  const postgresBaseUrl =
    options.postgresUrl ??
    `postgresql://postgres:${encodeURIComponent(values.get("OPENBEATZ_LOCAL_POSTGRES_PASSWORD") ?? "")}@127.0.0.1:${port}`;
  const names = databaseNames(options.databasePrefix);
  return {
    options,
    environmentContext,
    postgresBaseUrl,
    externalPostgres: options.postgresUrl !== undefined,
    names,
    urls: {
      ticketpayStore: buildDatabaseUrl(postgresBaseUrl, names.ticketpayStore),
      getStore: buildDatabaseUrl(postgresBaseUrl, names.getStore),
      openbeatzStore: buildDatabaseUrl(postgresBaseUrl, names.openbeatzStore)
    }
  };
};

const value = (context, name) =>
  (
    context.environmentContext.overrides.get(name) ??
    context.environmentContext.values.get(name) ??
    ""
  ).trim();

/** Environment of every child process. Secrets travel only through it, never through arguments or output. */
const childEnvironment = (context) => {
  const events =
    context.options.events ?? parseIdentifierList(value(context, "TICKETPAY_EVENT_IDS_JSON"));
  const projects =
    context.options.projects ??
    parseIdentifierList(value(context, "OPENBEATZ_GET_PROJECT_IDS_JSON"));
  const environment = {
    ...process.env,
    TICKETPAY_API_KEY: value(context, "TICKETPAY_API_KEY"),
    OPENBEATZ_GET_BEARER_TOKEN: value(context, "OPENBEATZ_GET_BEARER_TOKEN"),
    TICKETPAY_EXPORT_FROM: value(context, "TICKETPAY_EXPORT_FROM") || "2019-01-01T00:00:00Z",
    TICKETPAY_STORE_DATABASE_URL: context.urls.ticketpayStore,
    GET_STORE_DATABASE_URL: context.urls.getStore,
    OPENBEATZ_STORE_DATABASE_URL: context.urls.openbeatzStore,
    TICKETPAY_STORE_MIGRATIONS_DATABASE_URL: context.urls.ticketpayStore,
    GET_STORE_MIGRATIONS_DATABASE_URL: context.urls.getStore,
    OPENBEATZ_STORE_MIGRATIONS_DATABASE_URL: context.urls.openbeatzStore,
    OPENBEATZ_STORE_HMAC_SECRET: value(context, "OPENBEATZ_STORE_HMAC_SECRET"),
    OPENBEATZ_IDENTITY_HMAC_SECRET: value(context, "OPENBEATZ_IDENTITY_HMAC_SECRET"),
    OPENBEATZ_STORE_TENANT_KEY: value(context, "OPENBEATZ_STORE_TENANT_KEY") || "openbeatz"
  };
  if (events !== undefined) environment.TICKETPAY_EVENT_IDS_JSON = JSON.stringify(events);
  if (projects !== undefined) environment.OPENBEATZ_GET_PROJECT_IDS_JSON = JSON.stringify(projects);
  return environment;
};

const loadPostgresClient = () => {
  const requireFromStore = createRequire(
    join(repositoryRoot, "packages/openbeatz-store/package.json")
  );
  return requireFromStore("pg");
};

const connect = async (url, tenantKey) => {
  const { Client } = loadPostgresClient();
  const client = new Client({ connectionString: url });
  await client.connect();
  if (tenantKey !== undefined)
    await client.query("SELECT set_config('app.tenant_key', $1, false)", [tenantKey]);
  return client;
};

const waitForPostgres = async (context) => {
  const deadline = Date.now() + 120_000;
  for (;;) {
    try {
      const client = await connect(buildDatabaseUrl(context.postgresBaseUrl, "postgres"));
      await client.end();
      return;
    } catch (error) {
      if (Date.now() > deadline)
        throw new Error(`PostgreSQL antwortet nicht: ${error.code ?? error.message}`);
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 2000));
    }
  }
};

const composeArguments = (rest) => [
  "compose",
  "-f",
  composePath,
  "--env-file",
  environmentPath,
  ...rest
];

const sourceFlags = (context) => {
  const { sources } = context.options;
  if (sources.length === 2) return [];
  return [sources[0] === "ticketpay" ? "--only-ticketpay" : "--only-get"];
};

const steps = {
  async prerequisites(context, plan) {
    const major = Number.parseInt(process.versions.node.split(".")[0], 10);
    if (major < 22)
      throw new Error(`Node.js 22 oder neuer wird gebraucht, gefunden: ${process.versions.node}`);
    say(`  Node.js ${process.versions.node}`);
    if (!(await commandSucceeds("pnpm", ["--version"])))
      throw new Error("pnpm ist nicht installiert (corepack enable).");
    say("  pnpm gefunden");
    if (!context.externalPostgres) {
      if (!(await commandSucceeds("docker", ["compose", "version"]))) {
        throw new Error(
          "Docker mit dem Compose-Plugin wird gebraucht. Alternativ: --postgres-url postgresql://benutzer:kennwort@host:port"
        );
      }
      say("  Docker Compose gefunden");
    }
    const needsCredentials = plan.some((name) => ["discover", "load", "identity"].includes(name));
    if (needsCredentials) {
      const missing = missingCredentials(
        new Map(overridableNames.map((name) => [name, value(context, name)])),
        context.options.sources
      );
      if (missing.length > 0) {
        throw new Error(
          `In .env.local fehlen: ${missing.join(", ")}. Trage die Werte dort ein und starte pnpm local:setup erneut.`
        );
      }
      say("  Zugangsdaten für TicketPAY und GET vorhanden");
    }
  },

  async database(context) {
    if (!context.externalPostgres) {
      const code = await runCommand(
        "docker",
        composeArguments(["up", "-d", "--wait"]),
        process.env
      );
      if (code !== 0) throw new Error("docker compose up ist fehlgeschlagen.");
    }
    await waitForPostgres(context);
    const client = await connect(buildDatabaseUrl(context.postgresBaseUrl, "postgres"));
    try {
      for (const name of Object.values(context.names)) {
        const existing = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
        if (existing.rowCount === 0) {
          await client.query(`CREATE DATABASE "${name}"`);
          say(`  Datenbank ${name} angelegt`);
        } else {
          say(`  Datenbank ${name} vorhanden`);
        }
      }
    } finally {
      await client.end();
    }
  },

  async migrate(context) {
    const environment = childEnvironment(context);
    for (const packageName of ["ticketpay-store", "get-store", "openbeatz-store"]) {
      say(`  Migrationen ${packageName}`);
      const code = await runCommand(
        "pnpm",
        ["--filter", `@openbeatz/${packageName}`, "migrate"],
        environment
      );
      if (code !== 0) throw new Error(`Migration von ${packageName} ist fehlgeschlagen.`);
    }
  },

  async build(context) {
    const filters = [
      "source-store-loader",
      "openbeatz-projector",
      "identity-resolution",
      "openbeatz-analytics"
    ];
    const code = await runCommand(
      "pnpm",
      [...filters.flatMap((name) => ["--filter", `@openbeatz/${name}...`]), "build"],
      childEnvironment(context)
    );
    if (code !== 0) throw new Error("Der Build ist fehlgeschlagen.");
  },

  async discover(context) {
    const environment = childEnvironment(context);
    const updates = {};
    const useTicketpay = context.options.sources.includes("ticketpay");
    const useGet = context.options.sources.includes("get");
    if (useTicketpay && environment.TICKETPAY_EVENT_IDS_JSON === undefined) {
      const module = await import(
        pathToFileURL(join(repositoryRoot, "packages/ticketpay-client/dist/index.js")).href
      );
      const client = module.createTicketpayClient({ apiKey: environment.TICKETPAY_API_KEY });
      const identifiers = [];
      for await (const event of client.events.iterate({})) identifiers.push(String(event.id));
      if (identifiers.length === 0) throw new Error("TicketPAY hat keine Events geliefert.");
      updates.TICKETPAY_EVENT_IDS_JSON = JSON.stringify(identifiers);
      say(`  ${identifiers.length} TicketPAY-Events gefunden`);
    } else if (useTicketpay) {
      say("  TicketPAY-Events sind vorgegeben");
    }
    if (useGet && environment.OPENBEATZ_GET_PROJECT_IDS_JSON === undefined) {
      const module = await import(
        pathToFileURL(join(repositoryRoot, "packages/get-client/dist/index.js")).href
      );
      const client = module.createGetClient({
        bearerToken: environment.OPENBEATZ_GET_BEARER_TOKEN
      });
      const identifiers = [];
      for await (const project of client.projects.iterate()) identifiers.push(String(project.id));
      if (identifiers.length === 0) throw new Error("GET hat keine Projekte geliefert.");
      updates.OPENBEATZ_GET_PROJECT_IDS_JSON = JSON.stringify(identifiers);
      say(`  ${identifiers.length} GET-Projekte gefunden`);
    } else if (useGet) {
      say("  GET-Projekte sind vorgegeben");
    }
    if (Object.keys(updates).length > 0) persistEnvironment(context.environmentContext, updates);
  },

  async load(context) {
    const code = await runCommand(
      "node",
      [
        "packages/source-store-loader/dist/cli.cjs",
        "--env-file",
        noEnvironmentFile,
        ...sourceFlags(context)
      ],
      childEnvironment(context)
    );
    if (code !== 0) throw new Error("Der Ladelauf hat Fehler gemeldet (siehe Ausgabe oben).");
  },

  async project(context) {
    if (context.options.sources.length < 2) {
      say(
        "  Übersprungen: Der Projektor verlangt einen fertigen Lauf in beiden Quell-Stores und braucht beide Quellen."
      );
      return;
    }
    const code = await runCommand(
      "node",
      ["packages/openbeatz-projector/dist/cli.cjs", "--env-file", noEnvironmentFile],
      childEnvironment(context)
    );
    if (code !== 0) throw new Error("Der Projektor hat Fehler gemeldet (siehe Ausgabe oben).");
  },

  async identity(context) {
    if (context.options.sources.length < 2) {
      say(
        "  Übersprungen: Die Identitätsauflösung liest TicketPAY und GET und braucht beide Quellen."
      );
      return;
    }
    const code = await runCommand(
      "node",
      ["packages/identity-resolution/dist/cli.cjs", "--env-file", noEnvironmentFile],
      childEnvironment(context)
    );
    if (code === 2) {
      say(
        "  Hinweis: Die Identitätsauflösung meldet Konflikte zur Prüfung (Warteschlange im OpenBeatz-Store)."
      );
    } else if (code !== 0) {
      throw new Error("Die Identitätsauflösung hat Fehler gemeldet (siehe Ausgabe oben).");
    }
  },

  async analytics(context) {
    const code = await runCommand(
      "node",
      ["packages/openbeatz-analytics/dist/cli.cjs", "--env-file", noEnvironmentFile],
      childEnvironment(context)
    );
    if (code !== 0) {
      say(
        "  Die Analytics-Berechnung ist nicht gelaufen. Sie braucht eine freigegebene Berechnungsversion (Entscheidung F-P1);\n" +
          "  das Skript gibt sie nicht selbst frei."
      );
    }
  },

  async verify(context) {
    await printRowCounts(context);
  }
};

const printRowCounts = async (context) => {
  const tenantKey = value(context, "OPENBEATZ_STORE_TENANT_KEY") || "openbeatz";
  const stores = [
    ["TicketPAY-Store", context.urls.ticketpayStore, ["ticketpay"]],
    ["GET-Store", context.urls.getStore, ["get"]],
    [
      "OpenBeatz-Store",
      context.urls.openbeatzStore,
      ["openbeatz", "openbeatz_link", "openbeatz_ledger", "openbeatz_analytics", "openbeatz_sync"]
    ]
  ];
  for (const [label, url, schemas] of stores) {
    let client;
    try {
      client = await connect(url, tenantKey);
    } catch (error) {
      say(`  ${label}: nicht erreichbar (${error.code ?? error.message})`);
      continue;
    }
    try {
      const tables = await client.query(
        `SELECT table_schema, table_name FROM information_schema.tables
          WHERE table_type = 'BASE TABLE' AND table_schema = ANY($1) ORDER BY 1, 2`,
        [schemas]
      );
      say(`\n  ${label}: ${tables.rowCount} Tabellen`);
      let total = 0;
      for (const table of tables.rows) {
        const result = await client.query(
          `SELECT count(*)::bigint AS rows FROM "${table.table_schema}"."${table.table_name}"`
        );
        const rows = Number(result.rows[0].rows);
        total += rows;
        say(
          `    ${`${table.table_schema}.${table.table_name}`.padEnd(58)} ${String(rows).padStart(12)}`
        );
      }
      say(`    ${"Summe".padEnd(58)} ${String(total).padStart(12)}`);
    } finally {
      await client.end();
    }
  }
};

const showPlan = (plan, options, state) => {
  say("Geplante Schritte:");
  for (const name of plan) {
    const done = state.completed[name] !== undefined;
    const forced = options.only.includes(name) || options.force.includes(name);
    const note = done && !forced ? " (schon fertig, wird übersprungen)" : "";
    say(`  - ${name}${note}`);
  }
};

const runSetup = async (options) => {
  const plan = planSteps({ only: options.only, skip: options.skip, include: options.include });
  const state = readState();
  say("OpenBeatz lokale Instanz\n");
  showPlan(plan, options, state);
  if (options.dryRun) {
    say("\nTrockenlauf: nichts wurde geändert.");
    return;
  }
  say("");
  mkdirSync(stateDirectory, { recursive: true });
  // Der Loader liest die angegebene Umgebungsdatei ohne Existenzprüfung; sie bleibt absichtlich leer.
  writeFileSync(noEnvironmentFile, "");
  const context = buildContext(options);
  const startedAt = Date.now();
  for (const name of plan) {
    const forced =
      options.only.includes(name) || options.force.includes(name) || options.force.includes("all");
    if (state.completed[name] !== undefined && !forced) {
      say(`[${name}] schon fertig am ${state.completed[name]}, übersprungen`);
      continue;
    }
    say(`[${name}] beginnt`);
    const stepStartedAt = Date.now();
    try {
      await steps[name](context, plan);
    } catch (error) {
      fail(
        `Schritt ${name}: ${error.message}\nNach der Behebung setzt pnpm local:setup an dieser Stelle fort.`
      );
    }
    state.completed[name] = new Date().toISOString();
    writeState(state);
    say(`[${name}] fertig in ${formatDuration((Date.now() - stepStartedAt) / 1000)}\n`);
  }
  say(`Alles erledigt in ${formatDuration((Date.now() - startedAt) / 1000)}.`);
};

const runStatus = async (options) => {
  const state = readState();
  say("Schritte:");
  for (const name of stepNames) {
    say(`  ${name.padEnd(14)} ${state.completed[name] ?? "offen"}`);
  }
  const context = buildContext({ ...options, dryRun: true });
  await printRowCounts(context);
};

const runDown = async (options) => {
  if (options.postgresUrl !== undefined)
    return say("Ein eigener PostgreSQL-Server wird nicht von hier gestoppt.");
  const code = await runCommand("docker", composeArguments(["down"]), process.env);
  if (code !== 0) fail("docker compose down ist fehlgeschlagen.");
  say("PostgreSQL gestoppt, die Daten bleiben im Docker-Volume erhalten.");
};

const runReset = async (options) => {
  if (!options.confirmed) {
    fail(
      "reset löscht die lokale Datenbank und den Stand. Zur Bestätigung: pnpm local:reset --yes"
    );
  }
  if (options.postgresUrl !== undefined) {
    const context = buildContext({ ...options, dryRun: true });
    const client = await connect(buildDatabaseUrl(context.postgresBaseUrl, "postgres"));
    try {
      for (const name of Object.values(context.names))
        await client.query(`DROP DATABASE IF EXISTS "${name}"`);
    } finally {
      await client.end();
    }
    say("Datenbanken gelöscht.");
  } else {
    const code = await runCommand("docker", composeArguments(["down", "-v"]), process.env);
    if (code !== 0) fail("docker compose down -v ist fehlgeschlagen.");
    say("Container und Daten gelöscht.");
  }
  writeState({ completed: {} });
  say("Stand zurückgesetzt. .env.local bleibt erhalten, damit die HMAC-Schlüssel gleich bleiben.");
};

const main = async () => {
  let options;
  try {
    options = parseArguments(process.argv.slice(2));
  } catch (error) {
    fail(error.message);
  }
  if (!/^[a-z0-9_]*$/.test(options.databasePrefix))
    fail("--database-prefix darf nur a-z, 0-9 und _ enthalten.");
  try {
    switch (options.command) {
      case "help":
        say(usage);
        break;
      case "status":
        await runStatus(options);
        break;
      case "down":
        await runDown(options);
        break;
      case "reset":
        await runReset(options);
        break;
      default:
        await runSetup(options);
    }
  } catch (error) {
    fail(error.message);
  }
};

await main();
