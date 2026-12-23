import React from 'react';
import { StyleSheet } from 'react-native';
import { render } from '../../setup/testUtils';
import { Text } from '../../../components/ui/Text';

function flatStyle(node: { props: { style?: unknown } }): Record<string, unknown> {
  return StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;
}

describe('Text variants', () => {
  it('metric uses tabular numerals', () => {
    const { getByText } = render(<Text variant="metric">1,234</Text>);
    expect(flatStyle(getByText('1,234')).fontVariant).toEqual(['tabular-nums']);
  });

  it('metricSm uses tabular numerals', () => {
    const { getByText } = render(<Text variant="metricSm">56</Text>);
    expect(flatStyle(getByText('56')).fontVariant).toEqual(['tabular-nums']);
  });

  it('body text does not force tabular numerals', () => {
    const { getByText } = render(<Text>plain</Text>);
    expect(flatStyle(getByText('plain')).fontVariant).toBeUndefined();
  });

  it('renders overline children', () => {
    const { getByText } = render(<Text variant="overline">Performance</Text>);
    expect(getByText('Performance')).toBeTruthy();
  });
});
