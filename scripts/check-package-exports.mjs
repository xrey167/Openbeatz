import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packages = ["get-client", "odoo-client", "sso-client", "ticketpay-client"];

for (const packageName of packages) {
  const packageRoot = resolve(root, "packages", packageName);
  const manifest = JSON.parse(readFileSync(resolve(packageRoot, "package.json"), "utf8"));
  const subpaths = Object.keys(manifest.exports).map((subpath) =>
    subpath === "." ? "" : subpath.slice(2)
  );
  const importNames = subpaths.map((subpath) =>
    subpath.length === 0 ? `@openbeatz/${packageName}` : `@openbeatz/${packageName}/${subpath}`
  );
  const check = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `await Promise.all(${JSON.stringify(importNames)}.map((name) => import(name)));`
    ],
    { cwd: packageRoot, encoding: "utf8" }
  );
  if (check.status !== 0) {
    process.stderr.write(`${packageName} subpath imports failed\n${check.stderr}`);
    process.exitCode = 1;
  } else {
    process.stdout.write(
      `${packageName}: ${subpaths.map((subpath) => (subpath ? `/${subpath}` : "root")).join(", ")} imported successfully\n`
    );
  }
  const commonjsNames = JSON.stringify(importNames);
  const commonjsCheck = spawnSync(
    process.execPath,
    ["-e", `for (const name of ${commonjsNames}) require(name);`],
    { cwd: packageRoot, encoding: "utf8" }
  );
  if (commonjsCheck.status !== 0) {
    process.stderr.write(`${packageName} CommonJS subpath imports failed\n${commonjsCheck.stderr}`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`${packageName}: CommonJS root and subpaths imported successfully\n`);
  }
}
