import { createApp } from './app.js';
import { createDb } from './db.js';

const port = Number(process.env.PORT || 3000);

const db = await createDb();
const app = createApp(db);

const server = app.listen(port, () => {
  console.log(`Transfers service listening on port ${port}`);
});

// Finish open requests and close the database when the container is stopped.
function shutdown() {
  server.close(async () => {
    await db.close();
    process.exit(0);
  });
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
