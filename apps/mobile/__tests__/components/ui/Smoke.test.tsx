import React from 'react';
import { render, fireEvent, act } from '../../setup/testUtils';
import { Text as RNText } from 'react-native';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../../../components/ui/Tabs';
import { Card } from '../../../components/ui/Card';
import { Badge } from '../../../components/ui/Badge';
import { Sparkline } from '../../../components/ui/MiniChart';
import { CountUpText } from '../../../components/ui/CountUpText';
import { SuccessBurst } from '../../../components/ui/SuccessBurst';
import { SectionHeader } from '../../../components/ui/SectionHeader';
import { EmptyState } from '../../../components/EmptyState';

describe('Tabs', () => {
  it('switches value on press and ignores re-press of the active tab', () => {
    const onChange = jest.fn();
    const { getByText } = render(
      <Tabs value="a" onValueChange={onChange}>
        <TabsList>
          <TabsTrigger value="a">Alpha</TabsTrigger>
          <TabsTrigger value="b">Beta</TabsTrigger>
        </TabsList>
        <TabsContent value="a">
          <RNText>content-a</RNText>
        </TabsContent>
      </Tabs>
    );
    fireEvent.press(getByText('Alpha'));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.press(getByText('Beta'));
    expect(onChange).toHaveBeenCalledWith('b');
    expect(getByText('content-a')).toBeTruthy();
  });
});

describe('primitives smoke', () => {
  it('renders every Card elevation', () => {
    (['flat', 'raised', 'hero'] as const).forEach((elevation) => {
      const { getByText } = render(
        <Card elevation={elevation}>
          <RNText>{elevation}</RNText>
        </Card>
      );
      expect(getByText(elevation)).toBeTruthy();
    });
  });

  it('renders new badge variants', () => {
    (['info', 'violet', 'danger', 'success'] as const).forEach((variant) => {
      expect(render(<Badge variant={variant}>{variant}</Badge>).getByText(variant)).toBeTruthy();
    });
  });

  it('renders a sparkline with a fixed width', () => {
    const { toJSON } = render(<Sparkline data={[1, 3, 2, 5]} width={80} height={24} filled />);
    expect(toJSON()).toBeTruthy();
  });

  it('SectionHeader fires its action', () => {
    const onAction = jest.fn();
    const { getByText } = render(<SectionHeader title="Recent" actionLabel="See all" onAction={onAction} />);
    fireEvent.press(getByText('See all'));
    expect(onAction).toHaveBeenCalled();
  });

  it('EmptyState renders title and secondary action', () => {
    const { getByText } = render(
      <EmptyState icon="albums-outline" title="Nothing yet" secondaryActionLabel="Learn" onSecondaryAction={jest.fn()} />
    );
    expect(getByText('Nothing yet')).toBeTruthy();
    expect(getByText('Learn')).toBeTruthy();
  });

  it('CountUpText and SuccessBurst render without crashing', async () => {
    const onDone = jest.fn();
    const { toJSON } = render(
      <>
        <CountUpText value={1234} />
        <SuccessBurst visible message="Published" onDone={onDone} duration={10} />
      </>
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(toJSON()).toBeTruthy();
    expect(onDone).toHaveBeenCalled();
  });
});
