import { sendError } from '../../../common/responses/apiResponse.js';
import { MAX_TRACKED_IPS, REQUEST_WINDOW_MS, REQUESTS_PER_IP } from '../constants/foundation.js';

export function createRateLimiter({ now = Date.now } = {}) {
  const requests = new Map();
  let resetsAt = 0;

  return (req, res, next) => {
    const time = now();
    if (time >= resetsAt) {
      requests.clear();
      resetsAt = time + REQUEST_WINDOW_MS;
    }

    // Use the socket peer so a client cannot select a bucket via forwarded headers.
    const peer = req.socket.remoteAddress;
    const count = requests.get(peer) || 0;
    if (count >= REQUESTS_PER_IP || (!count && requests.size >= MAX_TRACKED_IPS)) {
      res.setHeader('Retry-After', String(Math.ceil((resetsAt - time) / 1000)));
      return sendError(res, 'Too many requests', 'RATE_LIMITED', 429);
    }

    requests.set(peer, count + 1);
    return next();
  };
}
