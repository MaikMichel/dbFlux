import { existsSync } from "fs";
import { join } from "path";
import { commands, ExtensionContext, Uri, window } from "vscode";

// globalState key holding the version that was active on the last start
const LAST_VERSION_KEY = 'dbFlux_changelog_lastversion';

type PackageJSON = {
  version: string;
};

type InstallationType = {
  firstInstall: boolean;
  update: boolean;
};

export interface IUpdateInfoProvider {
  init: (context: ExtensionContext) => Promise<void>;
  getPackageJSON: () => PackageJSON;
  getInstallationType: () => Record<string, unknown>;
}

class UpdateInfoProvider implements IUpdateInfoProvider {
  installationType: InstallationType = {firstInstall:false, update:false};
  private context: ExtensionContext | undefined;

  private getContext(): ExtensionContext {
    if (this.context === undefined) {
      throw new Error("UpdateInfoProvider is used before init(context)");
    }
    return this.context;
  }

  getPackageJSON(): PackageJSON {
    return this.getContext().extension.packageJSON;
  }

  getInstallationType(): InstallationType {
    return this.installationType;
  }

  async init(context: ExtensionContext): Promise<void> {
    this.context = context;
    try {
      const version = this.getPackageJSON().version;
      const lastVersion = context.globalState.get<string>(LAST_VERSION_KEY);
      this.installationType = {
        update: (lastVersion !== undefined && this.isVersionUpdate(version, lastVersion)),
        firstInstall: lastVersion === undefined
      };

      if (lastVersion !== version) {
        await context.globalState.update(LAST_VERSION_KEY, version);
      }
    } catch (error) {
        await window.showErrorMessage(`dbFlux: there was an error while loading the configuration. Please retry or open an issue: ${String(error)}`);
    }
  }

  private isVersionUpdate(currentVersion: string, oldVersion: string): boolean {
    const splitVersion = (input: string): number[] => input.split('.').map(i => parseInt(i, 10) || 0);

    const versionCurrent = splitVersion(currentVersion);
    const versionOld = splitVersion(oldVersion);

    for (let i = 0; i < 3; i++) {
      const current = versionCurrent[i] ?? 0;
      const old = versionOld[i] ?? 0;
      if (current !== old) {
        return current > old;
      }
    }
    return false;
  }

  async askShowChangelog(): Promise<boolean> {
    return await window.showInformationMessage(
      `dbFlux was updated to ${this.getPackageJSON().version} . Check the changelog for more details.`,
      'Show me', 'Maybe later') === 'Show me';
  }

  showChangeLog():void {
    // vsce stores the changelog as "changelog.md" inside the VSIX; the source tree has "CHANGELOG.md"
    const extensionPath = this.getContext().extensionPath;
    const packaged = join(extensionPath, 'changelog.md');
    const file = existsSync(packaged) ? packaged : join(extensionPath, 'CHANGELOG.md');
    commands.executeCommand('markdown.showPreview', Uri.file(file));
  }
}

export const extensionManager = new UpdateInfoProvider();
