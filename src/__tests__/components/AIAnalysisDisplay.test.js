import React from 'react';
import { screen, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '../utils/testUtils';
import AIAnalysisDisplay from '../../components/AIAnalysisDisplay';

const analysis = {
  score: 72,
  summary: 'Summary text here',
  strengths: ['Strong hooks'],
  improvements: ['Post more consistently'],
  contentStrategy: 'Strategy text here',
  engagementInsights: 'Engagement text here',
  recommendations: ['Try polls'],
};

describe('AIAnalysisDisplay', () => {
  test('free users see the first sections and the rest are locked', () => {
    const onUnlock = jest.fn();
    renderWithProviders(<AIAnalysisDisplay analysis={analysis} metadata={{}} locked onUnlock={onUnlock} />);

    expect(screen.getByText('Summary text here')).toBeInTheDocument();
    expect(screen.getByText('Strong hooks')).toBeInTheDocument();
    expect(screen.queryByText('Post more consistently')).toBeNull();
    expect(screen.getByText(/4 more sections/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /upgrade to see all/i })).toBeInTheDocument();
  });

  test('premium users see every section and no upgrade prompt', () => {
    renderWithProviders(<AIAnalysisDisplay analysis={analysis} metadata={{}} />);

    expect(screen.getByText('What to improve')).toBeInTheDocument();
    expect(screen.getByText('Try polls')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /upgrade/i })).toBeNull();
  });

  test('does not show an invented quality score', () => {
    renderWithProviders(<AIAnalysisDisplay analysis={analysis} metadata={{}} />);

    expect(screen.queryByText('72')).toBeNull();
  });

  test('renders only the fields that are present', () => {
    renderWithProviders(
      <AIAnalysisDisplay analysis={{ summary: 'Only a summary', strengths: undefined, recommendations: null }} />
    );

    expect(screen.getByText('Only a summary')).toBeInTheDocument();
    expect(screen.queryByText("What's working")).toBeNull();
    expect(screen.queryByText('Recommendations')).toBeNull();
  });

  test('accepts newline strings where arrays are expected', () => {
    renderWithProviders(
      <AIAnalysisDisplay analysis={{ strengths: '- First point\n- Second point' }} />
    );

    expect(screen.getByText('First point')).toBeInTheDocument();
    expect(screen.getByText('Second point')).toBeInTheDocument();
  });

  test('report layout shows the summary as a highlighted card and each section as its own card', () => {
    renderWithProviders(<AIAnalysisDisplay analysis={analysis} layout="report" />);

    const summary = screen.getByRole('region', { name: 'Summary' });
    expect(summary).toHaveTextContent('Summary text here');
    expect(screen.getByRole('region', { name: "What's working" })).toHaveTextContent('Strong hooks');
    expect(screen.getByRole('region', { name: 'Recommendations' })).toHaveTextContent('Try polls');
    expect(screen.queryByText('72')).toBeNull();
  });

  test('report layout keeps the free preview lock', () => {
    const onUnlock = jest.fn();
    renderWithProviders(<AIAnalysisDisplay analysis={analysis} layout="report" locked onUnlock={onUnlock} />);

    expect(screen.getByText('Strong hooks')).toBeInTheDocument();
    expect(screen.queryByText('Try polls')).toBeNull();
    expect(screen.getByText(/4 more sections/i)).toBeInTheDocument();
    screen.getByRole('button', { name: /upgrade to see all/i }).click();
    expect(onUnlock).toHaveBeenCalled();
  });

  test('report layout shows the empty message when there is no content', () => {
    renderWithProviders(<AIAnalysisDisplay analysis={{}} layout="report" />);

    expect(screen.getByText(/no content to show/i)).toBeInTheDocument();
  });

  test('shows a clear message when the analysis has no content', () => {
    renderWithProviders(<AIAnalysisDisplay analysis={{}} />);

    expect(screen.getByText(/no content to show/i)).toBeInTheDocument();
  });

  test('report layout shows the top 3 points per list, with the rest behind Show more', () => {
    const long = { ...analysis, strengths: ['One', 'Two', 'Three', 'Four', 'Five'] };
    renderWithProviders(<AIAnalysisDisplay analysis={long} layout="report" />);

    expect(screen.getByText('Three')).toBeInTheDocument();
    expect(screen.queryByText('Four')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 more' }));
    expect(screen.getByText('Five')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show 2 more' })).toBeNull();
  });

  test('report layout folds the long text sections into one More insights card', () => {
    renderWithProviders(<AIAnalysisDisplay analysis={analysis} layout="report" />);

    expect(screen.queryByText('Strategy text here')).toBeNull();
    expect(screen.queryByText('Engagement text here')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /More insights/ }));
    expect(screen.getByText('Strategy text here')).toBeInTheDocument();
    expect(screen.getByText('Engagement text here')).toBeInTheDocument();
  });

  test('report layout does not add Show more to short sections', () => {
    renderWithProviders(<AIAnalysisDisplay analysis={analysis} layout="report" />);
    expect(screen.queryByRole('button', { name: /Show \d+ more/ })).toBeNull();
  });
});
