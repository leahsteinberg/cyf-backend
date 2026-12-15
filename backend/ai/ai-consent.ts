import { prisma } from '../auth.js';
import { ForbiddenError } from '../errors.js';

/**
 * Whether a user has allowed their data to be sent to OpenAI for suggestions
 * (App Store Guideline 5.1.2(i): explicit permission before sharing personal
 * data with a third-party AI).
 *
 * null means they haven't been asked yet. The app asks once, and they can change
 * it in Settings. Every AI feature calls requireAiConsent() before calling OpenAI.
 */
export async function getAiConsent(userId: string): Promise<boolean | null> {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { aiConsent: true },
    });
    return user?.aiConsent ?? null;
}

export async function setAiConsent(userId: string, consent: boolean): Promise<void> {
    await prisma.user.update({
        where: { id: userId },
        data: { aiConsent: consent, aiConsentAt: new Date() },
    });
}

export const AI_CONSENT_REQUIRED = 'AI_CONSENT_REQUIRED';

/** Throws a 403 (code AI_CONSENT_REQUIRED) unless the user has said yes. */
export async function requireAiConsent(userId: string): Promise<void> {
    if ((await getAiConsent(userId)) !== true) {
        throw new ForbiddenError(
            'Turn on AI suggestions in Settings, or pick a time yourself.',
            AI_CONSENT_REQUIRED,
        );
    }
}
