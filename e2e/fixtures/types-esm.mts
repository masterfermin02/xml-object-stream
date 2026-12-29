import { createReadStream } from 'node:fs';
import xml, { parse, type Parser, type XmlNode } from 'xml-each';

const parser: Parser = parse(createReadStream('feed.xml'), { stripNamespaces: false });
const done: Promise<void> = parser.eachAsync('Song', async (song: XmlNode) => song.$.id);
void done;
xml.parse(process.stdin).each('Song', (song) => song.$children?.length);
// @ts-expect-error unknown events are rejected
parser.on('finish', () => {});
