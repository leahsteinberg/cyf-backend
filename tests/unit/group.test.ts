/**
 * Friend-group rules (backend/group.ts). Each rule maps to a typed error, which the
 * error middleware turns into the right status code for the app.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const mockGetFriendIds = jest.fn<(userId: string) => Promise<string[]>>();
const mockGetGroupById = jest.fn<(args: any) => Promise<any>>();
const mockGetGroupsByOwner = jest.fn<(args: any) => Promise<any[]>>();
const mockCreateGroup = jest.fn<(args: any) => Promise<any>>();
const mockAddGroupMember = jest.fn<(args: any) => Promise<any>>();
const mockRemoveGroupMember = jest.fn<(args: any) => Promise<any>>();
const mockDeleteGroup = jest.fn<(args: any) => Promise<any>>();

jest.unstable_mockModule('../../backend/friendship.js', () => ({ getFriendIds: mockGetFriendIds }));
jest.unstable_mockModule('../../backend/query/group-lookup.js', () => ({
  getGroupById: mockGetGroupById,
  getGroupsByOwner: mockGetGroupsByOwner,
}));
jest.unstable_mockModule('../../backend/update/group-update.js', () => ({
  createGroup: mockCreateGroup,
  addGroupMember: mockAddGroupMember,
  removeGroupMember: mockRemoveGroupMember,
  deleteGroup: mockDeleteGroup,
}));

const {
  createFriendGroup,
  getMyGroups,
  addMemberToGroup,
  removeMemberFromGroup,
  deleteFriendGroup,
  resolveGroupForMeeting,
} = await import('../../backend/group.js');
const { BadRequestError, ConflictError, ForbiddenError, NotFoundError } = await import('../../backend/errors.js');

const OWNER = 'owner-1';
const group = (overrides: Record<string, unknown> = {}) => ({
  id: 'group-1',
  name: 'Climbing crew',
  ownerId: OWNER,
  members: [{ userId: 'friend-a' }, { userId: 'friend-b' }],
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockGetFriendIds.mockResolvedValue(['friend-a', 'friend-b', 'friend-c']);
  mockGetGroupById.mockResolvedValue(group());
  mockCreateGroup.mockImplementation(async (args) => ({ id: 'new-group', ...args }));
});

describe('createFriendGroup', () => {
  it('creates a group with trimmed name and the given friends', async () => {
    await createFriendGroup({ name: '  Climbing crew  ', ownerId: OWNER, memberIds: ['friend-a'] });
    expect(mockCreateGroup).toHaveBeenCalledWith({ name: 'Climbing crew', ownerId: OWNER, memberIds: ['friend-a'] });
  });

  it('allows an empty group', async () => {
    await createFriendGroup({ name: 'Later', ownerId: OWNER });
    expect(mockCreateGroup).toHaveBeenCalledWith({ name: 'Later', ownerId: OWNER, memberIds: [] });
  });

  it('skips the friends lookup for an empty group', async () => {
    await createFriendGroup({ name: 'Later', ownerId: OWNER, memberIds: [] });
    expect(mockGetFriendIds).not.toHaveBeenCalled();
  });

  it.each(['', '   ', '\n\t'])('rejects a blank name (%j) with 400', async (name) => {
    await expect(createFriendGroup({ name, ownerId: OWNER })).rejects.toBeInstanceOf(BadRequestError);
    expect(mockCreateGroup).not.toHaveBeenCalled();
  });

  it('rejects members who are not friends with 400', async () => {
    const promise = createFriendGroup({ name: 'G', ownerId: OWNER, memberIds: ['friend-a', 'stranger'] });
    await expect(promise).rejects.toBeInstanceOf(BadRequestError);
    await expect(promise).rejects.toThrow('You can only add friends to a group');
    expect(mockCreateGroup).not.toHaveBeenCalled();
  });

  it('checks friendship against the owner', async () => {
    await createFriendGroup({ name: 'G', ownerId: OWNER, memberIds: ['friend-a'] });
    expect(mockGetFriendIds).toHaveBeenCalledWith(OWNER);
  });
});

describe('getMyGroups', () => {
  it('returns the groups the user owns', async () => {
    mockGetGroupsByOwner.mockResolvedValue([group()]);
    const result = await getMyGroups({ userId: OWNER });
    expect(mockGetGroupsByOwner).toHaveBeenCalledWith({ ownerId: OWNER });
    expect(result).toHaveLength(1);
  });
});

describe('addMemberToGroup', () => {
  it('adds a friend who is not yet a member', async () => {
    await addMemberToGroup({ groupId: 'group-1', userId: 'friend-c', requesterId: OWNER });
    expect(mockAddGroupMember).toHaveBeenCalledWith({ groupId: 'group-1', userId: 'friend-c' });
  });

  it('404s when the group does not exist', async () => {
    mockGetGroupById.mockResolvedValue(null);
    await expect(addMemberToGroup({ groupId: 'nope', userId: 'friend-c', requesterId: OWNER }))
      .rejects.toBeInstanceOf(NotFoundError);
  });

  it('403s when the requester does not own the group', async () => {
    await expect(addMemberToGroup({ groupId: 'group-1', userId: 'friend-c', requesterId: 'friend-a' }))
      .rejects.toBeInstanceOf(ForbiddenError);
    expect(mockAddGroupMember).not.toHaveBeenCalled();
  });

  it('400s when the new member is not the owner\'s friend', async () => {
    await expect(addMemberToGroup({ groupId: 'group-1', userId: 'stranger', requesterId: OWNER }))
      .rejects.toBeInstanceOf(BadRequestError);
  });

  it('409s when the user is already a member', async () => {
    await expect(addMemberToGroup({ groupId: 'group-1', userId: 'friend-a', requesterId: OWNER }))
      .rejects.toBeInstanceOf(ConflictError);
    expect(mockAddGroupMember).not.toHaveBeenCalled();
  });

  it('checks ownership before revealing anything about friendships', async () => {
    await addMemberToGroup({ groupId: 'group-1', userId: 'friend-c', requesterId: 'intruder' }).catch(() => {});
    expect(mockGetFriendIds).not.toHaveBeenCalled();
  });
});

describe('removeMemberFromGroup', () => {
  it('removes the member', async () => {
    await removeMemberFromGroup({ groupId: 'group-1', userId: 'friend-a', requesterId: OWNER });
    expect(mockRemoveGroupMember).toHaveBeenCalledWith({ groupId: 'group-1', userId: 'friend-a' });
  });

  it('404s when the group does not exist', async () => {
    mockGetGroupById.mockResolvedValue(null);
    await expect(removeMemberFromGroup({ groupId: 'x', userId: 'friend-a', requesterId: OWNER }))
      .rejects.toBeInstanceOf(NotFoundError);
  });

  it('403s for anyone but the owner, including members', async () => {
    await expect(removeMemberFromGroup({ groupId: 'group-1', userId: 'friend-b', requesterId: 'friend-a' }))
      .rejects.toBeInstanceOf(ForbiddenError);
    expect(mockRemoveGroupMember).not.toHaveBeenCalled();
  });
});

describe('deleteFriendGroup', () => {
  it('deletes the group for its owner', async () => {
    await deleteFriendGroup({ groupId: 'group-1', requesterId: OWNER });
    expect(mockDeleteGroup).toHaveBeenCalledWith({ groupId: 'group-1' });
  });

  it('404s when the group does not exist', async () => {
    mockGetGroupById.mockResolvedValue(null);
    await expect(deleteFriendGroup({ groupId: 'x', requesterId: OWNER })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('403s for anyone but the owner', async () => {
    await expect(deleteFriendGroup({ groupId: 'group-1', requesterId: 'friend-a' }))
      .rejects.toBeInstanceOf(ForbiddenError);
    expect(mockDeleteGroup).not.toHaveBeenCalled();
  });
});

describe('resolveGroupForMeeting', () => {
  it('returns member ids and the group name', async () => {
    const result = await resolveGroupForMeeting({ groupId: 'group-1', requesterId: OWNER });
    expect(result).toEqual({ memberIds: ['friend-a', 'friend-b'], groupName: 'Climbing crew' });
  });

  it('404s when the group does not exist', async () => {
    mockGetGroupById.mockResolvedValue(null);
    await expect(resolveGroupForMeeting({ groupId: 'x', requesterId: OWNER })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('403s when scheduling for someone else\'s group', async () => {
    await expect(resolveGroupForMeeting({ groupId: 'group-1', requesterId: 'friend-a' }))
      .rejects.toBeInstanceOf(ForbiddenError);
  });

  it('400s for an empty group', async () => {
    mockGetGroupById.mockResolvedValue(group({ members: [] }));
    await expect(resolveGroupForMeeting({ groupId: 'group-1', requesterId: OWNER }))
      .rejects.toBeInstanceOf(BadRequestError);
  });
});
