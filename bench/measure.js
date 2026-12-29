// Usage: node bench/measure.js <parser> <file> <records>
// Runs one parser in its own process, so that peak memory belongs to that parser alone.
import { parsers } from './parsers.js';

const [name, file, records] = process.argv.slice(2);
let count = 0;

const start = performance.now();
await parsers[name](file, (id, firstName) => {
  count += 1;
  if (id !== String(count) || firstName !== `José ${count}`) {
    throw new Error(`Record ${count} was read as ${id}, ${firstName}`);
  }
});
const seconds = (performance.now() - start) / 1000;

if (count !== Number(records)) throw new Error(`Read ${count} of ${records} records`);
console.log(JSON.stringify({ seconds, peakMB: process.resourceUsage().maxRSS / 1024 }));
