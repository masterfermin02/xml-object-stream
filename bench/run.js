// Usage: node bench/run.js [records...]
// Prints a Markdown report. On GitHub Actions it also goes to the job summary.
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsers } from './parsers.js';

// Short runs are noisy, so they are repeated. Long ones average out by themselves.
const runsFor = (records) => (records < 1_000_000 ? 3 : 1);
const sizes = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [100_000];
if (!sizes.every((size) => Number.isInteger(size) && size > 1)) {
  throw new Error('Record counts must be whole numbers above 1');
}

const script = (name) => fileURLToPath(new URL(name, import.meta.url));
const format = (number) => Math.round(number).toLocaleString('en-US');
const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

function measure(name, file, records) {
  const results = [];
  for (let run = 0; run < runsFor(records); run += 1) {
    const child = spawnSync(process.execPath, [script('measure.js'), name, file, String(records)], {
      encoding: 'utf8',
    });
    if (child.status !== 0) {
      console.error(`${name} failed with ${format(records)} records:\n${child.stderr}`);
      // Running out of memory is a result for the other libraries, but a bug in this one.
      if (name.startsWith('xml-each')) process.exitCode = 1;
      return /heap out of memory/i.test(child.stderr) ? 'out of memory' : 'failed';
    }
    results.push(JSON.parse(child.stdout));
  }
  return {
    seconds: median(results.map((result) => result.seconds)),
    peakMB: median(results.map((result) => result.peakMB)),
  };
}

const directory = mkdtempSync(join(tmpdir(), 'xml-each-bench-'));
const report = [
  '## Benchmark',
  '',
  `Node.js ${process.version}, ${cpus()[0]?.model.trim() ?? 'unknown CPU'}.`,
];

try {
  for (const records of sizes) {
    const file = join(directory, `${records}.xml`);
    const generated = spawnSync(process.execPath, [script('generate.js'), file, String(records)], {
      stdio: 'inherit',
    });
    if (generated.status !== 0) throw new Error('Could not generate the XML file');

    const megabytes = format(statSync(file).size / 1e6);
    const runs = runsFor(records) === 1 ? '1 run' : `median of ${runsFor(records)} runs`;
    report.push('', `### ${format(records)} records (${megabytes} MB, ${runs})`, '');
    report.push('| Parser | Time | Records/s | Peak memory |', '| --- | ---: | ---: | ---: |');
    for (const name of Object.keys(parsers)) {
      const result = measure(name, file, records);
      report.push(
        typeof result === 'string'
          ? `| ${name} | ${result} | | |`
          : `| ${name} | ${result.seconds.toFixed(2)} s | ${format(records / result.seconds)} | ${format(result.peakMB)} MB |`,
      );
    }
    rmSync(file);
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}

const markdown = `${report.join('\n')}\n`;
console.log(markdown);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
