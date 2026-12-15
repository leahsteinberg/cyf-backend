import {auth } from './backend/auth.js';
import express from 'express';
import { toNodeHandler } from "better-auth/node";
import { attachSession } from './middleware/attach-session.js';
import { errorHandler } from './middleware/error-handler.js';
import { validateBody } from './middleware/validate.js';
import * as s from './validation/schemas.js';
import cors from 'cors';
import { handleMe, handleSignIn, handleSignUpPhone, handleSignOut } from './endpoint-handlers/auth-handler.js';
import { handleCreateInvite, handleInviteSignUp, handleGetSentInvites, handleGetFriendInvites, handleAcceptInvite, handleRemoveInvite } from './endpoint-handlers/invite-handler.js';
import { handleGetUserByPhone, handleGetProfile, handleDeleteUser } from './endpoint-handlers/user-handler.js';
import { handleGetFriends, handleSearchUsers, handleSendFriendRequest } from './endpoint-handlers/friend-handler.js';
import { handleCreateMeeting, handleGetMeetings, handleCancelMeeting } from './endpoint-handlers/meeting-handler.js';
import { handleCreateSmartMeeting } from './endpoint-handlers/smart-meeting-handler.js';
import { handleGetOffers, handleAcceptOffer, handleRejectOffer } from './endpoint-handlers/offer-handler.js';
import { handleCronRound } from './endpoint-handlers/cron-handler.js';
import { requireCronSecret } from './middleware/require-cron-secret.js';
import { handlePush } from './endpoint-handlers/push-handler.js';
import { handleBroadcastNow, handleBroadcastEnd, handleIsUserBroadcasting } from './endpoint-handlers/broadcast-handler.js';
import { handleCallStart, handleCallEnd, handleCallError } from './endpoint-handlers/call-handler.js';
import { handleAcceptSuggestion, handleCreateSampleSuggestion, handleCreateSuggestion, handleDismissSuggestion } from './endpoint-handlers/suggestion-handler.js';
import { handleAddUserSignal, handleGetUserSignals, handleRemoveUserSignal } from './endpoint-handlers/user-signal-handler.js';
import { handleGenerateSuggestions } from './endpoint-handlers/ai-suggestion-handler.js';
import { handleSuggestNewTime } from './endpoint-handlers/suggest-new-time-handler.js';
import { handleUploadAvatar, handleGetAvatar } from './endpoint-handlers/avatar-handler.js';
import { handleUploadMeetingPhoto, handleDeleteMeetingPhoto, handleUpdateMeetingMeta } from './endpoint-handlers/meeting-content-handler.js';
import { handleBlockUser, handleUnblockUser, handleGetBlockedUsers, handleReportUser } from './endpoint-handlers/safety-handler.js';
import { handleGetAiConsent, handleSetAiConsent } from './endpoint-handlers/ai-consent-handler.js';
import { handleCreateGroup, handleGetGroups, handleAddGroupMember, handleRemoveGroupMember, handleDeleteGroup } from './endpoint-handlers/group-handler.js';

// Import event system to register handlers (side effect import)
import './backend/events/index.js';

const app = express();
const port = 3000;
const hostname = '192.168.0.30';
app.use(cors({
  origin: ['https://call-your-friends.expo.app', 'http://localhost:8081']
}));
app.all("/api/auth/*splat", toNodeHandler(auth));
app.use(express.json({ limit: '10mb' }));
app.use('/api', attachSession);

// Each POST route validates its body first (see middleware/validate.ts for report vs enforce mode).

// SAMPLE ENDPOINTS
app.post("/api/register-push", validateBody(s.registerPushBody), handlePush);

//cron.schedule('* * * * *', handleCronRound);

// AUTH ENDPOINTS
app.get("/api/me", handleMe);
app.post("/api/signup-phone", validateBody(s.signUpPhoneBody), handleSignUpPhone);
app.post("/api/signInEmail", validateBody(s.signInBody), handleSignIn);
// app.post("/api/signInPhone", handleSignInPhone);
app.post('/api/signout', handleSignOut)


// USER ENDPOINTS
app.post('/api/user-by-phone', validateBody(s.userByPhoneBody), handleGetUserByPhone);
app.post('/api/get-profile', validateBody(s.getProfileBody), handleGetProfile);
app.delete('/api/user', handleDeleteUser);


// INVITE ENDPOINTS
app.post('/api/create-invite', validateBody(s.createInviteBody), handleCreateInvite);
app.post('/api/sign-up-accept-invite', validateBody(s.signUpAcceptInviteBody), handleInviteSignUp);
app.post('/api/accept-invite', validateBody(s.acceptInviteBody), handleAcceptInvite);
app.post('/api/get-sent-invites', validateBody(s.getInvitesBody), handleGetSentInvites);
app.post('/api/get-friend-invites', validateBody(s.getInvitesBody), handleGetFriendInvites);
app.post('/api/remove-invite', validateBody(s.removeInviteBody), handleRemoveInvite);
// TODO *** app.post('/api/sign-in-accept-invite, ()=>{})


// FRIEND ENDPOINTS
app.post('/api/get-friends', validateBody(s.getFriendsBody), handleGetFriends);
app.post('/api/search-users', validateBody(s.searchUsersBody), handleSearchUsers);
app.post('/api/send-friend-request', validateBody(s.sendFriendRequestBody), handleSendFriendRequest);

// REPORT & BLOCK ENDPOINTS (acting user comes from the session)
app.post('/api/block-user', validateBody(s.blockUserBody), handleBlockUser);
app.post('/api/unblock-user', validateBody(s.blockUserBody), handleUnblockUser);
app.post('/api/get-blocked-users', handleGetBlockedUsers);
app.post('/api/report-user', validateBody(s.reportUserBody), handleReportUser);

// AI CONSENT ENDPOINTS (acting user comes from the session)
app.post('/api/get-ai-consent', handleGetAiConsent);
app.post('/api/set-ai-consent', validateBody(s.setAiConsentBody), handleSetAiConsent);

// GROUP ENDPOINTS
app.post('/api/create-group', validateBody(s.createGroupBody), handleCreateGroup);
app.post('/api/get-groups', validateBody(s.getGroupsBody), handleGetGroups);
app.post('/api/add-group-member', validateBody(s.groupMemberBody), handleAddGroupMember);
app.post('/api/remove-group-member', validateBody(s.groupMemberBody), handleRemoveGroupMember);
app.post('/api/delete-group', validateBody(s.deleteGroupBody), handleDeleteGroup);


//MEETING ENDPOINTS
app.post('/api/create-meeting', validateBody(s.createMeetingBody), handleCreateMeeting);
app.post('/api/create-smart-meeting', validateBody(s.createSmartMeetingBody), handleCreateSmartMeeting);
app.post('/api/get-meetings', validateBody(s.getMeetingsBody), handleGetMeetings);
app.post('/api/cancel-meeting', validateBody(s.cancelMeetingBody), handleCancelMeeting);

//OFFER ENDPOINTS
app.post('/api/get-offers', validateBody(s.getOffersBody), handleGetOffers);
app.post('/api/accept-offer', validateBody(s.offerActionBody), handleAcceptOffer);
app.post('/api/reject-offer', validateBody(s.offerActionBody), handleRejectOffer);

//BROADCAST ENDPOINTS
app.post('/api/broadcast-now', validateBody(s.broadcastNowBody), handleBroadcastNow);
app.post('/api/broadcast-end', validateBody(s.broadcastUserBody), handleBroadcastEnd);
app.post('/api/is-user-broadcasting', validateBody(s.broadcastUserBody), handleIsUserBroadcasting);

//CALL TRACKING ENDPOINTS
app.post('/api/calls/start', validateBody(s.callStartBody), handleCallStart);
app.post('/api/calls/end', validateBody(s.callEndBody), handleCallEnd);
app.post('/api/calls/error', validateBody(s.callErrorBody), handleCallError);

//USER SIGNAL ENDPOINTS
app.post('/api/get-user-signals', validateBody(s.getUserSignalsBody), handleGetUserSignals);
app.post('/api/add-user-signal', validateBody(s.addUserSignalBody), handleAddUserSignal);
app.post('/api/remove-user-signal', validateBody(s.removeUserSignalBody), handleRemoveUserSignal);

//SUGGESTION ENDPOINTS
app.post('/api/accept-suggestion', validateBody(s.acceptSuggestionBody), handleAcceptSuggestion);
app.post('/api/dismiss-suggestion', validateBody(s.dismissSuggestionBody), handleDismissSuggestion);
app.post('/api/create-suggestion', validateBody(s.createSuggestionBody), handleCreateSuggestion);
app.get('/api/create-sample-suggestion', handleCreateSampleSuggestion);
app.get('/api/generate-suggestions', handleGenerateSuggestions);
app.post('/api/suggest-new-time', validateBody(s.suggestNewTimeBody), handleSuggestNewTime);

// Internal: called by the scheduler, not the app.
app.post('/api/cron/process-meetings', requireCronSecret, handleCronRound);

//AVATAR ENDPOINTS
app.post('/api/upload-avatar', validateBody(s.uploadAvatarBody), handleUploadAvatar);
app.post('/api/get-avatar', validateBody(s.getAvatarBody), handleGetAvatar);

//MEETING CONTENT ENDPOINTS
app.post('/api/upload-meeting-photo', validateBody(s.uploadMeetingPhotoBody), handleUploadMeetingPhoto);
app.post('/api/delete-meeting-photo', validateBody(s.deleteMeetingPhotoBody), handleDeleteMeetingPhoto);
app.post('/api/update-meeting-meta', validateBody(s.updateMeetingMetaBody), handleUpdateMeetingMeta);

app.get('/', (req, res) => {
  console.log("client IP address", req.ip)
  res.send('{"message": "Hello World! from port 3000!"}');// TODO - switch to res.json()?
});

// Must come after every route: turns thrown errors into responses.
app.use(errorHandler);

app.listen(port, () => {
  console.log(`Express app listening at http://localhost:${port}`);
});

