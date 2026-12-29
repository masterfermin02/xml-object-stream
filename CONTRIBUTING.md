# Contributing

You need Node.js 22 or later.

```sh
npm install
npm test
```

| Command                 | What it does                                                                                   |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| `npm test`              | Runs the tests with Vitest.                                                                    |
| `npm run test:e2e`      | Builds and packs the library, installs it in an empty project and reads a large feed.          |
| `npm run bench`         | Compares speed and memory with other parsers. Takes record counts: `npm run bench -- 1000000`. |
| `npm run lint`          | Runs ESLint and checks formatting.                                                             |
| `npm run format`        | Formats the code with Prettier.                                                                |
| `npm run typecheck`     | Checks types.                                                                                  |
| `npm run build`         | Builds ESM, CommonJS and type declarations into `dist`.                                        |
| `npm run check:package` | Checks that the built package resolves correctly for users.                                    |

## Releasing

1. Run `npm version patch` (or `minor`, `major`) on `main` and push the commit and its tag.
2. Run `npm publish`. It runs every check and the build first.
