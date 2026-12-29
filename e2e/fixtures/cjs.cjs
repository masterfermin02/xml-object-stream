const assert = require('node:assert/strict');
const { createReadStream } = require('node:fs');
const { createGunzip } = require('node:zlib');
const { parse } = require('xml-each');
const feed = require('./feed.cjs');

// Reads the feed that esm.mjs wrote.
let count = 0;
const parser = parse(createReadStream('feed.xml.gz').pipe(createGunzip()));
parser.each('Song', () => count++);
parser.on('error', (error) => {
  throw error;
});
parser.on('end', () => {
  assert.equal(count, feed.SONGS);
  console.log(`ok cjs: ${count} records with each`);
});
process.on('exit', () => assert.equal(count, feed.SONGS));
