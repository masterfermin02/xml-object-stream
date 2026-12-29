import { parse } from 'xml-each';

parse(process.stdin).on('error', (error) => error.message);
