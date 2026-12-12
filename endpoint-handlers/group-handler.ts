import type { Request, Response } from 'express';
import {
    createFriendGroup,
    getMyGroups,
    addMemberToGroup,
    removeMemberFromGroup,
    deleteFriendGroup,
} from '../backend/group.js';

// No try/catch: backend/group.ts throws typed errors (NotFound, Forbidden, BadRequest,
// Conflict) that the error middleware turns into the right status and message.
// Anything unexpected becomes a generic 500.

export const handleCreateGroup = async (req: Request, res: Response) => {
    const { userId, name, memberIds = [] } = req.body;

    if (!userId || !name) {
        return res.status(400).json({ error: "userId and name are required" });
    }

    const group = await createFriendGroup({ name, ownerId: userId, memberIds });
    res.json(group);
};

export const handleGetGroups = async (req: Request, res: Response) => {
    const { userId } = req.body;

    if (!userId) {
        return res.status(400).json({ error: "userId is required" });
    }

    const groups = await getMyGroups({ userId });
    res.json(groups);
};

export const handleAddGroupMember = async (req: Request, res: Response) => {
    const { requesterId, groupId, userId } = req.body;

    if (!requesterId || !groupId || !userId) {
        return res.status(400).json({ error: "requesterId, groupId, and userId are required" });
    }

    await addMemberToGroup({ groupId, userId, requesterId });
    res.json({ success: true });
};

export const handleRemoveGroupMember = async (req: Request, res: Response) => {
    const { requesterId, groupId, userId } = req.body;

    if (!requesterId || !groupId || !userId) {
        return res.status(400).json({ error: "requesterId, groupId, and userId are required" });
    }

    await removeMemberFromGroup({ groupId, userId, requesterId });
    res.json({ success: true });
};

export const handleDeleteGroup = async (req: Request, res: Response) => {
    const { requesterId, groupId } = req.body;

    if (!requesterId || !groupId) {
        return res.status(400).json({ error: "requesterId and groupId are required" });
    }

    await deleteFriendGroup({ groupId, requesterId });
    res.json({ success: true });
};
