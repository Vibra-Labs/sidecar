import React from 'react';
import { Tooltip } from '@mantine/core';
import type { TFunction } from 'i18next';
import { getTightestLimit } from './composerUtils';
import type { ChannelLimitInfo } from './composerUtils';

export interface CharacterCounterProps {
  channelLimits: ChannelLimitInfo[];
  textLength: number;
  t: TFunction;
}

/**
 * Character count against the tightest limit among the selected networks, e.g. "142 / 300".
 * Turns red when over; the tooltip names the network that sets the limit.
 */
export function CharacterCounter({ channelLimits, textLength, t }: CharacterCounterProps): JSX.Element {
  const tightest = getTightestLimit(channelLimits);

  if (!tightest) {
    return <span className="sc-count">{textLength}</span>;
  }

  const isOver = textLength > tightest.maxLength;
  const label = t('postCreator.tightestLimit', {
    defaultValue: 'Tightest limit is {{network}}',
    network: tightest.name,
  });

  return (
    <Tooltip label={label} position="top">
      <span className={`sc-count${isOver ? ' sc-count-over' : ''}`}>
        {textLength} / {tightest.maxLength}
        <span className="sc-sr-only">. {label}</span>
      </span>
    </Tooltip>
  );
}
