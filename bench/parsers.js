// Each parser reads the file and calls `visit(id, firstName)` for every person.
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';

export const parsers = {
  'xml-each (each)': async (file, visit) => {
    const { parse } = await import('../dist/index.js');
    const parser = parse(createReadStream(file));
    parser.each('person', (person) => visit(person.$.id, person.firstName.$text));
    await new Promise((resolve, reject) => parser.on('end', resolve).on('error', reject));
  },

  'xml-each (eachAsync)': async (file, visit) => {
    const { parse } = await import('../dist/index.js');
    await parse(createReadStream(file)).eachAsync('person', async (person) =>
      visit(person.$.id, person.firstName.$text),
    );
  },

  'xml-flow': async (file, visit) => {
    const { default: flow } = await import('xml-flow');
    const parser = flow(createReadStream(file));
    // xml-flow makes names lowercase by default.
    parser.on('tag:person', (person) => visit(person.$attrs.id, person.firstname));
    await new Promise((resolve, reject) => parser.on('end', resolve).on('error', reject));
  },

  'fast-xml-parser': async (file, visit) => {
    const { XMLParser } = await import('fast-xml-parser');
    const parser = new XMLParser({ ignoreAttributes: false, parseTagValue: false });
    const { people } = parser.parse(await readFile(file, 'utf8'));
    for (const person of people.person) visit(person['@_id'], person.firstName);
  },

  xml2js: async (file, visit) => {
    const { parseStringPromise } = await import('xml2js');
    const { people } = await parseStringPromise(await readFile(file, 'utf8'));
    for (const person of people.person) visit(person.$.id, person.firstName[0]);
  },
};
