import { createApp } from './bootstrap.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = await createApp(config);
await app.listen(config.PORT);
console.log(`API listening on http://localhost:${config.PORT}/api/v1`);
