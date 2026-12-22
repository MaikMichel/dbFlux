import * as path from 'path';

// compiled to out/test/helpers, so the extension root is three levels up
export const extensionRoot = path.resolve(__dirname, '..', '..', '..');

// the real scripts every level runs
export const shellDir = path.join(extensionRoot, 'dist', 'shell');

// test assets that are not TypeScript: environment snapshots, fake SQL client, fake rest_compile fixtures.
// They live outside src/ because level C (bash, test/c/) reads them as well.
export const testAssetsDir = path.join(extensionRoot, 'test');
export const snapshotDir = path.join(testAssetsDir, 'snapshots');
export const fakesDir = path.join(testAssetsDir, 'fakes');
