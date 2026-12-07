// Print a results JSON as a markdown table. Usage: node table.mjs results/x.json [more.json ...]
// Later files override earlier ones per scenario/lib, so a partial re-run can be merged in.
import fs from 'fs';
const files = process.argv.slice(2);
const data = {};
let scenarios = {};
for (const f of files) {
    const r = JSON.parse(fs.readFileSync(f, 'utf8'));
    scenarios = { ...scenarios, ...r.scenarios };
    for (const [s, libs] of Object.entries(r.data)) data[s] = { ...(data[s] || {}), ...libs };
}
const libs = [...new Set(Object.values(data).flatMap((d) => Object.keys(d)))];
const cell = (e) => (!e ? '' : e.ms != null ? (e.ms < 10 ? e.ms.toFixed(1) : Math.round(e.ms)) : e.status);
console.log('| scenario | ' + libs.join(' | ') + ' | fastest |');
console.log('|---|' + libs.map(() => '---:').join('|') + '|---|');
for (const [s, row] of Object.entries(data)) {
    const ok = libs.filter((l) => row[l] && row[l].ms != null).sort((a, b) => row[a].ms - row[b].ms);
    console.log('| ' + s + ' | ' + libs.map((l) => cell(row[l])).join(' | ') + ' | ' + (ok[0] || '') + ' |');
}
