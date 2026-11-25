import { run, plan, status, verify } from './runner.js';
import { safeMessage } from './helpers.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export async function main(args = process.argv.slice(2)) {
  let close;
  try {
    if (args.includes('--help') || args.includes('-h')) {
      console.log('Usage: migrate [up|plan|status|verify] [--dry-run] [--to MIGRATION_ID]\nForward-only migrations; up applies pending steps, plan is read-only, status lists history, verify checks data/indexes.');
      return;
    }
    let command = 'up',
      dryRun = false,
      to;
    if (args[0] && !args[0].startsWith('--')) command = args.shift();
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--dry-run') dryRun = true;else if (args[i] === '--to' && args[i + 1]) to = args[++i];else throw new Error('Unknown migration argument: ' + args[i]);
    }
    if (!['up', 'plan', 'status', 'verify'].includes(command)) throw new Error('Use up, plan, status or verify. These migrations are forward-only and never delete merchant data.');
    if (['status', 'verify'].includes(command) && (to || dryRun)) throw new Error('--to and --dry-run apply only to up or plan.');
    const database = await import('../config/database.js');
    close = database.closeDatabase;
    const connection = await database.connectDatabase({
      autoIndex: false
    });
    const options = {
      to,
      dryRun
    };
    const result = command === 'status' ? {
      mode: 'status',
      migrations: await status(connection)
    } : command === 'verify' ? await verify(connection) : command === 'plan' ? await plan(connection, options) : await run(connection, options);
    console.log(JSON.stringify(result, null, 2));
    if (result.issues?.length || result.ok === false) process.exitCode = 1;
    return result;
  } catch (error) {
    console.error(JSON.stringify({
      error: safeMessage(error),
      details: error.details || []
    }, null, 2));
    process.exitCode = 1;
  } finally {
    if (close) await close();
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
