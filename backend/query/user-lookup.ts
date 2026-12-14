// Only prisma logic should go here. No other business logic.

import { prisma } from "../auth.js";
import { getCreatedMeetings } from "./meeting-lookup.js";
import { isActiveBroadcastMeeting } from "../broadcast-to-user.js";

export const getUsersFromIds = async (userIds: string[]) => {
    const users = await prisma.user.findMany({
        where: {
            id: {
                in: userIds,
            },
        },
    });
    return users;
};

export const findUserByPhone = async (phoneNumber: string) => {
    const user = await prisma.user.findUnique({
        where: { phoneNumber },
        });
        if (user) {
            console.log('User found:', user);
            return user;
        } else {
            console.log('User not found.');
            return null;
        }
};

export const getUserPushToken = async ({ userId }: { userId: string }): Promise<string | null> => {
    const user = await prisma.user.findUnique({
        where: {
            id: userId
        },
        select: {
            pushToken: true
        }
    });

    return user?.pushToken ?? null;
};

export const getUserTimezone = async ({ userId }: { userId: string }): Promise<string | null> => {
    const user = await prisma.user.findUnique({
        where: {
            id: userId
        },
        select: {
            timezone: true
        }
    });

    return user?.timezone ?? null;
};

export const getIsBroadcasting = async ({ userId }: { userId: string }): Promise<boolean> => {
    const meetings = await getCreatedMeetings({ userFromId: userId });
    return meetings.some(isActiveBroadcastMeeting);
};

export const getUserPhoneNumber = async ({ userId }: { userId: string }): Promise<string | null> => {
    const user = await prisma.user.findUnique({
        where: {
            id: userId
        },
        select: {
            phoneNumber: true
        }
    });

    return user?.phoneNumber ?? null;
};

export const searchUsersByUsername = async ({
    query,
    requesterId,
    excludeIds = [],
}: {
    query: string;
    requesterId: string;
    /** Users to leave out of the results, e.g. anyone blocked in either direction. */
    excludeIds?: string[];
}) => {
    return prisma.user.findMany({
        where: {
            username: { startsWith: query, mode: 'insensitive' },
            id: { notIn: [requesterId, ...excludeIds] },
        },
        select: {
            id: true,
            name: true,
            username: true,
            displayUsername: true,
            avatarUrl: true,
            phoneNumber: true,
        },
        take: 20,
    });
};

export const getUserContextInfo = async ({ userId }: { userId: string }) => {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
            id: true,
            name: true,
            email: true,
            username: true,
            displayUsername: true,
            avatarUrl: true,
            timezone: true,
            isBroadcasting: true,
            createdAt: true
        }
    });

    return user;
};