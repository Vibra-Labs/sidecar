import React from 'react';
import { render } from '../../setup/testUtils';
import { DeltaPill, formatDelta } from '../../../components/ui/DeltaPill';

describe('formatDelta', () => {
  it('drops the sign and trailing zero', () => {
    expect(formatDelta(-12.5)).toBe('12.5');
    expect(formatDelta(8)).toBe('8');
    expect(formatDelta(3.04)).toBe('3');
  });
});

describe('DeltaPill', () => {
  it('shows an increase with the percent suffix', () => {
    const { getByText, getByLabelText } = render(<DeltaPill value={12.5} />);
    expect(getByText('12.5%')).toBeTruthy();
    expect(getByLabelText('up 12.5%')).toBeTruthy();
  });

  it('shows a decrease', () => {
    const { getByLabelText } = render(<DeltaPill value={-4} />);
    expect(getByLabelText('down 4%')).toBeTruthy();
  });

  it('is neutral for zero and for values that round to zero', () => {
    expect(render(<DeltaPill value={0} />).getByLabelText('unchanged 0%')).toBeTruthy();
    expect(render(<DeltaPill value={0.04} />).getByLabelText('unchanged 0%')).toBeTruthy();
  });

  it('supports a custom suffix', () => {
    const { getByText } = render(<DeltaPill value={3} suffix=" pts" />);
    expect(getByText('3 pts')).toBeTruthy();
  });

  it('invert flips good/bad colors but keeps the arrow direction', () => {
    const normal = render(<DeltaPill value={5} />);
    const inverted = render(<DeltaPill value={5} invert />);
    expect(normal.getByLabelText('up 5%')).toBeTruthy();
    expect(inverted.getByLabelText('up 5%')).toBeTruthy();
    expect(JSON.stringify(normal.toJSON())).not.toEqual(JSON.stringify(inverted.toJSON()));
  });
});
