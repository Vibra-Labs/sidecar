import React from 'react';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../../utils/setupTestUtils';
import { AIAssistantPanel, getAIErrorInfo } from '../../../components/PostCreator/AIAssistantPanel';
import aiTextGenerationService from '../../../services/aiTextGeneration';

jest.mock('../../../services/aiTextGeneration', () => ({
  __esModule: true,
  default: {
    generateSinglePost: jest.fn(),
    improveText: jest.fn(),
  },
}));

const t = (key, options) => options?.defaultValue || key;

describe('AIAssistantPanel', () => {
  beforeEach(() => jest.clearAllMocks());

  it('shows an inline error with Retry when generation fails, and retry applies the text', async () => {
    const onApply = jest.fn();
    aiTextGenerationService.generateSinglePost
      .mockRejectedValueOnce(new Error('AI service is currently unavailable'))
      .mockResolvedValueOnce({ post: 'Generated text' });

    renderWithProviders(
      <AIAssistantPanel postText="" accountId="acc-1" platform="threads" onApply={onApply} t={t} />
    );

    fireEvent.click(screen.getByRole('button', { name: /write with ai/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));

    expect(await screen.findByText('AI service is currently unavailable')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(onApply).toHaveBeenCalledWith('Generated text'));
    expect(screen.queryByText('AI service is currently unavailable')).not.toBeInTheDocument();
  });

  it('Improve is disabled until there is text', () => {
    renderWithProviders(
      <AIAssistantPanel postText="" accountId="acc-1" platform="threads" onApply={jest.fn()} t={t} />
    );
    expect(screen.getByRole('button', { name: 'Improve' })).toBeDisabled();
  });
});

describe('getAIErrorInfo', () => {
  it('maps credit exhaustion to a non-retryable message', () => {
    const info = getAIErrorInfo(new Error('FREE_TIER_CONTENT_EXHAUSTED'), t);
    expect(info.canRetry).toBe(false);
  });

  it('hides raw HTTP status text behind a generic message', () => {
    const info = getAIErrorInfo(new Error('HTTP 500: Internal Server Error'), t);
    expect(info.message).toBe('Couldn\'t generate text. Try again.');
    expect(info.canRetry).toBe(true);
  });
});
