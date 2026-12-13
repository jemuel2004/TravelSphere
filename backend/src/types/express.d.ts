import type { SessionUser } from '../../../shared/types.js';

declare global {
  namespace Express {
    interface Request {
      /** The signed-in user, populated by the session middleware. */
      user?: SessionUser;
      /** SHA-256 hash of the current session token (primary key in `sessions`). */
      sessionHash?: string;
      /** Correlation id for logs and error responses. */
      requestId: string;
    }
  }
}

export {};
