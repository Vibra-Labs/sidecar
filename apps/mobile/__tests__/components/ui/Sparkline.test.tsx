import { buildSparklinePaths } from '../../../components/ui/MiniChart';

describe('buildSparklinePaths', () => {
  it('returns empty paths for fewer than two points', () => {
    expect(buildSparklinePaths([1], 100, 30)).toEqual({ line: '', area: '', last: null });
  });

  it('returns empty paths when width is not measured yet', () => {
    expect(buildSparklinePaths([1, 2, 3], 0, 30).line).toBe('');
  });

  it('spans the full width and puts the max at the top padding', () => {
    const { line, last } = buildSparklinePaths([0, 10], 100, 30, 3);
    expect(line.startsWith('M 0 27')).toBe(true);
    expect(last).toEqual({ x: 100, y: 3 });
  });

  it('draws a centered line for flat data', () => {
    const { last } = buildSparklinePaths([5, 5, 5], 100, 30);
    expect(last?.y).toBe(15);
  });

  it('closes the area path along the bottom edge', () => {
    const { area } = buildSparklinePaths([1, 2, 3], 90, 40);
    expect(area.endsWith('L 90 40 L 0 40 Z')).toBe(true);
  });
});
