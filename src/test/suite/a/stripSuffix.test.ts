import * as assert from 'assert';

import { stripSuffix } from '../../../helper/utilities';

// stripSuffix removes one suffix, not a set of trailing characters (rtrim(.., '.git') turned logging_featureset into logging_featurese)
suite('stripSuffix', () => {
	test('removes the suffix', () => {
		assert.strictEqual(stripSuffix('logging_featureset.git', '.git'), 'logging_featureset');
		assert.strictEqual(stripSuffix('010_grants.sql', '.sql'), '010_grants');
	});

	test('keeps the trailing characters of the suffix when the suffix itself is missing', () => {
		assert.strictEqual(stripSuffix('logging_featureset', '.git'), 'logging_featureset');
		assert.strictEqual(stripSuffix('010_grants', '.sql'), '010_grants');
	});

	test('removes the suffix only once', () => {
		assert.strictEqual(stripSuffix('a.sql.sql', '.sql'), 'a.sql');
	});

	test('takes the suffix literally, not as a pattern', () => {
		assert.strictEqual(stripSuffix('table_xsql', '.sql'), 'table_xsql');
	});

	test('an empty suffix keeps the string', () => {
		assert.strictEqual(stripSuffix('emp', ''), 'emp');
	});
});
