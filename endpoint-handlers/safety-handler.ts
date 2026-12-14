import type { Request, Response } from 'express';
import { block, listBlockedUsers, report, unblock } from '../backend/safety.js';
import { UnauthorizedError } from '../backend/errors.js';

/**
 * Report/block endpoints (App Store Guideline 1.2). Unlike older endpoints, these take
 * the acting user only from the verified session (req.userId, set by attachSession),
 * never from the body, so one user can't block or report on behalf of another.
 */
const requireSessionUserId = (req: Request): string => {
    if (!req.userId) throw new UnauthorizedError('Sign in again to continue', 'NO_SESSION');
    return req.userId;
};

export const handleBlockUser = async (req: Request, res: Response) => {
    const blockerId = requireSessionUserId(req);
    await block({ blockerId, blockedId: req.body.blockedUserId });
    res.json({ success: true });
};

export const handleUnblockUser = async (req: Request, res: Response) => {
    const blockerId = requireSessionUserId(req);
    await unblock({ blockerId, blockedId: req.body.blockedUserId });
    res.json({ success: true });
};

export const handleGetBlockedUsers = async (req: Request, res: Response) => {
    const blockerId = requireSessionUserId(req);
    res.json(await listBlockedUsers({ blockerId }));
};

export const handleReportUser = async (req: Request, res: Response) => {
    const reporterId = requireSessionUserId(req);
    const { reportedUserId, reason, details } = req.body;
    const saved = await report({ reporterId, reportedUserId, reason, details });
    res.json({ success: true, reportId: saved.id });
};
