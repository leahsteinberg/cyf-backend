import { prisma } from "../auth.js";
import { BadRequestError, ForbiddenError } from "../errors.js";
import { isBlockedEitherWay } from "../query/block-lookup.js";

/**
 * Creates the friendship between two users, or returns it if it already exists.
 *
 * The pair is stored in canonical order (smaller id first), so (A, B) and (B, A) are the
 * same row and the @@unique([userId1, userId2]) constraint rules out duplicates.
 * Callers can pass the ids in either order.
 */
export const createFriendship = async ({userId1, userId2}: {userId1: string, userId2:string}) => {
    if (userId1 === userId2) {
        throw new BadRequestError("A user cannot be friends with themselves");
    }
    if (await isBlockedEitherWay({ userIdA: userId1, userIdB: userId2 })) {
        throw new ForbiddenError("These users can't be friends", 'BLOCKED');
    }
    const [first, second] = userId1 < userId2 ? [userId1, userId2] : [userId2, userId1];

    return prisma.friendship.upsert({
        where: { userId1_userId2: { userId1: first, userId2: second } },
        create: { userId1: first, userId2: second },
        update: {},
    });
};
