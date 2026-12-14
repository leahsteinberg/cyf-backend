// Only prisma logic should go here. No other business logic.

import { prisma } from "../auth.js";

/**
 * Ids of every user on the other side of a block with `userId`, in either direction
 * (people they blocked and people who blocked them). Blocking hides both users from
 * each other, so most callers want this combined set.
 */
export const getBlockedIdsEitherWay = async ({ userId }: { userId: string }): Promise<Set<string>> => {
    const blocks = await prisma.block.findMany({
        where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
        select: { blockerId: true, blockedId: true },
    });
    return new Set(blocks.map(b => (b.blockerId === userId ? b.blockedId : b.blockerId)));
};

export const isBlockedEitherWay = async ({ userIdA, userIdB }: { userIdA: string; userIdB: string }): Promise<boolean> => {
    const block = await prisma.block.findFirst({
        where: {
            OR: [
                { blockerId: userIdA, blockedId: userIdB },
                { blockerId: userIdB, blockedId: userIdA },
            ],
        },
        select: { id: true },
    });
    return block !== null;
};

/** Users that `blockerId` has blocked (not those who blocked them), newest first. */
export const getUsersBlockedBy = async ({ blockerId }: { blockerId: string }) => {
    const blocks = await prisma.block.findMany({
        where: { blockerId },
        orderBy: { createdAt: 'desc' },
        select: {
            createdAt: true,
            blocked: {
                select: {
                    id: true,
                    name: true,
                    username: true,
                    displayUsername: true,
                    avatarUrl: true,
                },
            },
        },
    });
    return blocks.map(b => ({ ...b.blocked, blockedAt: b.createdAt }));
};
