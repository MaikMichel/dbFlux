import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

import { getProjectInfos, IProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import { registerJoinFromFilesCommand, registerReverseBuildFromFilesCommand, registerSplitToFilesCommand } from '../../../provider/AddFolderCommands';
import { CommandDriver } from '../../helpers/commandDriver';
import { dbFlowEnvFiles, fixtureProjects, projectModes } from '../../helpers/fixtureProjects';
import { clearTestWorkspace, closeAllEditors, fakeContext, openInEditor, testWorkspaceRoot, writeProjectFiles } from '../../helpers/testProject';

// Level A: Split File, Join Files and Scan for dependent files work on the "-- File: <path>" lines of
// a file under db/<schema folder>/; the paths are relative to that schema folder.

const tableFile = 'create table emp (id number);\n';
const pkFile = 'alter table emp add constraint emp_pk primary key (id);';
const indexFile = 'create index emp_idx on emp (id);';
const triggerFile = 'create or replace trigger emp_biu\n  before insert on emp for each row\nbegin\n  null;\nend;\n/';

suite('File helpers: Split, Join, Scan', function () {
	this.timeout(10000);
	let driver: CommandDriver;

	setup(() => {
		clearTestWorkspace();
		driver = new CommandDriver(fakeContext());
	});

	teardown(async () => {
		driver.dispose();
		await closeAllEditors();
		clearTestWorkspace();
	});

	const read = (relativePath: string) => fs.readFileSync(path.join(testWorkspaceRoot(), relativePath), 'utf8');

	async function runOn(file: string, register: (projectInfos: IProjectInfos) => vscode.Disposable): Promise<void> {
		await openInEditor(testWorkspaceRoot(), file);
		const handler = await driver.register(async ctx => register(await getProjectInfos(ctx)));
		await handler();
	}

	for (const mode of projectModes) {
		const schema = `db/${fixtureProjects[mode].appSchemaFolder}`;
		const table = `${schema}/tables/emp.sql`;

		suite(`${mode} (${schema})`, () => {
			test('Split File writes each "-- File:" part into its own file and keeps only the references', async () => {
				writeProjectFiles(testWorkspaceRoot(), {
					...dbFlowEnvFiles(mode),
					[table]: `${tableFile}-- File: ../constraints/primaries/emp_pk.sql\n${pkFile}\n-- File: ../indexes/defaults/emp_idx.sql\n${indexFile}\n`,
				});
				await runOn(table, registerSplitToFilesCommand);

				assert.strictEqual(read(`${schema}/constraints/primaries/emp_pk.sql`), pkFile);
				assert.strictEqual(read(`${schema}/indexes/defaults/emp_idx.sql`), indexFile);
				assert.strictEqual(read(table), `${tableFile}-- File: constraints/primaries/emp_pk.sql\n-- File: indexes/defaults/emp_idx.sql\n`);
				assert.deepStrictEqual(driver.run.warnings, []);
			});

			test('Join Files puts the content of each referenced file below its reference', async () => {
				writeProjectFiles(testWorkspaceRoot(), {
					...dbFlowEnvFiles(mode),
					[table]: `${tableFile}-- File: constraints/primaries/emp_pk.sql\n-- File: ../indexes/defaults/emp_idx.sql\n`,
					[`${schema}/constraints/primaries/emp_pk.sql`]: pkFile,
					[`${schema}/indexes/defaults/emp_idx.sql`]: indexFile,
				});
				await runOn(table, registerJoinFromFilesCommand);

				assert.strictEqual(read(table), `${tableFile}-- File: constraints/primaries/emp_pk.sql\n${pkFile}\n-- File: ../indexes/defaults/emp_idx.sql\n${indexFile}\n`);
				assert.deepStrictEqual(driver.run.warnings, []);
			});

			test('Scan for dependent files appends a reference for each index, constraint and trigger of the table', async () => {
				writeProjectFiles(testWorkspaceRoot(), {
					...dbFlowEnvFiles(mode),
					[table]: tableFile,
					[`${schema}/constraints/primaries/emp_pk.sql`]: pkFile,
					[`${schema}/indexes/defaults/emp_idx.sql`]: indexFile,
					[`${schema}/sources/triggers/emp_biu.sql`]: triggerFile,
					// named after emp, but on another table
					[`${schema}/constraints/foreigns/dept_emp_fk.sql`]: 'alter table dept add constraint dept_emp_fk foreign key (emp_id) references emp;',
					[`${schema}/constraints/primaries/dept_pk.sql`]: 'alter table dept add constraint dept_pk primary key (id);',
				});
				await runOn(table, registerReverseBuildFromFilesCommand);

				assert.strictEqual(read(table), `${tableFile}\n\n-- dbFlux reverse scanned ... \n`
					+ '-- File: indexes/defaults/emp_idx.sql\n-- File: constraints/primaries/emp_pk.sql\n-- File: sources/triggers/emp_biu.sql');
				assert.deepStrictEqual(driver.run.warnings, []);
			});
		});
	}

	test('Split File without a "-- File:" part warns and keeps the file', async () => {
		const table = 'db/demo/tables/emp.sql';
		writeProjectFiles(testWorkspaceRoot(), { ...dbFlowEnvFiles('SINGLE'), [table]: tableFile });
		await runOn(table, registerSplitToFilesCommand);

		assert.strictEqual(read(table), tableFile);
		assert.deepStrictEqual(driver.run.warnings, ['dbFlux: nothing found to split by! You have to put -- File: ../relative/path/to/file.sql below contend to be splitted']);
	});

	test('Join Files without an existing referenced file warns and keeps the file', async () => {
		const table = 'db/demo/tables/emp.sql';
		const content = `${tableFile}-- File: constraints/primaries/emp_pk.sql\n`;
		writeProjectFiles(testWorkspaceRoot(), { ...dbFlowEnvFiles('SINGLE'), [table]: content });
		await runOn(table, registerJoinFromFilesCommand);

		assert.strictEqual(read(table), content);
		assert.deepStrictEqual(driver.run.warnings, ['dbFlux: nothing found to join! You have to use: -- File: ../relative/path/to/file.sql to refer to files which should be joined']);
	});

	test('Scan for dependent files without dependent files warns and keeps the file', async () => {
		const table = 'db/demo/tables/emp.sql';
		writeProjectFiles(testWorkspaceRoot(), { ...dbFlowEnvFiles('SINGLE'), [table]: tableFile });
		await runOn(table, registerReverseBuildFromFilesCommand);

		assert.strictEqual(read(table), tableFile);
		assert.deepStrictEqual(driver.run.warnings, ['dbFlux: nothing found ... \n Files have to include tablename.']);
	});
});
