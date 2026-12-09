#!/usr/bin/env node
// Copies the static files an app must serve from its own origin for @dassoauth/auth to work.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const USAGE = `Usage: dasso-auth init [dir] [--force]

  Copies silent-check-sso.html into [dir] (default: public), the folder your app
  serves static files from. Keycloak loads that page in a hidden iframe to detect
  an existing SSO session.

  --force   overwrite the file when it already exists with different content`;

const args = process.argv.slice(2);
const force = args.includes("--force");
const [command, dir = "public"] = args.filter((arg) => !arg.startsWith("--"));

if (command !== "init") {
  console.log(USAGE);
  process.exit(command === undefined || command === "help" ? 0 : 1);
}

const source = resolve(dirname(fileURLToPath(import.meta.url)), "../assets/silent-check-sso.html");
const target = resolve(process.cwd(), dir, "silent-check-sso.html");
const shown = relative(process.cwd(), target);

if (existsSync(target) && !force) {
  if (readFileSync(target, "utf8") === readFileSync(source, "utf8")) {
    console.log(`${shown} is already up to date`);
    process.exit(0);
  }
  console.error(`${shown} already exists with different content. Re-run with --force to overwrite it.`);
  process.exit(1);
}

mkdirSync(dirname(target), { recursive: true });
copyFileSync(source, target);
console.log(`Created ${shown}`);
