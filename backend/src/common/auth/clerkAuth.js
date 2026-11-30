import { forbidden, unauthorized } from '../errors/AppError.js';

/**
 * Clerk token verification middleware.
 * Fails closed if Clerk is not configured or token cannot be verified.
 * In Phase 1 skeleton, @clerk/express verifyToken/getAuth is wired once dependencies are installed.
 */
export function verifyClerkSession(verifyFn) {
  return async (req, _res, next) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return next(unauthorized('Missing or malformed Authorization header'));
      }

      const token = authHeader.slice('Bearer '.length).trim();
      if (!token) {
        return next(unauthorized('Empty bearer token'));
      }

      if (typeof verifyFn !== 'function') {
        return next(unauthorized('Authentication provider is not configured'));
      }

      const sessionClaims = await verifyFn(token);
      if (!sessionClaims || !sessionClaims.sub) {
        return next(unauthorized('Invalid Clerk session'));
      }

      req.auth = {
        clerkUserId: sessionClaims.sub,
      };
      return next();
    } catch {
      return next(unauthorized('Session verification failed'));
    }
  };
}

/**
 * Local user & active status resolution middleware.
 * Role is always resolved from local DB, never from client headers or request body.
 */
export function requireAuth(loadLocalUser) {
  return async (req, _res, next) => {
    try {
      if (!req.auth?.clerkUserId) {
        return next(unauthorized('Authentication required'));
      }
      if (typeof loadLocalUser !== 'function') {
        return next(unauthorized('User resolver is not configured'));
      }

      const localUser = await loadLocalUser(req.auth.clerkUserId);
      if (!localUser || !localUser.active) {
        return next(forbidden('Account is inactive or not provisioned'));
      }

      req.user = localUser;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/**
 * Role-based access control middleware.
 */
export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(unauthorized('Authentication required'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(forbidden('Insufficient role permissions'));
    }
    return next();
  };
}

/**
 * Resource ownership authorization placeholder.
 * Module controllers/services should pass an ownership resolver for non-staff routes.
 */
export function requireOwnership(isOwnerFn) {
  return async (req, _res, next) => {
    try {
      if (!req.user) {
        return next(unauthorized('Authentication required'));
      }
      if (typeof isOwnerFn !== 'function') {
        return next(forbidden('Ownership check is not configured'));
      }
      const allowed = await isOwnerFn(req);
      if (!allowed) {
        return next(forbidden('You do not have access to this resource'));
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
