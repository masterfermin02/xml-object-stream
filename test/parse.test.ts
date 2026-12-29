import { createReadStream } from 'node:fs';
import { PassThrough, pipeline, Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { createGunzip, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import xml, { parse, type ParseOptions, type XmlNode } from '../src/index.js';

const PEOPLE = `<?xml version="1.0"?>
<root>
  <person id="1">
    <firstName>Ana</firstName>
    <note author="Joe">first</note>
    <note author="Jim">second</note>
    <empty/>
  </person>
  <person id="2"><firstName>Luis</firstName></person>
</root>`;

function collect(source: Readable, name: string, options?: ParseOptions): Promise<XmlNode[]> {
  return new Promise((resolve, reject) => {
    const nodes: XmlNode[] = [];
    const parser = parse(source, options);
    parser.each(name, (node) => nodes.push(node));
    parser.on('end', () => resolve(nodes)).on('error', reject);
  });
}

describe('each', () => {
  it('converts every matching element to an object', async () => {
    const [ana, luis, ...rest] = await collect(Readable.from([PEOPLE]), 'person');
    expect(rest).toEqual([]);
    expect(ana.$name).toBe('person');
    expect(ana.$.id).toBe('1');
    expect(ana.firstName.$text).toBe('Ana');
    expect(ana.note.$.author).toBe('Jim');
    expect(ana.$children?.map((child) => child.$name)).toEqual([
      'firstName',
      'note',
      'note',
      'empty',
    ]);
    expect(ana.empty).toEqual({ $name: 'empty', $: {} });
    expect(luis.firstName.$text).toBe('Luis');
  });

  it('gives the same result when the input arrives one byte at a time', async () => {
    const doc = '<r><p a="ñ">áéí 😀 &amp; <![CDATA[<b>]]></p></r>';
    const bytes = [...Buffer.from(doc)].map((byte) => Buffer.from([byte]));
    const [node] = await collect(Readable.from(bytes), 'p');
    expect(node).toEqual({ $name: 'p', $: { a: 'ñ' }, $text: 'áéí 😀 & <b>' });
  });

  it('strips namespaces by default and keeps them on request', async () => {
    const doc = '<r><me:item>one</me:item></r>';
    expect(await collect(Readable.from([doc]), 'item')).toHaveLength(1);
    const kept = await collect(Readable.from([doc]), 'me:item', { stripNamespaces: false });
    expect(kept.map((node) => node.$name)).toEqual(['me:item']);
  });

  it('keeps an element nested in one of the same name as its child', async () => {
    const nodes = await collect(Readable.from(['<r><a id="1"><a id="2"/></a></r>']), 'a');
    expect(nodes).toHaveLength(1);
    expect(nodes[0].a.$.id).toBe('2');
  });

  it('supports several callbacks on one parser', async () => {
    const seen: string[] = [];
    const parser = parse(Readable.from(['<r><a><b/></a><b/></r>']));
    parser.each('a', (node) => seen.push(node.$name));
    parser.each('b', (node) => seen.push(node.$name));
    await new Promise<void>((resolve) => parser.on('end', resolve));
    expect(seen.sort()).toEqual(['a', 'b', 'b']);
  });

  it('treats prototype names as plain data', async () => {
    const [node] = await collect(Readable.from(['<r><p><__proto__>x</__proto__></p></r>']), 'p');
    expect(node['__proto__'].$text).toBe('x');
    expect(node.toString).toBeUndefined();
    expect(({} as XmlNode).$text).toBeUndefined();
  });
});

describe('errors', () => {
  it.each([
    ['mismatched tags', '<r><a></b></r>'],
    ['a truncated document', '<r><a></a>'],
    ['an empty document', ''],
  ])('reports %s once', async (_name, doc) => {
    const errors: Error[] = [];
    let ended = false;
    const parser = parse(Readable.from([Buffer.from(doc)]));
    parser.on('error', (error) => errors.push(error)).on('end', () => (ended = true));
    await new Promise<void>((resolve) => parser.on('close', resolve));
    expect(errors).toHaveLength(1);
    expect(ended).toBe(false);
  });

  it('forwards source errors', async () => {
    const source = new PassThrough();
    const result = collect(source, 'a');
    source.destroy(new Error('disk failure'));
    await expect(result).rejects.toThrow('disk failure');
  });
});

describe('eachAsync', () => {
  it('runs callbacks one at a time and waits for all of them', async () => {
    let active = 0;
    let maxActive = 0;
    const seen: string[] = [];
    await parse(Readable.from([PEOPLE])).eachAsync('person', async (node) => {
      maxActive = Math.max(maxActive, ++active);
      await delay(5);
      seen.push(node.$.id);
      active -= 1;
    });
    expect(seen).toEqual(['1', '2']);
    expect(maxActive).toBe(1);
  });

  it('handles several element names in document order', async () => {
    const doc = '<r><Song/><Song-Action/><Song/><Song-Action/></r>';
    const parser = parse(Readable.from([doc]));
    const seen: string[] = [];
    let endedAfter = 0;
    parser.on('end', () => (endedAfter = seen.length));
    const record = async (node: XmlNode) => {
      await delay(2);
      seen.push(node.$name);
    };
    await Promise.all([parser.eachAsync('Song', record), parser.eachAsync('Song-Action', record)]);
    expect(seen).toEqual(['Song', 'Song-Action', 'Song', 'Song-Action']);
    expect(endedAfter).toBe(4);
  });

  it('rejects every pending call when one callback throws', async () => {
    const parser = parse(Readable.from(['<r><a/><b/></r>']));
    const results = await Promise.allSettled([
      parser.eachAsync('a', () => Promise.reject(new Error('boom'))),
      parser.eachAsync('b', () => {}),
    ]);
    expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected']);
  });

  it('reads gzip input and reports a missing file through a pipeline', async () => {
    const seen: string[] = [];
    const gunzip = pipeline(Readable.from([gzipSync(PEOPLE)]), createGunzip(), () => {});
    await parse(gunzip).eachAsync('person', (node) => seen.push(node.$.id));
    expect(seen).toEqual(['1', '2']);

    const missing = pipeline(createReadStream('/does/not/exist'), createGunzip(), () => {});
    await expect(parse(missing).eachAsync('person', () => {})).rejects.toThrow('ENOENT');
  });

  it('holds the source back while a callback is pending', async () => {
    let produced = 0;
    function* chunks() {
      yield '<r>';
      for (; produced < 500; produced++) yield '<a/>';
      yield '</r>';
    }
    const source = Readable.from(chunks(), { highWaterMark: 1 });
    let handled = 0;
    let maxAhead = 0;
    await parse(source).eachAsync('a', async () => {
      await delay(0);
      handled += 1;
      maxAhead = Math.max(maxAhead, produced - handled);
    });
    expect(handled).toBe(500);
    expect(maxAhead).toBeLessThan(10);
  });

  it('stays paused after a callback if the user paused', async () => {
    const source = Readable.from(['<r><a/>', '<a/>', '</r>']);
    const parser = parse(source);
    let handled = 0;
    const done = parser.eachAsync('a', () => {
      handled += 1;
      if (handled === 1) parser.pause();
    });
    await delay(20);
    expect(handled).toBe(1);
    parser.resume();
    await done;
    expect(handled).toBe(2);
  });

  it('rejects and stops when a callback throws', async () => {
    let calls = 0;
    const source = Readable.from([PEOPLE]);
    const done = parse(source).eachAsync('person', async () => {
      calls += 1;
      throw new Error('boom');
    });
    await expect(done).rejects.toThrow('boom');
    await delay(5);
    expect(calls).toBe(1);
    expect(source.destroyed).toBe(true);
  });

  it('rejects on invalid XML and on a source that closes early', async () => {
    const invalid = parse(Readable.from(['<r><a></b>'])).eachAsync('a', () => {});
    await expect(invalid).rejects.toThrow();
    const source = new PassThrough();
    const closed = parse(source).eachAsync('a', () => {});
    source.write('<r>');
    source.destroy();
    await expect(closed).rejects.toThrow('closed before the XML ended');
  });
});

it('also has a default export', () => {
  expect(xml.parse).toBe(parse);
});
