import * as assert from 'assert';
import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { ShellExecution, Task } from 'vscode';

import { shellDir, snapshotDir } from './paths';

// Environment snapshot: the script and DBFLOW_* environment dbFlux hands over for one database
// command in one connection mode (see GLOSSARY.md). Level A compares a provider's task with the
// committed JSON in test/snapshots/<name>.json; levels B and C replay it against fakes / a real DB.
//
// Machine-specific values are stored as {{NAME}} placeholders. Level A passes the values it used
// (they are masked), levels B and C pass the values of their own run (they are filled in).
//
// Update mode: DBFLUX_UPDATE_SNAPSHOTS=1 npm test (or npm run test:update-snapshots) rewrites the
// snapshots instead of comparing them. Review the diff: it shows which scripts see the change.

export interface IEnvironmentSnapshot {
	cell: string;                         // command and connection mode, e.g. "compileFile / SQLNET"
	description?: string;
	file?: string;                        // workspace-relative file the command ran on
	script: string;                       // file in dist/shell
	args?: string[];                      // ShellExecution args as VS Code gets them (test.sh: the connection users)
	env: Record<string, string | null>;   // DBFLOW_* only; null: the provider set the key to undefined
}

export type PlaceholderValues = Record<string, string>;

export interface ISnapshotMeta {
	cell: string;
	description?: string;
	file?: string;
}

export function isUpdateMode(): boolean {
	return ['1', 'true'].includes((process.env.DBFLUX_UPDATE_SNAPSHOTS ?? '').toLowerCase());
}

export function snapshotPath(name: string): string {
	return path.join(snapshotDir, `${name}.json`);
}

// script and DBFLOW_* env of the task, as VS Code would run it
export function captureEnvironment(task: Task): { script: string, args: string[], env: Record<string, string | undefined> } {
	const execution = task.execution;
	if (!(execution instanceof ShellExecution)) {
		throw new Error(`task ${task.name} has no ShellExecution`);
	}
	const script = execution.commandLine ?? String(execution.command);
	const env: Record<string, string | undefined> = {};
	for (const [key, value] of Object.entries(execution.options?.env ?? {})) {
		if (key.startsWith('DBFLOW_')) {
			env[key] = value;
		}
	}
	const args = (execution.args ?? []).map(arg => typeof arg === 'string' ? arg : arg.value);
	return { script, args, env };
}

function mask(value: string, values: PlaceholderValues): string {
	// longest value first, so a value that contains another one is replaced as a whole
	const entries = Object.entries(values).filter(([, v]) => v !== '').sort((a, b) => b[1].length - a[1].length);
	let masked = value;
	for (const [name, v] of entries) {
		masked = masked.split(v).join(`{{${name}}}`);
	}
	return masked;
}

function scriptName(script: string): string {
	const prefix = shellDir.split(path.sep).join(path.posix.sep) + '/';
	return script.startsWith(prefix) ? script.substring(prefix.length) : script;
}

export function toSnapshot(task: Task, values: PlaceholderValues, meta: ISnapshotMeta): IEnvironmentSnapshot {
	const captured = captureEnvironment(task);
	const env: Record<string, string | null> = {};
	for (const key of Object.keys(captured.env).sort()) {
		const value = captured.env[key];
		env[key] = value === undefined || value === null ? null : mask(String(value), values);
	}
	return {
		cell: meta.cell,
		...(meta.description ? { description: meta.description } : {}),
		...(meta.file ? { file: meta.file } : {}),
		script: mask(scriptName(captured.script), values),
		...(captured.args.length > 0 ? { args: captured.args.map(arg => mask(arg, values)) } : {}),
		env,
	};
}

export function loadEnvironmentSnapshot(name: string): IEnvironmentSnapshot {
	const file = snapshotPath(name);
	if (!fs.existsSync(file)) {
		throw new Error(`environment snapshot ${file} is missing, create it with: DBFLUX_UPDATE_SNAPSHOTS=1 npm test`);
	}
	return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// Level A: the provider's task must match the committed snapshot (or rewrites it in update mode)
export function assertEnvironmentSnapshot(name: string, task: Task, values: PlaceholderValues, meta: ISnapshotMeta): void {
	const actual = toSnapshot(task, values, meta);
	if (isUpdateMode()) {
		fs.mkdirSync(snapshotDir, { recursive: true });
		fs.writeFileSync(snapshotPath(name), JSON.stringify(actual, null, 2) + '\n');
		return;
	}
	assert.deepStrictEqual(actual, loadEnvironmentSnapshot(name),
		`environment snapshot ${name} differs; if the change is intended, run: DBFLUX_UPDATE_SNAPSHOTS=1 npm test`);
}

// Level A: the upload SQL file the command writes before its task starts (static and plugin files) must
// match test/snapshots/upload/<name>.sql, or rewrites it in update mode. Level C runs that file, because
// the minifiers and the template that write it are TypeScript.
export function assertUploadSnapshot(name: string, sqlFile: string): void {
	const actual = fs.readFileSync(sqlFile, 'utf8');
	const snapshot = path.join(snapshotDir, 'upload', `${name}.sql`);
	if (isUpdateMode()) {
		fs.mkdirSync(path.dirname(snapshot), { recursive: true });
		fs.writeFileSync(snapshot, actual);
		return;
	}
	assert.strictEqual(actual, fs.existsSync(snapshot) ? fs.readFileSync(snapshot, 'utf8') : undefined,
		`upload SQL snapshot ${name} differs; if the change is intended, run: DBFLUX_UPDATE_SNAPSHOTS=1 npm test`);
}

// Level A: the setup scripts the dbFlux panel writes below <setupFolder> (users, workspace, install.sql) must
// match test/snapshots/setup/<name>/, or rewrite it in update mode. Level C runs them.
export function assertSetupSnapshot(name: string, setupFolder: string): void {
	const snapshot = path.join(snapshotDir, 'setup', name);
	const read = (root: string): Record<string, string> => !fs.existsSync(root) ? {} : Object.fromEntries(
		(fs.readdirSync(root, { recursive: true }) as string[]).filter(file => file.endsWith('.sql')).sort()
			.map(file => [file.split(path.sep).join('/'), fs.readFileSync(path.join(root, file), 'utf8')]));
	const actual = read(setupFolder);
	if (isUpdateMode()) {
		fs.rmSync(snapshot, { recursive: true, force: true });
		for (const [file, content] of Object.entries(actual)) {
			fs.mkdirSync(path.dirname(path.join(snapshot, file)), { recursive: true });
			fs.writeFileSync(path.join(snapshot, file), content);
		}
		return;
	}
	assert.deepStrictEqual(actual, read(snapshot),
		`setup scripts ${name} differ; if the change is intended, run: DBFLUX_UPDATE_SNAPSHOTS=1 npm test`);
}

function fill(value: string, values: PlaceholderValues, where: string): string {
	return value.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_match, name: string) => {
		if (!(name in values)) {
			throw new Error(`no value for placeholder {{${name}}} in ${where}`);
		}
		return values[name];
	});
}

// Levels B and C: the snapshot env with the values of this run; null keys are left out
export function resolveSnapshotEnv(snapshot: IEnvironmentSnapshot, values: PlaceholderValues): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [key, value] of Object.entries(snapshot.env)) {
		if (value !== null) {
			env[key] = fill(value, values, `${snapshot.cell}: ${key}`);
		}
	}
	return env;
}

export interface IScriptResult {
	code: number;
	stdout: string;
	stderr: string;
	plain: string;     // stdout without ANSI colors (DBFLOW_COLOR_ON is "true" by default)
}

export function stripAnsi(text: string): string {
	// eslint-disable-next-line no-control-regex
	return text.replace(/\x1b\[[0-9;]*m/g, '');
}

// the snapshot args as the task shell hands them to the script: VS Code keeps an argument that is
// already wrapped in double quotes ("demo_depl[demo_app]") as it is, the shell removes the quotes
export function resolveSnapshotArgs(snapshot: IEnvironmentSnapshot, values: PlaceholderValues): string[] {
	return (snapshot.args ?? []).map(arg => fill(arg, values, `${snapshot.cell}: args`).replace(/^"(.*)"$/, '$1'));
}

// only what bash and the clients need from the test host, so the snapshot is the only DBFLOW_* source
const inheritedKeys = ['PATH', 'HOME', 'TMPDIR', 'USER', 'LOGNAME', 'SHELL', 'TERM'];

// Level B: run the snapshot's script from dist/shell with its env, extra env (fakes) wins
export function runSnapshotScript(snapshot: IEnvironmentSnapshot, values: PlaceholderValues,
	options: { cwd: string, env?: Record<string, string>, timeoutMs?: number }): Promise<IScriptResult> {
	const env: Record<string, string> = {};
	for (const key of inheritedKeys) {
		if (process.env[key] !== undefined) {
			env[key] = process.env[key]!;
		}
	}
	Object.assign(env, resolveSnapshotEnv(snapshot, values), options.env ?? {});

	return new Promise((resolve, reject) => {
		const child = spawn('bash', [path.join(shellDir, fill(snapshot.script, values, `${snapshot.cell}: script`)), ...resolveSnapshotArgs(snapshot, values)], { cwd: options.cwd, env });
		let stdout = '';
		let stderr = '';
		const timer = setTimeout(() => {
			child.kill('SIGKILL');
			reject(new Error(`${snapshot.script} did not finish within ${options.timeoutMs ?? 30000} ms\n${stdout}\n${stderr}`));
		}, options.timeoutMs ?? 30000);
		child.stdout.on('data', data => stdout += data);
		child.stderr.on('data', data => stderr += data);
		child.on('error', err => { clearTimeout(timer); reject(err); });
		child.on('close', code => { clearTimeout(timer); resolve({ code: code ?? 1, stdout, stderr, plain: stripAnsi(stdout) }); });
		// the scripts never read from the terminal; a closed stdin keeps a client that waits for input from hanging
		child.stdin.end();
	});
}
