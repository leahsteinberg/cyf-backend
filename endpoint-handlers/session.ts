import type { Request } from 'express';
import { UnauthorizedError } from '../backend/errors.js';

/**
 * The signed-in user's id, from the verified session (req.userId, set by
 * attachSession). Newer endpoints use this instead of a userId in the body, so
 * one user can't act on behalf of another.
 */
export const requireSessionUserId = (req: Request): string => {
    if (!req.userId) throw new UnauthorizedError('Sign in again to continue', 'NO_SESSION');
    return req.userId;
};
