import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { downloadAndUnzipVSCode, runTests } from '@vscode/test-electron';

function resolveVSCodeExecutablePath(downloadedPath: string): string {
    if (fs.existsSync(downloadedPath)) {
        return downloadedPath;
    }

    // New macOS VS Code archives use "Code" instead of the legacy "Electron"
    // executable name expected by @vscode/test-electron.
    if (process.platform === 'darwin') {
        const currentExecutablePath = path.join(path.dirname(downloadedPath), 'Code');
        if (fs.existsSync(currentExecutablePath)) {
            return currentExecutablePath;
        }
    }

    throw new Error(`VS Code executable not found at ${downloadedPath}`);
}

async function main() {
    try {
        // The folder containing the Extension Manifest package.json
        // Passed to `--extensionDevelopmentPath`
        const extensionDevelopmentPath = path.resolve(__dirname, '../../');

        // The path to test runner
        // Passed to --extensionTestsPath
        const extensionTestsPath = path.resolve(__dirname, './suite/index');

        // Download VS Code, unzip it and run the integration test
        const downloadedPath = await downloadAndUnzipVSCode({ extensionDevelopmentPath });
        const vscodeExecutablePath = resolveVSCodeExecutablePath(downloadedPath);

        // an empty workspace folder: level A tests write projects into it (see src/test/helpers/testProject.ts).
        // realpath, so paths VS Code reports match it (macOS: /var -> /private/var)
        const testWorkspace = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-test-workspace-')));
        // a fresh, short user data dir: the default one under .vscode-test/ makes the IPC socket path too long
        // in deep checkouts (macOS: 103 characters, e.g. a worktree under .claude/worktrees/), and every run starts clean
        const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-test-user-'));
        try {
            await runTests({
                vscodeExecutablePath,
                extensionDevelopmentPath,
                extensionTestsPath,
                launchArgs: [testWorkspace, '--disable-workspace-trust', `--user-data-dir=${userDataDir}`],
                // DBFLUX_UPDATE_SNAPSHOTS=1 rewrites the environment snapshots instead of comparing them
                extensionTestsEnv: { DBFLUX_UPDATE_SNAPSHOTS: process.env.DBFLUX_UPDATE_SNAPSHOTS ?? '' },
            });
        } finally {
            fs.rmSync(testWorkspace, { recursive: true, force: true });
            fs.rmSync(userDataDir, { recursive: true, force: true });
        }
    } catch (err) {
        console.error('Failed to run tests');
        process.exit(1);
    }
}

main();
