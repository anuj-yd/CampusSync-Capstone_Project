import { checkDatabaseHealth } from './prisma.js';

export function createDatabaseReadiness(probe = checkDatabaseHealth, deadlineMs = 3000) {
  let inFlight;

  return function databaseReady() {
    if (inFlight) return inFlight;

    inFlight = new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), deadlineMs);

      function settle(ready) {
        clearTimeout(timer);
        inFlight = undefined;
        resolve(ready);
      }

      // The timer bounds callers only. Hold the slot until Prisma actually settles.
      Promise.resolve().then(probe).then(
        () => settle(true),
        () => settle(false),
      );
    });
    return inFlight;
  };
}

export const databaseReady = createDatabaseReadiness();
