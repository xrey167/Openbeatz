import { randomBytes } from "node:crypto";

/** Names of the steps in the order they run. */
export const stepNames = [
  "prerequisites",
  "database",
  "migrate",
  "build",
  "discover",
  "load",
  "project",
  "identity",
  "analytics",
  "verify"
];

/** Steps that are skipped unless they are asked for explicitly. */
export const optionalStepNames = ["analytics"];

/** Variables the user has to provide; they are never generated and never printed. */
export const requiredCredentialNames = ["TICKETPAY_API_KEY", "OPENBEATZ_GET_BEARER_TOKEN"];

/** Variables the script generates once and keeps stable, because the stored HMACs depend on them. */
export const generatedSecretNames = [
  "OPENBEATZ_STORE_HMAC_SECRET",
  "OPENBEATZ_IDENTITY_HMAC_SECRET",
  "OPENBEATZ_LOCAL_POSTGRES_PASSWORD"
];

/** Parses `NAME=value` lines; comments and empty lines are ignored, surrounding quotes are removed. */
export const parseEnvironmentFile = (text) => {
  const values = new Map();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const separatorIndex = line.indexOf("=");
    if (separatorIndex <= 0) continue;
    const name = line.slice(0, separatorIndex).trim();
    let value = line.slice(separatorIndex + 1).trim();
    const quoted =
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")));
    if (quoted) value = value.slice(1, -1);
    values.set(name, value);
  }
  return values;
};

/** Replaces the value of existing variables and appends new ones; everything else stays untouched. */
export const updateEnvironmentFile = (text, updates) => {
  const remaining = new Map(Object.entries(updates));
  const lines = text === "" ? [] : text.replace(/\n$/, "").split(/\r?\n/);
  const result = lines.map((line) => {
    const separatorIndex = line.indexOf("=");
    if (separatorIndex <= 0 || line.trim().startsWith("#")) return line;
    const name = line.slice(0, separatorIndex).trim();
    if (!remaining.has(name)) return line;
    const value = remaining.get(name);
    remaining.delete(name);
    return `${name}=${value}`;
  });
  for (const [name, value] of remaining) result.push(`${name}=${value}`);
  return `${result.join("\n")}\n`;
};

/** A 256-bit secret as 64 hexadecimal characters (the stores require at least 32 characters). */
export const generateSecret = () => randomBytes(32).toString("hex");

/** Puts a database name into a PostgreSQL base URL and keeps its credentials and query string. */
export const buildDatabaseUrl = (baseUrl, databaseName) => {
  const url = new URL(baseUrl);
  url.pathname = `/${databaseName}`;
  return url.toString();
};

/** Database names of the three stores, all with the same prefix. */
export const databaseNames = (prefix) => ({
  ticketpayStore: `${prefix}ticketpay_store`,
  getStore: `${prefix}get_store`,
  openbeatzStore: `${prefix}store`
});

/** Reads a JSON list of non-empty strings; an unset or malformed value gives `undefined`. */
export const parseIdentifierList = (value) => {
  if (value === undefined || value.trim() === "") return undefined;
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return undefined;
    const identifiers = parsed.map((entry) => String(entry).trim()).filter((entry) => entry !== "");
    return identifiers.length === 0 ? undefined : identifiers;
  } catch {
    return undefined;
  }
};

/** Formats seconds as `1 h 05 min 09 s`. */
export const formatDuration = (seconds) => {
  const wholeSeconds = Math.max(0, Math.round(seconds));
  const hours = Math.floor(wholeSeconds / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  const rest = wholeSeconds % 60;
  const pad = (number) => String(number).padStart(2, "0");
  if (hours > 0) return `${hours} h ${pad(minutes)} min ${pad(rest)} s`;
  if (minutes > 0) return `${minutes} min ${pad(rest)} s`;
  return `${rest} s`;
};

/**
 * Decides which steps run. `only` limits the plan to the named steps, `skip` removes steps,
 * optional steps run only when named in `only` or `include`; the order is always the fixed order.
 */
export const planSteps = ({ only = [], skip = [], include = [] } = {}) => {
  const unknown = [...only, ...skip, ...include].filter((name) => !stepNames.includes(name));
  if (unknown.length > 0) throw new Error(`Unbekannter Schritt: ${unknown.join(", ")}`);
  return stepNames.filter((name) => {
    if (skip.includes(name)) return false;
    if (only.length > 0) return only.includes(name);
    if (optionalStepNames.includes(name)) return include.includes(name);
    return true;
  });
};

/** Credential of each source system. */
export const credentialNameBySource = {
  ticketpay: "TICKETPAY_API_KEY",
  get: "OPENBEATZ_GET_BEARER_TOKEN"
};

/** Names of the credentials of the selected sources that are still missing or empty. */
export const missingCredentials = (environment, sources = Object.keys(credentialNameBySource)) =>
  sources
    .map((source) => credentialNameBySource[source])
    .filter((name) => (environment.get(name) ?? "").trim() === "");

/** Parses the command line into a command and its options. */
export const parseArguments = (argumentList) => {
  const options = {
    command: "setup",
    only: [],
    skip: [],
    include: [],
    force: [],
    events: undefined,
    projects: undefined,
    sources: ["ticketpay", "get"],
    postgresUrl: undefined,
    databasePrefix: "openbeatz_",
    dryRun: false,
    confirmed: false
  };
  const list = (value) =>
    value
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry !== "");
  const commands = ["setup", "status", "down", "reset", "help"];
  const arguments_ = [...argumentList];
  if (arguments_.length > 0 && commands.includes(arguments_[0]))
    options.command = arguments_.shift();
  while (arguments_.length > 0) {
    const flag = arguments_.shift();
    const takeValue = () => {
      const value = arguments_.shift();
      if (value === undefined || value.startsWith("--"))
        throw new Error(`${flag} braucht einen Wert`);
      return value;
    };
    switch (flag) {
      case "--only":
        options.only = list(takeValue());
        break;
      case "--skip":
        options.skip = list(takeValue());
        break;
      case "--include":
        options.include = list(takeValue());
        break;
      case "--force":
        options.force = list(takeValue());
        break;
      case "--events":
        options.events = list(takeValue());
        break;
      case "--projects":
        options.projects = list(takeValue());
        break;
      case "--sources": {
        const sources = list(takeValue());
        const unknown = sources.filter((source) => !(source in credentialNameBySource));
        if (sources.length === 0 || unknown.length > 0) {
          throw new Error("--sources erlaubt ticketpay und get");
        }
        options.sources = sources;
        break;
      }
      case "--postgres-url":
        options.postgresUrl = takeValue();
        break;
      case "--database-prefix":
        options.databasePrefix = takeValue();
        break;
      case "--dry-run":
        options.dryRun = true;
        break;
      case "--yes":
        options.confirmed = true;
        break;
      default:
        throw new Error(`Unbekannte Option: ${flag}`);
    }
  }
  return options;
};
