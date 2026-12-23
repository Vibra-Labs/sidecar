import * as React from 'react';
import { View, Image, ImageSourcePropType } from 'react-native';
import { cn } from '../../lib/utils';
import { Text } from './Text';

interface AvatarProps {
  source?: ImageSourcePropType | { uri: string };
  fallback?: string;
  size?: 'sm' | 'default' | 'lg';
  className?: string;
}

export function Avatar({ source, fallback, size = 'default', className }: AvatarProps) {
  const [error, setError] = React.useState(false);
  const [loading, setLoading] = React.useState(true);

  const sizeClasses = {
    sm: 'h-8 w-8',
    default: 'h-10 w-10',
    lg: 'h-14 w-14',
  };

  const textSizes = {
    sm: 'text-xs',
    default: 'text-sm',
    lg: 'text-lg',
  };

  if (source && !error) {
    return (
      <View className={cn('rounded-full bg-muted overflow-hidden', sizeClasses[size], className)}>
        {loading && (
          <View className="absolute inset-0 rounded-full bg-muted" />
        )}
        <Image
          source={source}
          className={cn('rounded-full', sizeClasses[size])}
          onError={() => setError(true)}
          onLoad={() => setLoading(false)}
        />
      </View>
    );
  }

  return (
    <View
      className={cn(
        'rounded-full bg-muted items-center justify-center',
        sizeClasses[size],
        className
      )}
    >
      <Text className={cn('font-medium text-muted-foreground', textSizes[size])}>
        {fallback?.charAt(0).toUpperCase() || '?'}
      </Text>
    </View>
  );
}
