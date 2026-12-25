import { existsSync } from "fs";
import * as os from "os";
import * as path from "path";
import { commands, ExtensionContext, Uri, ViewColumn, WebviewPanel, window } from "vscode";
import { getDBFlowMode } from "./AbstractBashTaskProvider";
import { readEnvFile } from "../helper/EnvFile";
import { MIN_REST_API_DBFLOW_RELEASE, MIN_REST_API_LEVEL } from "../helper/RestApiLevel";
import {
  findInstallScript, INSTALL_SCRIPTS, InstallScript, installScriptFor, InstallScriptSource, otherInstallScript, saveInstallScript, SETUP_COPY_DIR
} from "../helper/RestInstallScript";
import { restUsesOauth } from "../helper/RestSettings";
import { getWorkspaceRootPath } from "../helper/utilities";

let guidePanel: WebviewPanel | undefined;

const REFRESH_COMMAND = ".dbFlow/setup.sh --refresh-rest-setup";

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function button(command: "save" | "reveal" | "open", script: InstallScript, label: string): string {
  return `<button data-command="${command}" data-script="${script}">${label}</button>`;
}

function refreshStep(reason: string): string {
  return `${reason} Run this command in the project folder, then open this guide again:<br/>
      <pre>${REFRESH_COMMAND}</pre>`;
}

// the first step: where the user gets the install script for the project's mode
function getScriptStep(script: InstallScript, source: InstallScriptSource): string {
  const otherScript = `<p>Other mode: ${button("save", otherInstallScript(script), `Save ${otherInstallScript(script)}`)}</p>`;

  switch (source.kind) {
    case "release":
      return `<strong>Save the install script</strong><br/>
      Save <code>${script}</code> of dbFlow ${MIN_REST_API_DBFLOW_RELEASE} locally:<br/><br/>
      ${button("save", script, `Save ${script}`)}
      ${otherScript}`;

    case "unreadable":
    case "tooOld": {
      const reason = source.kind === "tooOld"
        ? `The script <code>${script}</code> in <code>.dbFlow</code> is too old: it has <code>api_level</code> ${source.info.apiLevel} (version ${escapeHtml(source.info.version)}).`
        : `The script <code>${script}</code> in <code>.dbFlow</code> is missing or cannot be read. If <code>.dbFlow</code> is empty, check it out with <code>git submodule update --init .dbFlow</code> and open this guide again. Otherwise it is too old.`;
      return `<strong>Update the dbFlow submodule</strong><br/>
      ${reason} dbFlux needs dbFlow ${MIN_REST_API_DBFLOW_RELEASE} or newer. Run these commands in the project folder, then open this guide again:<br/>
      <pre>git submodule update --remote .dbFlow
${REFRESH_COMMAND}</pre>`;
    }

    case "submodule": {
      const copy = `<code>${SETUP_COPY_DIR}/${script}</code>`;
      const buttons = `${button("reveal", script, "Show in file manager")} ${button("open", script, "Open in editor")}`;
      let step: string;
      switch (source.copy.state) {
        case "current":
          step = `Use ${copy} (version ${escapeHtml(source.info.version)}):<br/><br/>${buttons}`;
          break;
        case "outdated":
          step = `${refreshStep(`${copy} is out of date: it has version ${escapeHtml(source.copy.version ?? "unknown")}, the dbFlow submodule has ${escapeHtml(source.info.version)}.`)}
      ${buttons}`;
          break;
        case "otherMode":
          step = refreshStep(`<code>${SETUP_COPY_DIR}</code> holds <code>${otherInstallScript(script)}</code>, the script of the other mode. Your project needs <code>${script}</code>.`);
          break;
        case "missing":
          step = refreshStep(`${copy} does not exist yet.`);
          break;
      }
      return `<strong>Get the install script of your project</strong><br/>
      ${step}
      ${otherScript}`;
    }
  }
}

function getWebviewHtml(script: InstallScript, source: InstallScriptSource): string {
  return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Install REST Compile Feature</title>
  <style>
    body {
      font-family: var(--vscode-font-family, sans-serif);
      font-size: var(--vscode-font-size, 13px);
      color: var(--vscode-foreground);
      padding: 20px 32px;
      max-width: 800px;
    }
    h1 { font-size: 1.5em; margin-bottom: 0.4em; }
    h2 { font-size: 1.1em; margin-top: 1.6em; margin-bottom: 0.3em; }
    ol { padding-left: 1.4em; }
    li { margin-bottom: 0.8em; line-height: 1.5; }
    .intro { margin-bottom: 1.2em; line-height: 1.6; }
    button {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border: none;
      padding: 6px 14px;
      cursor: pointer;
      border-radius: 2px;
      font-size: 0.95em;
    }
    button:hover { background: var(--vscode-button-hoverBackground); }
    .warning-box {
      background: var(--vscode-inputValidation-warningBackground, rgba(255, 200, 0, 0.15));
      border: 1px solid var(--vscode-inputValidation-warningBorder, #b89500);
      border-radius: 4px;
      padding: 10px 16px;
      margin-top: 1.4em;
      line-height: 1.6;
    }
    .warning-box strong { display: block; margin-bottom: 6px; }
    code {
      font-family: var(--vscode-editor-font-family, monospace);
      background: var(--vscode-textBlockQuote-background, rgba(127,127,127,0.1));
      padding: 1px 5px;
      border-radius: 3px;
    }
    pre {
      font-family: var(--vscode-editor-font-family, monospace);
      background: var(--vscode-textBlockQuote-background, rgba(127,127,127,0.1));
      padding: 8px 12px;
      border-radius: 3px;
    }
    a { color: var(--vscode-textLink-foreground); }
  </style>
</head>
<body>
  <h1>Install REST Compile Feature</h1>

  <p class="intro">
    The REST compile feature allows dbFlux to deploy database changes via a REST endpoint
    directly in your Oracle database, without requiring a direct SQLNET connection.
    To enable this, the <code>rest_compile</code> package and its REST endpoint must be installed in the target APEX workspace.
  </p>

  <h2>Two modes, two scripts</h2>
  <ul>
    <li><strong>OAuth</strong> (default): <code>install.sql</code>, used with <code>REST_USES_OAUTH=TRUE</code>. Every request needs an OAuth token and the client token.</li>
    <li><strong>Client token only</strong>: <code>install_no_oauth.sql</code>, used with <code>REST_USES_OAUTH=FALSE</code>. Every request needs the client token.</li>
  </ul>
  <p class="intro">This guide shows <code>${script}</code> first, the script for the current settings.</p>

  <h2>Installation Steps</h2>
  <ol>
    <li>
      ${getScriptStep(script, source)}
    </li>
    <li>
      <strong>Log in to your APEX Workspace</strong><br/>
      Open your APEX workspace in the browser, e.g.:<br/>
      <a href="https://oracleapex.com/ords/r/apex/workspace-sign-in" target="_blank">
        https://oracleapex.com/ords/r/apex/workspace-sign-in
      </a>
    </li>
    <li>
      <strong>SQL Workshop &rarr; SQL Scripts &rarr; Upload</strong><br/>
      Navigate to <em>SQL Workshop</em> &rarr; <em>SQL Scripts</em> and click
      <strong>Upload</strong>. Select the script and confirm the upload.
    </li>
    <li>
      <strong>Run the script</strong><br/>
      Execute the uploaded script using the Run button in the SQL Scripts section.
    </li>
  </ol>

  <h2>Upgrading an existing installation</h2>
  <p class="intro">
    dbFlux needs <strong><code>api_level</code> ${MIN_REST_API_LEVEL} or higher</strong> (dbFlow ${MIN_REST_API_DBFLOW_RELEASE}) on the server for
    every REST command, compiling a single file included. To upgrade, run the current install script of your mode again.
    An OAuth client and a client token that exist already are kept. An installation from before the client token gets one
    with this run: store the printed <code>REST_CLIENT_TOKEN</code>.
    Note: the table <code>rest_compile_logs</code> is dropped and recreated empty. Copy the rows you still need first.
  </p>

  <div class="warning-box">
    <strong>IMPORTANT: Open the script run detail view!</strong>
    After execution, open the <strong>detail view</strong> of the script run (click on the
    result) to see the full output. It contains the following parameters required for
    further configuration:
    <ul>
      <li><code>REST_SQL_URL</code></li>
      <li><code>REST_CLIENT_TOKEN</code>: needed in both modes and printed only on the first install (or the upgrade that creates it),
        so store it right away. Later runs print <code># REST_CLIENT_TOKEN unchanged</code> instead. If you lost it, run
        <code>exec rest_compile.rotate_client_token</code> in SQL Workshop for a new one</li>
      <li><code>REST_USES_OAUTH</code></li>
      <li><code>REST_OAUTH_TOKEN_URL</code> and <code>REST_OAUTH_BASIC_B64</code>: only with OAuth</li>
    </ul>
    <br/>
    <strong>Note:</strong> Store these parameters in <code>apply.env</code> (dbFlow projects) or enter them with the
    command <em>dbFlux: Configure Project structure (dbFlux)</em> (dbFlux projects).
  </div>

  <script>
    const vscode = acquireVsCodeApi();
    for (const button of document.querySelectorAll('button[data-command]')) {
      button.addEventListener('click', () => {
        vscode.postMessage({ command: button.dataset.command, script: button.dataset.script });
      });
    }
  </script>
</body>
</html>`;
}

// The setting alone, not getProjectInfos: that reports an incomplete connection configuration, and the
// guide is where the user gets the missing values. Without a project (or setting) it is OAuth.
function projectUsesOauth(context: ExtensionContext): boolean {
  if (getDBFlowMode(context) !== "dbFlow") {
    return restUsesOauth(context.workspaceState.get("dbFlux_REST_USES_OAUTH"));
  }
  const applyEnv = path.join(getWorkspaceRootPath(), "apply.env");
  return restUsesOauth(existsSync(applyEnv) ? readEnvFile(applyEnv, process.env).values.REST_USES_OAUTH : undefined);
}

function setupCopyUri(script: InstallScript): Uri {
  return Uri.file(path.join(getWorkspaceRootPath(), SETUP_COPY_DIR, script));
}

async function saveScript(script: InstallScript): Promise<void> {
  const root = getWorkspaceRootPath();
  const saveUri = await window.showSaveDialog({
    defaultUri: Uri.file(path.join(root || os.homedir(), script)),
    filters: { "SQL Files": ["sql"] },
    saveLabel: "Save",
    title: `Save ${script}`,
  });
  if (!saveUri) {
    return;
  }

  try {
    await saveInstallScript(root, script, saveUri.fsPath);
    window.showInformationMessage(`dbFlux: Script saved to: ${saveUri.fsPath}`);
  } catch (err: unknown) {
    window.showErrorMessage(`dbFlux: Could not save ${script}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function registerShowRESTCompileGuide(command: string, context: ExtensionContext) {
  return commands.registerCommand(command, async () => {
    // the scripts in the project and its REST mode can change while the guide is open
    const render = () => {
      const script = installScriptFor(projectUsesOauth(context));
      const html = getWebviewHtml(script, findInstallScript(getWorkspaceRootPath(), script));
      if (guidePanel && guidePanel.webview.html !== html) {
        guidePanel.webview.html = html;
      }
    };

    if (guidePanel) {
      guidePanel.reveal();
      render();
      return;
    }

    guidePanel = window.createWebviewPanel(
      "dbFlux",
      "Install REST Compile Feature",
      ViewColumn.One,
      { enableScripts: true, enableCommandUris: true }
    );
    guidePanel.onDidDispose(() => { guidePanel = undefined; });
    guidePanel.webview.onDidReceiveMessage(async (message) => {
      if (!INSTALL_SCRIPTS.includes(message.script)) {
        return;
      }
      if (message.command === "save") {
        await saveScript(message.script);
      } else if (message.command === "reveal") {
        await commands.executeCommand("revealFileInOS", setupCopyUri(message.script));
      } else if (message.command === "open") {
        await window.showTextDocument(setupCopyUri(message.script));
      }
    });

    render();
  });
}
