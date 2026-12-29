import * as assert from "assert";
import { readdirSync, readFileSync } from "fs";
import { builtinModules } from "module";
import * as path from "path";

import { extensionManifest } from "../../helpers/manifest";
import { extensionRoot } from "../../helpers/paths";

const sourceDir = path.join(extensionRoot, "src");

/** The extension's own sources, without the tests. */
function sourceFiles(): string[] {
  return readdirSync(sourceDir, { recursive: true, encoding: "utf8" })
    .filter(file => file.endsWith(".ts") && file.split(path.sep)[0] !== "test");
}

/** The npm packages a source file imports or requires. */
function importedPackages(source: string): string[] {
  return [...source.matchAll(/(?:\bfrom\s+|\brequire\(\s*|^import\s+)["']([^."'][^"']*)["']/gm)]
    .map(([, name]) => name.split("/").slice(0, name.startsWith("@") ? 2 : 1).join("/"))
    .filter(name => name !== "vscode" && !name.startsWith("node:") && !builtinModules.includes(name));
}

suite("Packaged modules", () => {
  // vsce leaves devDependencies out of the VSIX: with F5 and in the tests such a module is there, for a user it is not
  test("every package the extension loads is in dependencies", () => {
    const dependencies = Object.keys(extensionManifest().dependencies);
    const missing = sourceFiles().flatMap(file => importedPackages(
      // commented out code loads nothing
      readFileSync(path.join(sourceDir, file), "utf8").replace(/^\s*\/\/.*$/gm, ""))
      .filter(name => !dependencies.includes(name))
      .map(name => `${file}: ${name}`));

    assert.deepStrictEqual(missing, []);
  });
});
