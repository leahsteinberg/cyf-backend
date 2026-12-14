import { prisma } from "../auth.js";

export const createReport = async ({
    reporterId,
    reportedUserId,
    reportedUsernameAtTime,
    reason,
    details,
}: {
    reporterId: string;
    reportedUserId: string;
    reportedUsernameAtTime: string | null;
    reason: string;
    details: string | null;
}) => {
    return prisma.report.create({
        data: { reporterId, reportedUserId, reportedUsernameAtTime, reason, details },
    });
};
