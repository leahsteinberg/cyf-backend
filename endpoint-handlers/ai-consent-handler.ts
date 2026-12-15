import type { Request, Response } from 'express';
import { getAiConsent, setAiConsent } from '../backend/ai/ai-consent.js';
import { BadRequestError } from '../backend/errors.js';
import { requireSessionUserId } from './session.js';

/** POST /api/get-ai-consent → { aiConsent: boolean | null } (null = not asked yet) */
export const handleGetAiConsent = async (req: Request, res: Response) => {
    const userId = requireSessionUserId(req);
    res.json({ aiConsent: await getAiConsent(userId) });
};

/** POST /api/set-ai-consent { consent: boolean } → { aiConsent } */
export const handleSetAiConsent = async (req: Request, res: Response) => {
    const userId = requireSessionUserId(req);
    const consent: unknown = req.body?.consent;
    // Body validation runs in report mode, so check here: a missing value must not be saved as "no".
    if (typeof consent !== 'boolean') throw new BadRequestError('consent must be true or false');
    await setAiConsent(userId, consent);
    res.json({ aiConsent: consent });
};
