import { config } from 'dotenv';
import { resolve } from 'node:path';

// Do not depend on the terminal's current directory to locate server secrets.
config({ path: resolve(import.meta.dirname, '.env') });
