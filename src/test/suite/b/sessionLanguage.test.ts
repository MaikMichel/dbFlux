import * as assert from 'assert';
import { execFileSync } from 'child_process';
import * as path from 'path';

// Level B (#95): initialize_session of dist/shell/_lib.sh picks the language of the Oracle messages.

const lib = path.resolve(__dirname, '../../../../dist/shell/_lib.sh').split(path.sep).join('/');

function session(env: Record<string, string>): string[] {
	const clean: NodeJS.ProcessEnv = { ...process.env };
	delete clean.NLS_LANG;
	delete clean.LANG;
	const out = execFileSync('bash', ['-c', `source "${lib}"; initialize_session >/dev/null; printf '%s\\n' "$NLS_LANG" "$NLS_DATE_FORMAT" "$LANG"`],
		{ env: { ...clean, ...env }, encoding: 'utf8' });
	return out.trim().split('\n').slice(-3);
}

suite('Level B: language of the database session', () => {
	test('messages are English by default, numbers and dates keep their format', () => {
		assert.deepStrictEqual(session({}), ['AMERICAN_GERMANY.AL32UTF8', 'DD.MM.YYYY HH24:MI:SS', 'en_US.UTF-8']);
	});

	for (const [own, expected] of [
		['GERMAN_GERMANY.WE8MSWIN1252', 'GERMAN_GERMANY.AL32UTF8'],
		['FRENCH_FRANCE', 'FRENCH_FRANCE.AL32UTF8'],
		['.WE8ISO8859P1', 'AMERICAN_GERMANY.AL32UTF8'],
	]) {
		test(`NLS_LANG=${own} of the user becomes ${expected}`, () => {
			assert.strictEqual(session({ NLS_LANG: own })[0], expected);
		});
	}

	test('a UTF-8 LANG of the user is kept, any other is replaced', () => {
		assert.strictEqual(session({ LANG: 'de_DE.UTF-8' })[2], 'de_DE.UTF-8');
		assert.strictEqual(session({ LANG: 'C' })[2], 'en_US.UTF-8');
	});
});
