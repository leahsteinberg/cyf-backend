import { prisma } from "./auth.js";
import { BadRequestError, NotFoundError } from "./errors.js";
import { blockUser, unblockUser } from "./update/block-update.js";
import { createReport } from "./update/report-update.js";
import { getUsersBlockedBy } from "./query/block-lookup.js";
import { sendReportEmail } from "./email/send-report-email.js";

export const REPORT_REASONS = ['SPAM', 'HARASSMENT', 'INAPPROPRIATE', 'IMPERSONATION', 'OTHER'] as const;
export type ReportReason = typeof REPORT_REASONS[number];

const MAX_DETAILS_LENGTH = 2000;

const findUserSummary = (userId: string) =>
    prisma.user.findUnique({ where: { id: userId }, select: { id: true, username: true } });

// validateBody only logs in report mode, so these functions check their own inputs.
const assertUserId = (value: unknown): string => {
    if (typeof value !== 'string' || value.length === 0) throw new BadRequestError('A user id is required');
    return value;
};

export const block = async ({ blockerId, blockedId }: { blockerId: string; blockedId: string }) => {
    assertUserId(blockedId);
    if (blockerId === blockedId) throw new BadRequestError("You can't block yourself");
    const target = await findUserSummary(blockedId);
    if (!target) throw new NotFoundError('User not found');
    await blockUser({ blockerId, blockedId });
};

export const unblock = async ({ blockerId, blockedId }: { blockerId: string; blockedId: string }) => {
    assertUserId(blockedId);
    await unblockUser({ blockerId, blockedId });
};

export const listBlockedUsers = async ({ blockerId }: { blockerId: string }) => {
    return getUsersBlockedBy({ blockerId });
};

export const report = async ({
    reporterId,
    reportedUserId,
    reason,
    details,
}: {
    reporterId: string;
    reportedUserId: string;
    reason: ReportReason;
    details?: string | null;
}) => {
    assertUserId(reportedUserId);
    if (reporterId === reportedUserId) throw new BadRequestError("You can't report yourself");
    if (!REPORT_REASONS.includes(reason)) throw new BadRequestError('Pick a reason for the report');
    if (details != null && (typeof details !== 'string' || details.length > MAX_DETAILS_LENGTH)) {
        throw new BadRequestError(`Details must be under ${MAX_DETAILS_LENGTH} characters`);
    }

    const [reporter, reported] = await Promise.all([
        findUserSummary(reporterId),
        findUserSummary(reportedUserId),
    ]);
    if (!reported) throw new NotFoundError('User not found');

    const trimmedDetails = details?.trim() || null;
    const saved = await createReport({
        reporterId,
        reportedUserId,
        reportedUsernameAtTime: reported.username,
        reason,
        details: trimmedDetails,
    });

    await sendReportEmail({
        reportId: saved.id,
        reason,
        details: trimmedDetails,
        reporter: { id: reporterId, username: reporter?.username ?? null },
        reported: { id: reported.id, username: reported.username },
    });

    return saved;
};
