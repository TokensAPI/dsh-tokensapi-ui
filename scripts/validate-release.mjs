// Release gate run by .github/workflows/release.yml before anything is published.
//
// Checks that the pushed tag, package.json version and both changelog sections
// agree, that the Chinese and English notes have the same number of bullets and
// that both files ship in the package. Prints the npm dist-tag for the version:
// a prerelease (anything with a `-` suffix) goes to `next` so it never becomes
// `latest`, which 0.7.x clients and the market read.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const CHANGELOGS = ["CHANGELOG.md", "CHANGELOG.en.md"];

export function distTagFor(version) {
  return version.includes("-") ? "next" : "latest";
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function changelogSection(text, version) {
  const heading = new RegExp(`^## \\[${escapeRegExp(version)}\\] - \\d{4}-\\d{2}-\\d{2}\\s*$`, "m");
  const match = heading.exec(text);
  if (!match) return null;
  const rest = text.slice(match.index + match[0].length);
  const next = rest.search(/^## \[/m);
  return next === -1 ? rest : rest.slice(0, next);
}

export function validateRelease({ tag, pkg, changelogs }) {
  const errors = [];
  const version = pkg.version;
  if (tag !== `v${version}`) errors.push(`tag ${tag} != v${version} (package.json)`);
  const files = pkg.files ?? [];
  const counts = [];
  for (const name of CHANGELOGS) {
    if (!files.includes(name)) errors.push(`package.json files is missing ${name}`);
    const text = changelogs[name];
    if (text == null) {
      errors.push(`${name} is missing`);
      continue;
    }
    const section = changelogSection(text, version);
    if (section == null) {
      errors.push(`${name} has no "## [${version}] - YYYY-MM-DD" section`);
      continue;
    }
    const bullets = section.split(/\r?\n/).filter((line) => /^\s*- /.test(line)).length;
    if (bullets === 0) errors.push(`${name} section ${version} has no entries`);
    counts.push(bullets);
  }
  if (counts.length === 2 && counts[0] !== counts[1]) {
    errors.push(`CHANGELOG.md has ${counts[0]} entries for ${version}, CHANGELOG.en.md has ${counts[1]}`);
  }
  return { errors, distTag: distTagFor(version), prerelease: version.includes("-") };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const tag = process.argv[2];
  if (!tag) {
    console.error("usage: node scripts/validate-release.mjs <tag>");
    process.exit(2);
  }
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  const changelogs = {};
  for (const name of CHANGELOGS) {
    try {
      changelogs[name] = readFileSync(name, "utf8");
    } catch {
      changelogs[name] = null;
    }
  }
  const result = validateRelease({ tag, pkg, changelogs });
  if (result.errors.length) {
    for (const error of result.errors) console.error(`validate-release: ${error}`);
    process.exit(1);
  }
  console.log(`validate-release: ${pkg.name}@${pkg.version} dist-tag=${result.distTag} prerelease=${result.prerelease}`);
  if (process.env.GITHUB_OUTPUT) {
    const { appendFileSync } = await import("node:fs");
    appendFileSync(process.env.GITHUB_OUTPUT, `dist_tag=${result.distTag}\nprerelease=${result.prerelease}\n`);
  }
}
