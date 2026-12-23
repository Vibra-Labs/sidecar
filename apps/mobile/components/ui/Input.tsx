import * as React from 'react';
import { TextInput, TextInputProps, View } from 'react-native';
import { cn } from '../../lib/utils';
import { Text } from './Text';
import { useThemeColors } from '../../hooks/useThemeColors';

interface InputProps extends TextInputProps {
  label?: string;
  error?: string;
}

export const Input = React.forwardRef<TextInput, InputProps>(
  ({ className, label, error, ...props }, ref) => {
    const { placeholder } = useThemeColors();
    return (
      <View className="w-full">
        {label && (
          <Text className="text-sm font-medium text-foreground mb-1.5">
            {label}
          </Text>
        )}
        <TextInput
          ref={ref}
          className={cn(
            'h-12 w-full rounded-control border border-input bg-background px-4 text-base text-foreground',
            error && 'border-destructive',
            className
          )}
          placeholderTextColor={placeholder}
          {...props}
        />
        {error && (
          <Text className="text-sm text-destructive-text mt-1">{error}</Text>
        )}
      </View>
    );
  }
);

Input.displayName = 'Input';
