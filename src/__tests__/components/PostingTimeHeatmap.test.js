import React from 'react';
import { screen, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '../utils/testUtils';
import PostingTimeHeatmap from '../../components/PostingTimeHeatmap';

// Monday 2026-01-05 at the given local hour
const postAt = (hour, likes, id) => ({
  id,
  publishedAt: new Date(2026, 0, 5, hour, 0, 0).toISOString(),
  metrics: { likes, replies: 0, reposts: 0 },
});

const makePosts = () => [
  postAt(9, 50, 'a'),
  postAt(9, 30, 'b'),
  postAt(14, 5, 'c'),
  postAt(14, 7, 'd'),
  ...Array.from({ length: 8 }, (_, i) => postAt(20, 1, `x${i}`)),
];

describe('PostingTimeHeatmap', () => {
  // react-i18next is mocked globally to return keys
  test('explains that more posts are needed when there is not enough data', () => {
    renderWithProviders(<PostingTimeHeatmap posts={[postAt(9, 1, 'a')]} minPostsRequired={10} />);

    expect(screen.getByText('analytics.bestTimes.notEnough')).toBeInTheDocument();
    expect(screen.queryByText('1. Mon 9 AM')).toBeNull();
  });

  test('lists the best slot first based on average engagement', () => {
    renderWithProviders(<PostingTimeHeatmap posts={makePosts()} minPostsRequired={10} />);

    expect(screen.getByText('1. Mon 9 AM')).toBeInTheDocument();
    expect(screen.getByText('2. Mon 2 PM')).toBeInTheDocument();
  });

  test('selecting a best slot passes its posts', () => {
    const onTimeSelect = jest.fn();
    renderWithProviders(<PostingTimeHeatmap posts={makePosts()} minPostsRequired={10} onTimeSelect={onTimeSelect} />);

    fireEvent.click(screen.getByText('1. Mon 9 AM'));

    expect(onTimeSelect).toHaveBeenCalledWith(expect.objectContaining({ day: 'Mon', hour: 9 }));
    expect(onTimeSelect.mock.calls[0][0].posts).toHaveLength(2);
  });
});
