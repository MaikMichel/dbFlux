// Sets (undefined: removes) variables of process.env for a test; dispose puts back the values from before,
// also when the test changed them itself.
export function withEnvironment(values: Record<string, string | undefined>): { dispose: () => void } {
	const originals = Object.fromEntries(Object.keys(values).map(name => [name, process.env[name]]));
	const apply = (env: Record<string, string | undefined>) => {
		for (const [name, value] of Object.entries(env)) {
			if (value === undefined) {
				delete process.env[name];
			} else {
				process.env[name] = value;
			}
		}
	};
	apply(values);
	return { dispose: () => apply(originals) };
}
