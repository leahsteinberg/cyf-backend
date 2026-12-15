import { z } from 'zod';

/**
 * Request-body schemas, one per endpoint. They describe what each handler reads from
 * req.body, so a bad request fails at the edge with a clear 400 instead of deep in the
 * code with a confusing 500.
 *
 * Conventions:
 * - z.looseObject: unknown extra fields are allowed (the app may send fields a handler
 *   ignores). Tighten later if useful.
 * - Optional fields are .nullish(): the app sometimes sends null for "not set".
 * - Identity fields (userId, userFromId, requesterId, id) are here for now. Once auth
 *   is enforced (phase 3), handlers read req.userId and these fields can be dropped.
 */

// ---------- Building blocks ----------

const id = z.string().min(1);
const idList = z.array(id);
const nonEmptyString = z.string().trim().min(1);

/** An ISO date string, epoch millis, or Date: anything `new Date(x)` parses. */
const dateInput = z
    .union([z.string(), z.number(), z.date()])
    .refine((v) => !Number.isNaN(new Date(v).getTime()), 'must be a valid date');

const timeType = z.enum(['IMMEDIATE', 'FUTURE', 'UNKNOWN']);
const targetType = z.enum(['OPEN', 'FRIEND_SPECIFIC', 'GROUP']);
const sourceType = z.enum(['USER_INTENT', 'SYSTEM_PATTERN', 'SYSTEM_REAL_TIME']);
const meetingType = z.enum(['ADVANCE', 'BROADCAST']);
const signalType = z.enum(['WALK_PATTERN', 'CALL_INTENT', 'TIME_OF_DAY_PREFERENCE', 'WORK_HOURS', 'SOCIAL_BATTERY']);

const imageUpload = {
    imageBase64: nonEmptyString,
    mimeType: z.string().regex(/^image\//, 'must be an image MIME type'),
};

const withUserId = z.looseObject({ userId: id });

// ---------- Auth ----------

export const signInBody = z.looseObject({
    email: z.string().email(),
    password: z.string().min(1),
});

const signUpFields = {
    email: z.string().email(),
    phoneNumber: nonEmptyString,
    name: nonEmptyString,
    password: z.string().min(1),
    username: nonEmptyString, // format rules live in validateUsername()
};

export const signUpPhoneBody = z.looseObject(signUpFields);

// ---------- Users & push ----------

export const registerPushBody = z.looseObject({
    userId: id,
    pushToken: nonEmptyString,
    timezone: z.string().nullish(),
});

export const userByPhoneBody = z.looseObject({ userPhoneNumber: nonEmptyString });
export const getProfileBody = withUserId;

// ---------- Invites ----------

export const createInviteBody = z.looseObject({
    userFromId: id,
    userToPhoneNumber: nonEmptyString,
});

export const signUpAcceptInviteBody = z.looseObject({
    ...signUpFields,
    token: nonEmptyString,
});

export const acceptInviteBody = z.looseObject({ userId: id, token: nonEmptyString });
export const getInvitesBody = z.looseObject({ id });
export const removeInviteBody = z.looseObject({ inviteId: id });

// ---------- Friends ----------

export const getFriendsBody = z.looseObject({ id });

export const searchUsersBody = z.looseObject({
    requesterId: id,
    query: z.string().trim().min(2),
});

export const sendFriendRequestBody = z.looseObject({ userFromId: id, userToId: id });

// ---------- Report & block ----------
// The acting user comes from the session (req.userId), not the body.

export const blockUserBody = z.looseObject({ blockedUserId: id });

export const reportUserBody = z.looseObject({
    reportedUserId: id,
    reason: z.enum(['SPAM', 'HARASSMENT', 'INAPPROPRIATE', 'IMPERSONATION', 'OTHER']),
    details: z.string().max(2000).nullish(),
});

// ---------- AI consent ----------
// The acting user comes from the session (req.userId), not the body.

export const setAiConsentBody = z.looseObject({ consent: z.boolean() });

// ---------- Groups ----------

export const createGroupBody = z.looseObject({
    userId: id,
    name: nonEmptyString,
    memberIds: idList.nullish(),
});

export const getGroupsBody = withUserId;

export const groupMemberBody = z.looseObject({ requesterId: id, groupId: id, userId: id });
export const deleteGroupBody = z.looseObject({ requesterId: id, groupId: id });

// ---------- Meetings ----------

/** Fields shared by create-meeting, create-smart-meeting and create-suggestion. */
const meetingFields = {
    userFromId: id,
    title: z.string().nullish(),
    intentLabel: z.string().nullish(),
    scheduledFor: dateInput.nullish(),
    scheduledEnd: dateInput.nullish(),
    timeType: timeType.nullish(),
    targetType: targetType.nullish(),
    sourceType: sourceType.nullish(),
    targetUserIds: idList.nullish(),
    targetUserId: id.nullish(), // deprecated single-target form
    groupId: id.nullish(),
    meetingType: meetingType.nullish(), // deprecated
};

export const createMeetingBody = z.looseObject(meetingFields);
export const createSmartMeetingBody = z.looseObject(meetingFields);

export const getMeetingsBody = z.looseObject({ userFromId: id });
export const cancelMeetingBody = z.looseObject({ meetingId: id, userId: id });

// ---------- Offers ----------

export const getOffersBody = withUserId;
export const offerActionBody = z.looseObject({ userId: id, offerId: id });

// ---------- Broadcast ----------

export const broadcastNowBody = z.looseObject({
    userId: id,
    targetUserIds: idList.nullish(),
    intentLabel: z.string().nullish(),
    groupId: id.nullish(),
});

export const broadcastUserBody = withUserId;

// ---------- Call tracking ----------

const callBase = {
    userId: id,
    meetingId: id,
    participantId: id.nullish(),
};

export const callStartBody = z.looseObject({
    ...callBase,
    callType: z.enum(['video', 'audio']).nullish(),
});

export const callEndBody = z.looseObject({
    ...callBase,
    duration: z.number().nonnegative().nullish(),
    endReason: z.enum(['completed', 'error', 'user_hangup', 'timeout']).nullish(),
});

export const callErrorBody = z.looseObject({
    ...callBase,
    errorType: nonEmptyString,
    errorMessage: z.string().nullish(),
});

// ---------- User signals ----------

export const getUserSignalsBody = withUserId;

export const addUserSignalBody = z
    .looseObject({
        userId: id,
        type: signalType,
        payload: z.record(z.string(), z.unknown()).nullish(),
        startsAt: dateInput.nullish(),
        endsAt: dateInput.nullish(),
    })
    .superRefine((body, ctx) => {
        if (body.type === 'SOCIAL_BATTERY') {
            const level = body.payload?.level;
            if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > 5) {
                ctx.addIssue({ code: 'custom', path: ['payload', 'level'], message: 'must be an integer from 1 to 5' });
            }
        }
    });

export const removeUserSignalBody = z.looseObject({ userId: id, signalId: id });

// ---------- Suggestions ----------

export const acceptSuggestionBody = z.looseObject({
    meetingId: id,
    userId: id,
    scheduledFor: dateInput.nullish(),
    scheduledEnd: dateInput.nullish(),
});

export const dismissSuggestionBody = z.looseObject({ meetingId: id, userId: id });

export const createSuggestionBody = z.looseObject(meetingFields);

export const suggestNewTimeBody = z.looseObject({
    meetingId: id,
    userId: id,
    modifier: nonEmptyString,
});

// ---------- Avatars & meeting content ----------

export const uploadAvatarBody = z.looseObject({ userId: id, ...imageUpload });
export const getAvatarBody = withUserId;

export const uploadMeetingPhotoBody = z.looseObject({ meetingId: id, ...imageUpload });
export const deleteMeetingPhotoBody = z.looseObject({ meetingId: id });

export const updateMeetingMetaBody = z.looseObject({
    meetingId: id,
    title: z.string().nullish(),
    textContent: z.string().nullish(),
    intentLabel: z.string().nullish(),
});
