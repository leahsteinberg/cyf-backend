import { prisma } from "../auth.js";

/**
 * Blocks `blockedId` for `blockerId` and tears down everything that connects them,
 * in one transaction:
 * - the friendship (offers only go to friends, so this stops new meetings and broadcasts)
 * - open offers between them, in both directions (expired, so they leave both inboxes)
 * - AI draft meetings either of them has that target the other (dismissed)
 * - membership in each other's groups
 * - pending friend requests between them, in both directions
 *
 * Idempotent: blocking someone already blocked just re-runs the cleanup.
 */
export const blockUser = async ({ blockerId, blockedId }: { blockerId: string; blockedId: string }) => {
    const [first, second] = blockerId < blockedId ? [blockerId, blockedId] : [blockedId, blockerId];

    await prisma.$transaction(async (tx) => {
        await tx.block.upsert({
            where: { blockerId_blockedId: { blockerId, blockedId } },
            create: { blockerId, blockedId },
            update: {},
        });

        await tx.friendship.deleteMany({ where: { userId1: first, userId2: second } });

        await tx.offer.updateMany({
            where: {
                offerState: 'OPEN',
                OR: [
                    { userOfferedId: blockedId, meeting: { userFromId: blockerId } },
                    { userOfferedId: blockerId, meeting: { userFromId: blockedId } },
                ],
            },
            data: { offerState: 'EXPIRED' },
        });

        await tx.meeting.updateMany({
            where: {
                meetingState: 'DRAFT',
                OR: [
                    { userFromId: blockerId, targetUserIds: { has: blockedId } },
                    { userFromId: blockedId, targetUserIds: { has: blockerId } },
                ],
            },
            data: { meetingState: 'DISMISSED_DRAFT' },
        });

        await tx.groupMember.deleteMany({
            where: {
                OR: [
                    { userId: blockedId, group: { ownerId: blockerId } },
                    { userId: blockerId, group: { ownerId: blockedId } },
                ],
            },
        });

        // Friend requests are stored by the recipient's phone number.
        const users = await tx.user.findMany({
            where: { id: { in: [blockerId, blockedId] } },
            select: { id: true, phoneNumber: true },
        });
        const phoneOf = (id: string) => users.find(u => u.id === id)?.phoneNumber ?? null;
        const blockerPhone = phoneOf(blockerId);
        const blockedPhone = phoneOf(blockedId);
        const inviteConditions = [
            ...(blockedPhone ? [{ userFromId: blockerId, userToPhoneNumber: blockedPhone }] : []),
            ...(blockerPhone ? [{ userFromId: blockedId, userToPhoneNumber: blockerPhone }] : []),
        ];
        if (inviteConditions.length > 0) {
            await tx.invitation.deleteMany({ where: { OR: inviteConditions } });
        }
    });
};

/** Removes the block. Does not restore the friendship; they'd need to re-add each other. */
export const unblockUser = async ({ blockerId, blockedId }: { blockerId: string; blockedId: string }) => {
    await prisma.block.deleteMany({ where: { blockerId, blockedId } });
};
