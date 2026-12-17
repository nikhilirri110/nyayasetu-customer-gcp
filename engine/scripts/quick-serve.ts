// Local only: the engine's quick API (including Nyaya Setu's browser) without the
// plan runner, for trying UI changes next to a running engine container.
//   ENGINE_PORT=8788 npx tsx scripts/quick-serve.ts
import { createServer } from 'node:http';
import { handleQuick } from '../src/quick.js';
import { recoverBrowseTasks } from '../src/browse.js';

await recoverBrowseTasks();
const port = Number(process.env.ENGINE_PORT || 8788);
createServer(async (req, res) => { if (!(await handleQuick(req, res))) { res.writeHead(404); res.end(); } }).listen(port, () => console.log(`[quick-serve] :${port}`));
