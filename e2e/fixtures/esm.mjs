import assert from 'node:assert/strict';
import { createReadStream, writeFileSync } from 'node:fs';
import { pipeline } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { parse } from 'xml-each';
import feed from './feed.cjs';

await feed.writeFeed('feed.xml.gz');

// Loads both kinds of records into a slow "database", in batches.
const saved = { songs: 0, rights: 0 };
let lastSong;
function batcher(key) {
  let rows = [];
  const flush = async () => {
    await new Promise(setImmediate);
    saved[key] += rows.length;
    rows = [];
  };
  return { add: async (row) => rows.push(row) >= 1000 && (await flush()), flush };
}
const songs = batcher('songs');
const rights = batcher('rights');
const parser = parse(pipeline(createReadStream('feed.xml.gz'), createGunzip(), () => {}));
await Promise.all([
  parser.eachAsync('Song', (song) => {
    lastSong = song;
    return songs.add(song);
  }),
  parser.eachAsync('Song-Rights', rights.add),
]);
await songs.flush();
await rights.flush();

assert.deepEqual(saved, { songs: feed.SONGS, rights: feed.SONGS });
assert.equal(lastSong.$.id, String(feed.SONGS));
assert.equal(lastSong.Title.$text, `Canción ñ ${feed.SONGS}`);
assert.equal(lastSong.Artist.$text, 'Ana & Luis');
assert.equal(lastSong.Notes.$text, '<b>live</b>');

writeFileSync('cut.xml', '<Feed><Song>one</Song><Song>');
await assert.rejects(parse(createReadStream('cut.xml')).eachAsync('Song', () => {}));
await assert.rejects(
  parse(createReadStream('missing.xml')).eachAsync('Song', () => {}),
  {
    code: 'ENOENT',
  },
);
console.log(`ok esm: ${saved.songs + saved.rights} records with eachAsync`);
