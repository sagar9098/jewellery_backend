// Compatibility entry point for existing installations.
import {main} from '../../migrations/cli.js';
await main(process.argv.slice(2));
