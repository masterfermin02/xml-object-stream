# xml-each

Read huge XML files in Node.js without loading them into memory. Name an element, and you get each one as a plain object, one at a time.

Written in TypeScript. Works with `import` and `require`, and needs no native build.

## Install

```sh
npm install xml-each
```

Requires Node.js 22 or later.

## Usage

Given a `people.xml` with millions of `<person>` elements:

```ts
import { createReadStream } from 'node:fs';
import { parse } from 'xml-each';

const parser = parse(createReadStream('people.xml'));

await parser.eachAsync('person', async (person) => {
  await db.insert({ id: person.$.id, name: person.firstName.$text });
});
```

`eachAsync` waits for each callback before it runs the next, and pauses the file while it waits, so a slow database does not fill up memory. The promise resolves when the whole file is done, and rejects if the file, the XML or a callback fails.

If your callback is synchronous, use `each` and events:

```ts
const parser = parse(createReadStream('people.xml'));

parser.each('person', (person) => console.log(person.firstName.$text));
parser.on('end', () => console.log('done'));
parser.on('error', (error) => console.error(error));
```

Any readable stream works, including HTTP responses. Input is read as UTF-8. For another encoding, set it on the stream, for example `createReadStream(file, { encoding: 'latin1' })`.

## Example: update a database from a large feed

This reads a compressed catalog with two kinds of records and writes them in batches, which is much faster than one query per record:

```ts
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { parse, type XmlNode } from 'xml-each';

function batcher(save: (rows: XmlNode[]) => Promise<void>, size = 1000) {
  let rows: XmlNode[] = [];
  const flush = async () => {
    if (rows.length > 0) await save(rows);
    rows = [];
  };
  const add = async (row: XmlNode) => {
    rows.push(row);
    if (rows.length >= size) await flush();
  };
  return { add, flush };
}

const songs = batcher((rows) => db.upsertSongs(rows));
const rights = batcher((rows) => db.upsertRights(rows));

// A failure to open or decompress the file rejects the promises below.
const xml = pipeline(createReadStream('catalog.xml.gz'), createGunzip(), () => {});
const parser = parse(xml);

await Promise.all([
  parser.eachAsync('Song', songs.add),
  parser.eachAsync('Song-Rights', rights.add),
]);
await songs.flush();
await rights.flush();
// Everything is saved. It is now safe to delete the file or mark it as processed.
```

Use `eachAsync`, not `each`, when the callback is `async`. `each` does not wait, so `end` could fire before your writes finish, and a failed write would be an unhandled rejection.

## Node format

```xml
<person id="42">
  <firstName>Bob</firstName>
  <note author="Joe">First note</note>
  <note author="Jim">Second note</note>
</person>
```

| Expression               | Value                                                |
| ------------------------ | ---------------------------------------------------- |
| `person.$name`           | `'person'`                                           |
| `person.$.id`            | `'42'`                                               |
| `person.firstName.$text` | `'Bob'`                                              |
| `person.note.$.author`   | `'Jim'`, because a name gives you the **last** child |
| `person.$children`       | Every child element, in order                        |

`$text` and `$children` are missing when an element has no text or no children. To get repeated elements, filter `$children`:

```ts
const notes = person.$children?.filter((child) => child.$name === 'note') ?? [];
```

## API

### `parse(stream, options?)`

Returns a parser. Register your callbacks right away, before the stream starts to flow.

- `options.stripNamespaces` (default `true`): turns `<me:item>` into `item`.

### `parser.each(name, callback)`

Calls `callback(node)` for each element called `name`.

### `parser.eachAsync(name, callback)`

Same, but waits for each callback. Returns a promise.

### `parser.on(event, listener)`

- `end`: the document ended and all callbacks finished.
- `error`: the stream failed or the XML is invalid or cut off. Parsing stops, and `end` is not emitted.
- `close`: the stream closed.

### `parser.pause()` and `parser.resume()`

Pause and resume the source stream.

## Credits

The API and node format come from [`xml-object-stream`](https://www.npmjs.com/package/xml-object-stream) by Sean Hess and Jamison Dance. This is a new implementation on top of [`saxes`](https://www.npmjs.com/package/saxes).

## License

[ISC](LICENSE.md)
