import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
	{
		ignores: [
			'build/',
			'.svelte-kit/',
			'node_modules/',
			'test-results/',
			'playwright-report/',
			'.planning/'
		]
	},
	js.configs.recommended,
	tseslint.configs.recommended,
	svelte.configs['flat/recommended'],
	{
		languageOptions: {
			globals: { ...globals.browser, ...globals.node }
		}
	},
	{
		files: ['**/*.svelte', '**/*.svelte.ts'],
		languageOptions: {
			parserOptions: { parser: tseslint.parser }
		}
	},
	{
		rules: {
			'no-eval': 'error',
			'no-new-func': 'error'
		}
	},
	{
		// The pipeline and the generator must give the same result on every machine.
		files: ['src/lib/core/**/*.ts', 'src/lib/data/**/*.ts', 'src/lib/report/**/*.ts'],
		rules: {
			'no-restricted-properties': [
				'error',
				{ object: 'Math', property: 'random' },
				{ object: 'Math', property: 'log' },
				{ object: 'Math', property: 'log2' },
				{ object: 'Math', property: 'log10' },
				{ object: 'Math', property: 'exp' },
				{ object: 'Math', property: 'pow' },
				{ object: 'Date', property: 'now' }
			],
			'no-restricted-syntax': [
				'error',
				{
					selector: "NewExpression[callee.name='Date'][arguments.length=0]",
					message: 'Core has no clock: pass the date in.'
				},
				{
					selector: "BinaryExpression[operator='**']",
					message: 'The ** operator is engine-approximated; multiply instead.'
				},
				{
					selector: 'CallExpression[callee.property.name=/^toLocale/]',
					message: 'Locale functions differ between machines.'
				}
			]
		}
	},
	{
		files: ['src/**/*.ts', 'src/**/*.svelte', 'src/**/*.svelte.ts'],
		rules: {
			'no-console': 'error',
			'no-restricted-globals': [
				'error',
				{ name: 'localStorage', message: 'Storage is shared across every page on the github.io origin.' },
				{ name: 'sessionStorage', message: 'Storage is shared across every page on the github.io origin.' }
			]
		}
	},
	{
		files: ['src/lib/core/**/*.ts'],
		// Core's tests check the pipeline against the generator's ground truth; core's source never sees it.
		ignores: ['src/lib/core/**/*.test.ts'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					patterns: [
						{
							group: ['svelte', 'svelte/*', '$app/*', '**/ui/**', '**/data/**', '**/report/**'],
							message:
								"Core is framework-free and takes its data as arguments, so it can never read the generator's ground truth."
						}
					]
				}
			]
		}
	},
	{
		files: ['src/lib/data/**/*.ts'],
		ignores: ['src/lib/data/**/*.test.ts'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					patterns: [
						{
							group: ['svelte', 'svelte/*', '$app/*', '**/ui/**', '**/core/**', '**/report/**'],
							message:
								'The generator, the company table and the labels are independent of the pipeline.'
						}
					]
				}
			]
		}
	}
);
