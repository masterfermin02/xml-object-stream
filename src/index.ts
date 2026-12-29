import { EventEmitter } from 'node:events';
import { SaxesParser } from 'saxes';

export interface ParseOptions {
  /** Remove namespace prefixes from element names (`me:item` becomes `item`). Default: `true`. */
  stripNamespaces?: boolean;
}

/** An XML element converted to an object. */
export interface XmlNode {
  /** Element name. */
  $name: string;
  /** Attributes by name. */
  $: Record<string, string>;
  /** Text directly inside the element, if it has any. */
  $text?: string;
  /** Child elements in document order, if there are any. */
  $children?: XmlNode[];
  /** The last child element with the given name. */
  // `any` because `$`-prefixed keys share this index signature with child names.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [childName: string]: any;
}

export interface ParserEvents {
  end: [];
  error: [error: Error];
  close: [];
}

export interface Parser {
  /** Calls `callback` for every element called `nodeName`. */
  each(nodeName: string, callback: (node: XmlNode) => void): void;
  /**
   * Calls `callback` for every element called `nodeName`, one at a time, and pauses the source
   * while a callback is pending. Resolves when the document ends and every callback has finished.
   * Rejects if the source, the XML or a callback fails.
   */
  eachAsync(nodeName: string, callback: (node: XmlNode) => unknown): Promise<void>;
  on<E extends keyof ParserEvents>(event: E, listener: (...args: ParserEvents[E]) => void): Parser;
  /** Pauses the source stream. */
  pause(): void;
  /** Resumes the source stream. */
  resume(): void;
}

interface Collector {
  nodeName: string;
  /** Open elements, from the matched element down to the current one. */
  stack: XmlNode[];
  deliver: (node: XmlNode) => void;
}

function stripPrefix(name: string): string {
  return name.slice(name.lastIndexOf(':') + 1);
}

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

function createNode(name: string, attributes: Record<string, string>): XmlNode {
  // No prototype, so an element called `constructor` or `__proto__` is only ever data.
  const node = Object.create(null) as XmlNode;
  node.$name = name;
  node.$ = attributes;
  return node;
}

/** Reads XML from `source` and hands out the elements you ask for as objects, one at a time. */
export function parse(source: NodeJS.ReadableStream, options: ParseOptions = {}): Parser {
  const { stripNamespaces = true } = options;
  const emitter = new EventEmitter<ParserEvents>();
  const decoder = new TextDecoder();
  const sax = new SaxesParser();
  const collectors: Collector[] = [];
  const rejections: ((error: Error) => void)[] = [];

  let state: 'reading' | 'ended' | 'failed' = 'reading';
  let pausedByUser = false;
  let pendingAsync = 0;
  // Settles once every eachAsync callback queued so far has finished.
  let asyncWork: Promise<void> = Promise.resolve();

  function fail(error: Error): void {
    if (state === 'failed') return;
    state = 'failed';
    for (const reject of rejections) reject(error);
    // A caller awaiting eachAsync already gets the error, so 'error' needs no listener then.
    if (rejections.length === 0 || emitter.listenerCount('error') > 0) {
      process.nextTick(() => emitter.emit('error', error));
    }
    (source as { destroy?: () => void }).destroy?.();
  }

  function addText(text: string): void {
    for (const { stack } of collectors) {
      const current = stack.at(-1);
      if (current) current.$text = (current.$text ?? '') + text;
    }
  }

  sax.on('error', fail);
  sax.on('text', addText);
  sax.on('cdata', addText);

  sax.on('opentag', (tag) => {
    const name = stripNamespaces ? stripPrefix(tag.name) : tag.name;
    for (const { nodeName, stack } of collectors) {
      if (stack.length > 0 || name === nodeName) {
        stack.push(createNode(name, { ...tag.attributes }));
      }
    }
  });

  sax.on('closetag', () => {
    if (state === 'failed') return;
    for (const { stack, deliver } of collectors) {
      const node = stack.pop();
      if (!node) continue;
      const parent = stack.at(-1);
      if (parent) {
        (parent.$children ??= []).push(node);
        parent[node.$name] = node;
      } else {
        deliver(node);
      }
    }
  });

  source.on('data', (chunk: Buffer | string) => {
    if (state !== 'reading') return;
    sax.write(typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true }));
  });

  source.on('end', () => {
    if (state !== 'reading') return;
    sax.write(decoder.decode());
    // Reports a document that stops halfway.
    sax.close();
    if (state !== 'reading') return;
    state = 'ended';
    void asyncWork.then(() => {
      if (state === 'ended') process.nextTick(() => emitter.emit('end'));
    });
  });

  source.on('error', (error: unknown) => fail(toError(error)));

  source.on('close', () => {
    if (state === 'reading') fail(new Error('The source stream closed before the XML ended'));
    process.nextTick(() => emitter.emit('close'));
  });

  const parser: Parser = {
    each(nodeName, callback) {
      collectors.push({
        nodeName,
        stack: [],
        deliver: (node) => process.nextTick(callback, node),
      });
    },

    eachAsync(nodeName, callback) {
      return new Promise<void>((resolve, reject) => {
        rejections.push(reject);
        emitter.once('end', resolve);

        collectors.push({
          nodeName,
          stack: [],
          deliver: (node) => {
            pendingAsync += 1;
            source.pause();
            asyncWork = asyncWork.then(async () => {
              try {
                if (state !== 'failed') await callback(node);
              } catch (error) {
                fail(toError(error));
              }
              pendingAsync -= 1;
              if (pendingAsync === 0 && !pausedByUser && state === 'reading') source.resume();
            });
          },
        });
      });
    },

    on(event, listener) {
      emitter.on(event, listener as never);
      return parser;
    },

    pause() {
      pausedByUser = true;
      source.pause();
    },

    resume() {
      pausedByUser = false;
      if (pendingAsync === 0) source.resume();
    },
  };

  return parser;
}

export default { parse };
