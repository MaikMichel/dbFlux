import * as fs from 'fs';
import * as path from 'path';

import { extensionRoot } from './paths';

// package.json of the extension, as the tests read it (contributed commands, menus, problem matchers, ...)
export function extensionManifest(): any {
	return JSON.parse(fs.readFileSync(path.join(extensionRoot, 'package.json'), 'utf8'));
}

// the ids of the commands package.json contributes
export function contributedCommands(): string[] {
	return extensionManifest().contributes.commands.map((c: { command: string }) => c.command);
}
