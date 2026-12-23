import * as React from 'react';
import { View } from 'react-native';
import { cn } from '../../lib/utils';
import { Text } from './Text';

interface BadgeProps {
  variant?:
    | 'default'
    | 'secondary'
    | 'outline'
    | 'success'
    | 'warning'
    | 'destructive'
    | 'danger'
    | 'info'
    | 'violet';
  children: React.ReactNode;
  className?: string;
}

export function Badge({ variant = 'default', children, className }: BadgeProps) {
  return (
    <View
      className={cn(
        'px-2.5 py-0.5 rounded-full self-start',
        variant === 'default' && 'bg-primary',
        variant === 'secondary' && 'bg-secondary',
        variant === 'outline' && 'border border-border bg-transparent',
        variant === 'success' && 'bg-success/15',
        variant === 'warning' && 'bg-warning/15',
        (variant === 'destructive' || variant === 'danger') && 'bg-destructive/15',
        variant === 'info' && 'bg-info/15',
        variant === 'violet' && 'bg-primary/15',
        className
      )}
    >
      {typeof children === 'string' ? (
        <Text
          className={cn(
            'text-xs font-medium',
            variant === 'default' && 'text-primary-foreground',
            variant === 'secondary' && 'text-secondary-foreground',
            variant === 'outline' && 'text-foreground',
            variant === 'success' && 'text-success-text',
            variant === 'warning' && 'text-warning-text',
            (variant === 'destructive' || variant === 'danger') && 'text-destructive-text',
            variant === 'info' && 'text-info-text',
            variant === 'violet' && 'text-primary'
          )}
        >
          {children}
        </Text>
      ) : (
        children
      )}
    </View>
  );
}
