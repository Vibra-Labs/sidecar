import React from 'react';
import { Avatar } from '@mantine/core';
import { BrandSet } from '../../services/brandSetService';

export interface BrandAvatarProps {
  brand?: BrandSet | null;
  size?: number;
  className?: string;
}

const getAccentColor = (brand?: BrandSet | null): string => {
  const accentColor = typeof brand?.accentColor === 'string' ? brand.accentColor : undefined;
  return brand?.color || accentColor || '#667eea';
};

/**
 * BrandAvatar - Displays a brand's visual identity
 * Shows logo if available, otherwise shows first letter with accent color
 */
export function BrandAvatar({ brand, size = 32, className }: BrandAvatarProps): JSX.Element {
  const accentColor = getAccentColor(brand);
  const name = brand?.name || 'Brand';
  const initial = name.charAt(0).toUpperCase();

  // If brand has a logo, show it
  if (brand?.logoUrl) {
    return (
      <Avatar
        src={brand.logoUrl}
        size={size}
        radius="md"
        className={className}
        style={{
          border: `1px solid ${accentColor}30`,
        }}
        alt={name}
      />
    );
  }

  // Otherwise show initial with accent color background
  return (
    <Avatar
      size={size}
      radius="xl"
      className={className}
      styles={{
        placeholder: {
          backgroundColor: accentColor,
          color: 'white',
          fontWeight: 600,
          fontSize: size * 0.45,
          boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.1)',
        },
      }}
    >
      {initial}
    </Avatar>
  );
}

export default BrandAvatar;
