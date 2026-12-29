// Usage: node bench/generate.js <file> <records>
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const [file, records] = process.argv.slice(2);

function* people(count) {
  yield '<?xml version="1.0" encoding="UTF-8"?>\n<people>\n';
  for (let id = 1; id <= count; id += 1) {
    yield `  <person id="${id}">
    <firstName>José ${id}</firstName>
    <lastName>O&apos;Neil</lastName>
    <email type="work">person${id}@example.com</email>
    <address><street>${id} Main Street</street><city>Santo Domingo</city></address>
  </person>\n`;
  }
  yield '</people>\n';
}

await pipeline(Readable.from(people(Number(records))), createWriteStream(file));
