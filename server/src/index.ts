import { app, pgPool } from "./app.js";
import { prisma } from "./db.js";
import { stayAwake } from "./lib/awake.js";

const port = Number(process.env.PORT ?? 4000);
const server = app.listen(port, () => {
  console.log(`YUKBOR API listening on http://localhost:${port}`);
});

// Bu manzilni Render o'zi beradi. Boshqa joyda u yo'q, server o'ziga so'rov yubormaydi.
if (process.env.RENDER_EXTERNAL_URL) stayAwake(process.env.RENDER_EXTERNAL_URL);

async function shutdown() {
  server.close(async () => {
    await prisma.$disconnect();
    await pgPool.end();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
