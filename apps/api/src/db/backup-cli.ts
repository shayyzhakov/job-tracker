// `pnpm db:export [file] [--aws]` writes the whole table to a JSON file; `pnpm db:import <file> [--force] [--aws]`
// loads one. Both use the DYNAMODB_TABLE / DYNAMODB_ENDPOINT / AWS credentials of the environment, so the same
// commands work against DynamoDB Local and AWS. `--aws` ignores DYNAMODB_ENDPOINT (which the local .env sets) and
// uses the real table with the shell's AWS credentials (e.g. AWS_PROFILE). Import refuses a non-empty table unless
// --force (items with the same key are then overwritten; nothing is deleted).
// See "Hibernate and restore" in infra/README.md.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { countItems, exportTable, importItems, parseBackup } from './backup.js';
import { createDb, resolveDbConfig } from './dynamo.js';

// pnpm runs package scripts from apps/api; resolve relative paths against the directory the user typed them in.
const cwd = process.env.INIT_CWD ?? process.cwd();
const [command, ...rest] = process.argv.slice(2);
const force = rest.includes('--force');
const fileArg = rest.find((a) => !a.startsWith('--'));
if (rest.includes('--aws')) delete process.env.DYNAMODB_ENDPOINT;

const config = resolveDbConfig();
const { db, close } = createDb(config);
const where = `table ${config.table} (${config.endpoint ?? `AWS ${config.region}`})`;

try {
  if (command === 'export') {
    const stamp = new Date().toISOString().slice(0, 10);
    const file = resolve(cwd, fileArg ?? `backups/job-tracker-${stamp}.json`);
    const backup = await exportTable(db);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, `${JSON.stringify(backup, null, 2)}\n`, { mode: 0o600 });
    console.log(`Exported ${backup.count} item(s) from ${where} to ${file}`);
  } else if (command === 'import') {
    if (!fileArg) throw new Error('Usage: pnpm db:import <backup.json> [--force]');
    const file = resolve(cwd, fileArg);
    const backup = parseBackup(JSON.parse(await readFile(file, 'utf8')));
    const existing = await countItems(db, 1);
    if (existing > 0 && !force) {
      throw new Error(
        `${where} is not empty. Re-run with --force to write the backup over it (same keys are overwritten).`,
      );
    }
    const written = await importItems(db, backup.items);
    console.log(
      `Imported ${written} item(s) exported on ${backup.exportedAt} from ${backup.table} into ${where}`,
    );
  } else {
    throw new Error('Usage: backup-cli.ts export [file] | import <file> [--force]');
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await close();
}
