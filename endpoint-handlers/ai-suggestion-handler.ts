import type { Request, Response } from 'express';
import { generateSuggestions, createMeetingFromSuggestion } from '../backend/ai/suggestion-service.js';
import { AI_CONFIG } from '../backend/config/ai-config.js';
import { getAiConsent } from '../backend/ai/ai-consent.js';

export const handleGenerateSuggestions = async (req: Request, res: Response) => {
  const { userId } = req.body;

  if (!userId) {
    return res.status(400).json({ error: 'userId is required' });
  }

  // if (!AI_CONFIG.enabled) {
  //   return res.json({ suggestions: [], message: 'AI suggestions disabled----' });
  // }

  try {
    // Background suggestions: if they haven't allowed AI, there's simply nothing to suggest.
    if ((await getAiConsent(userId)) !== true) {
      return res.json({ suggestions: [], message: 'AI suggestions are off' });
    }

    // Generate suggestions from AI
    const suggestions = await generateSuggestions(userId);

    if (suggestions.length === 0) {
      return res.json({
        suggestions: [],
        message: 'No suggestions available right now'
      });
    }

    // Create DRAFT meetings for each suggestion
    const meetings = await Promise.all(
      suggestions.map(s => createMeetingFromSuggestion(userId, s))
    );

    res.json({
      suggestions: meetings,
      count: meetings.length,
    });

  } catch (error) {
    console.error('Error generating suggestions:', error);
    return res.status(500).json({ error: 'Failed to generate suggestions' });
  }
};
