// Builds tas/tas-engine.js and tas/tas-lab.js from src/.  node tas-studio/build.mjs
// Needs esbuild: npm i -D esbuild, or set ESBUILD to an esbuild package folder.
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const esbuild = createRequire(import.meta.url)(process.env.ESBUILD || 'esbuild');
const common = { bundle: true, format: 'iife', target: 'es2022', minify: true, legalComments: 'none', charset: 'ascii', logLevel: 'info', loader: { '.wgsl': 'text' }, banner: { js: '/* Not So Weekly Shorts. Built from tas-studio/ - edit the source, not this file. */' } };
// The game swaps its workers' Math for a slow one, so the engine keeps the browser's under another name (tas/frame.js).
await esbuild.build({ ...common, entryPoints: [path.join(here, 'src/engine/index.ts')], outfile: path.join(here, '../tas/tas-engine.js'), define: { Math: '__tasMath' } });
await esbuild.build({ ...common, entryPoints: [path.join(here, 'src/page/index.ts')], outfile: path.join(here, '../tas/tas-lab.js') });
