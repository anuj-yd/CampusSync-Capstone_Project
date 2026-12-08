export function registerShutdown(server, disconnect) {
  let stopping = false;

  async function shutdown() {
    if (stopping) return;
    stopping = true;
    const deadline = setTimeout(() => process.exit(1), 10_000);
    deadline.unref();
    try {
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
      await disconnect();
    } catch {
      process.exitCode = 1;
      console.error('CampusSync shutdown failed');
    } finally {
      clearTimeout(deadline);
    }
  }

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
