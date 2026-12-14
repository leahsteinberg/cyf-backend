import { getAllSearchingMeetings } from "../backend/query/meeting-lookup.js";
import { processOffersForMeeting } from "../backend/process-meeting.js";
import type { Request, Response } from 'express';

/**
 * POST /api/cron/process-meetings (requires CRON_SECRET, see requireCronSecret)
 *
 * Cleanup job, safe to run as often as you like: moves SEARCHING meetings whose time
 * has passed to PAST and expires their offers, and settles meetings whose offers were
 * all accepted/rejected. Reads and accepts already check expiry themselves, so the app
 * stays correct even if this job is late; it just keeps stored state tidy.
 */
export const handleCronRound = async (_req: Request, res: Response) => {
    const startedAt = Date.now();
    const openMeetings = await getAllSearchingMeetings();

    let failed = 0;
    for (const meeting of openMeetings) {
        try {
            await processOffersForMeeting(meeting);
        } catch (error) {
            // One bad meeting shouldn't stop the rest of the round.
            failed++;
            console.error(`[cron] failed to process meeting ${meeting.id}:`, error);
        }
    }

    const summary = { processed: openMeetings.length - failed, failed, ms: Date.now() - startedAt };
    console.log('[cron] process-meetings round', summary);
    res.json(summary);

    // TODO: Add cleanup logic for old DISMISSED meetings
    // - Keep DISMISSED meetings for 30 days for analytics
    // - After 30 days, delete them to avoid DB bloat
};
