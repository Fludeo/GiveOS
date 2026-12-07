import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
	resolve: {
		alias: {
			'#lib': path.resolve(import.meta.dirname, './src/lib'),
			$lib: path.resolve(import.meta.dirname, './src/lib')
		}
	},
	oxc: {
		tsconfig: {
			configFile: false
		}
	},
	test: {
		environment: 'node',
		include: ['src/**/*.test.ts']
	}
});
