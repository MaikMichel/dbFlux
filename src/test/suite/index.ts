import * as fs from 'fs';
import * as path from 'path';
import Mocha from 'mocha';
import { sync as globSync } from 'glob';

export function run(): Promise<void> {
	// Create the mocha test
	const mocha = new Mocha({
		ui: 'tdd',
		color: true
	});

	const testsRoot = path.resolve(__dirname, '..');
	const sourceRoot = path.resolve(__dirname, '..', '..', '..', 'src', 'test');

	return new Promise((c, e) => {
		// level A in suite/a/ (providers), level B in suite/b/ (shell scripts), plus any test file still elsewhere.
		// A compiled test without its .ts source is left over from a moved or deleted test, so it is skipped.
		const files = globSync('**/**.test.js', { cwd: testsRoot })
			.filter((f: string) => fs.existsSync(path.join(sourceRoot, f.replace(/\.js$/, '.ts'))))
			// sorted, so level A runs first: in update mode it rewrites the snapshots level B replays
			.sort();

		// Add files to the test suite
		files.forEach((f: string) => mocha.addFile(path.resolve(testsRoot, f)));

		try {
			// Run the mocha test
			mocha.run((failures: number) => {
				if (failures > 0) {
					e(new Error(`${failures} tests failed.`));
				} else {
					c();
				}
			});
		} catch (err) {
			console.error(err);
			e(err);
		}
	});
}
