import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain JS release script without type declarations
import { distTagFor, validateRelease } from "../scripts/validate-release.mjs";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const changelogs = {
  "CHANGELOG.md": readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8"),
  "CHANGELOG.en.md": readFileSync(new URL("../CHANGELOG.en.md", import.meta.url), "utf8"),
};

describe("validate-release", () => {
  it("accepts the current package version with both changelogs", () => {
    const result = validateRelease({ tag: `v${pkg.version}`, pkg, changelogs });
    expect(result.errors).toEqual([]);
  });

  it("never sends a prerelease to latest", () => {
    expect(distTagFor("0.2.32-rc.1")).toBe("next");
    expect(distTagFor("0.2.32")).toBe("latest");
  });

  it("rejects a mismatched tag, a missing language and unequal entries", () => {
    expect(validateRelease({ tag: "v0.0.0", pkg, changelogs }).errors.join("\n")).toMatch(/tag v0.0.0/);
    expect(
      validateRelease({ tag: `v${pkg.version}`, pkg, changelogs: { ...changelogs, "CHANGELOG.en.md": null } }).errors.join("\n"),
    ).toMatch(/CHANGELOG.en.md is missing/);
    const extra = changelogs["CHANGELOG.md"].replace(/### /, "### 额外\n- 多一条\n\n### ");
    expect(
      validateRelease({ tag: `v${pkg.version}`, pkg, changelogs: { ...changelogs, "CHANGELOG.md": extra } }).errors.join("\n"),
    ).toMatch(/entries/);
    const noFiles = { ...pkg, files: pkg.files.filter((f: string) => f !== "CHANGELOG.en.md") };
    expect(validateRelease({ tag: `v${pkg.version}`, pkg: noFiles, changelogs }).errors.join("\n")).toMatch(/files is missing/);
  });
});
