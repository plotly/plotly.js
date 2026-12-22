/**
 * Join the slides into index.html, one page that opens from disk.
 *
 * Run: node devtools/performance_report/build.mjs
 */
import fs from 'fs';
import path from 'path';

const here = import.meta.dirname;
const read = (file) => fs.readFileSync(path.join(here, file), 'utf8');

const slides = JSON.parse(read('order.json')).map((id) => read(`slides/${id}.html`).trim());

fs.writeFileSync(
    path.join(here, 'index.html'),
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>plotly.js: performance investigations</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;600&family=JetBrains+Mono:wght@400;600&display=swap">
<style>
* { margin: 0; }
body { background: #e4e7ec; font-size: 32px; line-height: 1.2; zoom: 0.6; }
body > section { width: 1920px; height: 1080px; overflow: hidden; position: relative; margin: 0 auto 32px; }
aside { display: none; }
table { border-collapse: separate; border-spacing: 0; }
@page { size: 1920px 1080px; margin: 0; }
@media print { body { zoom: 1; background: none; } body > section { margin: 0; break-after: page; } }
${read('deck.css').trim()}
</style>
</head>
<body>
${slides.join('\n')}
</body>
</html>
`
);
console.log(`${slides.length} slides → index.html`);
