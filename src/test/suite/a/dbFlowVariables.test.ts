import * as assert from 'assert';

import { parseDBFlowVariables } from '../../../provider/AbstractBashTaskProvider';

suite('dbFlow VAR_LIST variables', () => {
	test('parses allowlisted variables and preserves their apply.env values', () => {
		const variables = parseDBFlowVariables(
			{
				VAR_LIST: 'STAGE:DEPOT_PATH:STAGE',
				STAGE: 'develop',
			},
				{ DEPOT_PATH: '../_depot' },
		);

		assert.deepStrictEqual(variables.names, ['STAGE', 'DEPOT_PATH']);
		assert.deepStrictEqual(variables.values, {
			STAGE: 'develop',
			DEPOT_PATH: '../_depot',
		});
	});

	test('ignores invalid names and falls back to inherited environment values', () => {
		const variables = parseDBFlowVariables(
			{
				VAR_LIST: 'STAGE:BAD-NAME:MISSING',
				STAGE: '',
			},
			{ MISSING: 'from-process' },
		);

		assert.deepStrictEqual(variables.names, ['STAGE', 'MISSING']);
		assert.deepStrictEqual(variables.values, {
			STAGE: '',
			MISSING: 'from-process',
		});
	});
});
