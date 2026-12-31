// Bundles everything into one HTML file that opens with a double-click: node build.mjs
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
const out = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'esm', target: 'es2022', write: false, legalComments: 'inline' });
const code = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = readFileSync('src/page.html', 'utf8').replace('/*GAME*/', () => code);
writeFileSync('../dune-rover.html', html);
console.log((html.length / 1024).toFixed(0) + ' KB');
