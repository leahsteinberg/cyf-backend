import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * Protects internal job endpoints. The caller (the scheduler) must send
 * `Authorization: Bearer <CRON_SECRET>`. If CRON_SECRET isn't set, the endpoint is off.
 */
export const requireCronSecret = (req: Request, res: Response, next: NextFunction) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) {
        return res.status(503).json({ error: 'Scheduled jobs are not configured' });
    }

    const provided = req.headers.authorization?.replace(/^Bearer /, '') ?? '';
    const a = Buffer.from(provided);
    const b = Buffer.from(secret);
    // timingSafeEqual: comparison time doesn't reveal how much of the secret matched.
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
        return res.status(401).json({ error: 'Unauthorized' });
    }
    next();
};
