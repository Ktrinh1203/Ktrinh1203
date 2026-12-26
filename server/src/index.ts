import { env } from './config/env.js';
import { createApp } from './app.js';
import { prisma } from './lib/prisma.js';
import {
  attachHardwareWebSocketServer,
  closeAllHardwareWsConnections,
} from './modules/devices/hardware.ws.js';
import { validateStateStoreStartup } from './modules/state-store/state-store.config.js';
import { getStateStoreConfig } from './modules/state-store/state-store.registry.js';

async function boot() {
  const startupResult = await validateStateStoreStartup(prisma, getStateStoreConfig());
  if (startupResult.backend !== 'json') {
    console.log(
      `[state-store] initialized backend=${startupResult.backend} verifiedTables=${startupResult.verifiedTables.length}`,
    );
  }

  const app = createApp();

  const server = app.listen(env.PORT, () => {
    console.log(`[server] PBL4_Web API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
    console.log(`[server] Hardware WebSocket gateway ready at ws://localhost:${env.PORT}/ws/hardware`);
  });

  attachHardwareWebSocketServer(server);

  // Periodically purge expired sessions.
  const cleanup = setInterval(
    () => {
      prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch((err) => {
        console.error('[server] session cleanup failed', err);
      });
    },
    60 * 60 * 1000,
  );
  cleanup.unref();

  async function shutdown(signal: string) {
    console.log(`[server] ${signal} received, shutting down`);
    closeAllHardwareWsConnections();
    server.close();
    await prisma.$disconnect();
    process.exit(0);
  }
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

boot().catch((err) => {
  console.error('[server] fatal startup failure', err);
  process.exit(1);
});
