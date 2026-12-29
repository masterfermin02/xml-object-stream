const { createWriteStream } = require('node:fs');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { createGzip } = require('node:zlib');

exports.SONGS = 300_000;

/** Writes a gzip feed of about 60 MB of XML, with two kinds of records. */
exports.writeFeed = (path) => {
  function* xml() {
    yield '<?xml version="1.0" encoding="UTF-8"?><Feed>';
    for (let id = 1; id <= exports.SONGS; id++) {
      yield `<ns:Song id="${id}"><Title>Canción ñ ${id}</Title><Artist>Ana &amp; Luis</Artist><Notes><![CDATA[<b>live</b>]]></Notes></ns:Song>\n`;
      yield `<Song-Rights><Song-Id>${id}</Song-Id><Territory>DO</Territory></Song-Rights>\n`;
    }
    yield '</Feed>';
  }
  return pipeline(Readable.from(xml()), createGzip({ level: 1 }), createWriteStream(path));
};
