import { loadConfig } from '../src/config.mjs';
import { validateProject } from '../src/validate.mjs';

const [projectsDir, id] = process.argv.slice(2);
const result = await validateProject({ ...loadConfig(), projectsDir }, id);
console.log('BENCH_VALIDATE_JSON=' + JSON.stringify(result));
