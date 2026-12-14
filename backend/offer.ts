import { pickFriendIdToOffer } from './friendship.js';
import { isTimePast } from './utils.js';
import { OPEN_OFFER_STATE, ACCEPTED_OFFER_STATE, EXPIRED_OFFER_STATE, ACCEPTED_MEETING_STATE, SEARCHING_MEETING_STATE, type Meeting, type Offer } from '../types.js';
import { prisma } from './auth.js';
import { ConflictError } from './errors.js';
import { getOfferById, getMeetingOffers } from './query/offer-lookup.js';
import { setOfferExpired, setOfferRejected } from './update/offer-update.js';
import { getUserFromMeetingId } from './query/meeting-lookup.js';
import { eventBus, EVENT_TYPES } from './events/index.js';
import { getUserContextInfo } from './query/user-lookup.js';

// Re-export pure Prisma functions for backward compatibility
export { createOffer, setOfferExpired } from './update/offer-update.js';
export { getOffersForUser, getOfferById, getMeetingOffers } from './query/offer-lookup.js';

export type AcceptOfferErrorCode = 'OFFER_NOT_AVAILABLE' | 'MEETING_NOT_AVAILABLE';

// A 409: an expected outcome (e.g. someone else claimed the broadcast first), not a bug.
export class AcceptOfferError extends ConflictError {
    constructor(code: AcceptOfferErrorCode, message: string) {
        super(message, code);
    }
}

/**
 * Accepts an offer. Safe against concurrent accepts (e.g. two friends claiming the
 * same broadcast at once): every write is conditional and they all run in one
 * transaction, so a request that loses the race fails cleanly and changes nothing.
 */
export const acceptOffer = async ({ userId, offerId }
    : { userId: string, offerId: string }): Promise<Offer> => {

    const { acceptedOffer, meeting } = await prisma.$transaction(async (tx) => {
        // 1. Claim the offer. Only succeeds if it is still OPEN, unexpired, and was offered
        //    to this user. (Expiry is checked here, not left to the cleanup job.)
        const claimed = await tx.offer.updateMany({
            where: { id: offerId, userOfferedId: userId, offerState: OPEN_OFFER_STATE, expiresAt: { gt: new Date() } },
            data: { offerState: ACCEPTED_OFFER_STATE },
        });
        if (claimed.count === 0) {
            throw new AcceptOfferError('OFFER_NOT_AVAILABLE', 'This offer is no longer available.');
        }
        const acceptedOffer = await tx.offer.findUniqueOrThrow({ where: { id: offerId } });

        // 2. Join the meeting in a single atomic statement. The WHERE clause re-checks,
        //    at write time, that the meeting is still joinable, has room, and that this
        //    user hasn't already joined. Concurrent requests can't both pass it for the
        //    last slot, because Postgres serializes updates to the same row.
        const joined = await tx.$queryRaw<Meeting[]>`
            UPDATE "meeting"
            SET "acceptedUserIds" = array_append("acceptedUserIds", ${userId}),
                "acceptedUserId" = ${userId}
            WHERE "id" = ${acceptedOffer.meetingId}
              AND "meetingState" IN ('SEARCHING', 'ACCEPTED')
              AND cardinality("acceptedUserIds") < "maxParticipants"
              AND NOT (${userId} = ANY("acceptedUserIds"))
            RETURNING *`;
        const meeting = joined[0];
        if (!meeting) {
            // Throwing rolls back step 1, so the offer stays OPEN.
            throw new AcceptOfferError('MEETING_NOT_AVAILABLE', 'This meeting is no longer available.');
        }

        // 3. SEARCHING -> ACCEPTED once enough people have joined.
        if (meeting.meetingState === SEARCHING_MEETING_STATE
            && meeting.acceptedUserIds.length >= meeting.minParticipants) {
            await tx.meeting.update({
                where: { id: meeting.id },
                data: { meetingState: ACCEPTED_MEETING_STATE },
            });
        }

        // 4. If the meeting is now full, nobody else can accept: expire the remaining offers.
        if (meeting.acceptedUserIds.length >= meeting.maxParticipants) {
            await tx.offer.updateMany({
                where: { meetingId: meeting.id, offerState: OPEN_OFFER_STATE },
                data: { offerState: EXPIRED_OFFER_STATE },
            });
        }

        return { acceptedOffer: acceptedOffer as Offer, meeting };
    });

    const meetingId = meeting.id;

    // Side effects run only after the transaction commits.
    // Emit event to notify meeting creator
    const acceptingUser = await getUserContextInfo({ userId });
    eventBus.emitEvent({
        type: EVENT_TYPES.OFFER_ACCEPTED,
        offerId,
        meetingId,
        acceptedByUserId: userId,
        meetingCreatorId: meeting.userFromId,
        acceptedByDisplayName: acceptingUser?.displayUsername
            || acceptingUser?.username
            || acceptingUser?.name
            || 'A friend',
        meetingTitle: meeting.title,
        scheduledFor: meeting.scheduledFor,
        intentLabel: meeting.intentLabel || null,
    });

    return acceptedOffer;
};

export const rejectOffer = async ({ offerId }
    : { offerId: string }): Promise<Offer> => {
    const offer = await getOfferById({offerId});
    if (!offer) {
        throw new Error('Offer not found');
    }

    const rejectedOffer = await setOfferRejected({ offerId });
    console.log("rejected offer --- ", rejectedOffer)
    return rejectedOffer;
};


export const findFriendIdToOffer = async ({offers, meetingId, allFriendIds}:
    {offers: Offer[], meetingId: string, allFriendIds: string[]}): Promise<{friendToOfferId: string | undefined, unOfferedCount: number}> => {
    // TODO - in the future, do this in a more systematic, yet randomized way.
    const userFrom = await getUserFromMeetingId(meetingId);
    if (!userFrom) {
        throw new Error('User not found for meeting');
    }

    const offeredFriendsIds = offers.map((offer) => offer.userOfferedId);

    const friendToOfferId = pickFriendIdToOffer(offeredFriendsIds, allFriendIds);
    const unOfferedCount = allFriendIds.length - offeredFriendsIds.length; 
    return {friendToOfferId, unOfferedCount};

}

export const findRecentOffer = (offers: Offer[]):
{recentOffer: Offer | undefined, olderOffers: Offer[]} => {
    if (offers.length > 0) {
        const recentOffer = offers.reduce((recent, curr) => {
            if (recent)  return recent.createdAt.getTime() > curr.createdAt.getTime() ? recent : curr;
            return curr;
        }, offers[0])
        const olderOffers = recentOffer ? offers.filter(offer => offer.id !== recentOffer.id) : [];
        return {recentOffer, olderOffers};

    }
    return {recentOffer: undefined, olderOffers: []}
}


export const getIsOfferExpired = async({offer}: {offer: Offer}): Promise<Boolean> => {
    return isTimePast({eventTime: offer.expiresAt});
}


export const setOffersExpired = async (offers: Offer[]): Promise<Offer[]> => {
    let expiredOffers: Offer[] = [];
    for (let offer of offers) {
        const expiredOffer = await setOfferExpired({offerId: offer.id})
    }
    return expiredOffers
}

