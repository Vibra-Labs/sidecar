import * as React from 'react';
import { Text as RNText, TextProps as RNTextProps, TextStyle, Platform } from 'react-native';
import { cn } from '../../lib/utils';

// iOS text style variants matching Apple's Human Interface Guidelines
export type TextVariant =
  | 'largeTitle'  // 34pt - prominent page titles
  | 'title1'      // 28pt - main section headers
  | 'title2'      // 22pt - subsection headers
  | 'title3'      // 20pt - smaller headers
  | 'headline'    // 17pt semibold - emphasized content
  | 'body'        // 17pt regular - primary text
  | 'callout'     // 16pt regular - secondary content
  | 'subheadline' // 15pt regular - tertiary content
  | 'footnote'    // 13pt regular - fine print
  | 'caption1'    // 12pt regular - captions
  | 'caption2'    // 11pt regular - smaller captions
  | 'labelLarge'  // 17pt medium - button text
  | 'labelMedium' // 15pt medium - form labels
  | 'labelSmall'  // 13pt medium - small labels
  | 'metric'      // 40pt bold tabular - hero numbers
  | 'metricSm'    // 24pt bold tabular - secondary numbers
  | 'overline'    // 11pt uppercase tracked - section labels
  | 'default'     // body variant
  | 'heading'     // title2 variant (legacy)
  | 'muted'       // footnote + muted color (legacy)
  | 'small';      // caption1 + muted color (legacy)

const TABULAR_NUMS: TextStyle = { fontVariant: ['tabular-nums'] };



interface TextProps extends RNTextProps {
  variant?: TextVariant;
}

export function Text({ className, variant = 'default', style, ...props }: TextProps) {
  // Map legacy variants to new iOS-native variants
  const actualVariant = React.useMemo(() => {
    switch (variant) {
      case 'default':
        return 'body';
      case 'heading':
        return 'title2';
      case 'muted':
        return 'footnote';
      case 'small':
        return 'caption1';
      default:
        return variant;
    }
  }, [variant]);

  // iOS uses SF Pro font family
  const fontFamily = Platform.OS === 'ios' ? 'System' : 'Inter_400Regular';
  const fontFamilyMedium = Platform.OS === 'ios' ? 'System' : 'Inter_500Medium';
  const fontFamilySemibold = Platform.OS === 'ios' ? 'System' : 'Inter_600SemiBold';
  const fontFamilyBold = Platform.OS === 'ios' ? 'System' : 'Inter_700Bold';

  return (
    <RNText
      className={cn(
        'text-foreground',
        // Large Title - 34pt
        actualVariant === 'largeTitle' && 'text-[34px] leading-[41px]',
        // Title 1 - 28pt
        actualVariant === 'title1' && 'text-[28px] leading-[34px]',
        // Title 2 - 22pt
        actualVariant === 'title2' && 'text-[22px] leading-[28px]',
        // Title 3 - 20pt
        actualVariant === 'title3' && 'text-[20px] leading-[25px]',
        // Headline - 17pt semibold
        actualVariant === 'headline' && 'text-[17px] leading-[22px] font-semibold',
        // Body - 17pt regular
        actualVariant === 'body' && 'text-[17px] leading-[22px]',
        // Callout - 16pt regular
        actualVariant === 'callout' && 'text-[16px] leading-[21px]',
        // Subheadline - 15pt regular
        actualVariant === 'subheadline' && 'text-[15px] leading-[20px] text-muted-foreground',
        // Footnote - 13pt regular
        actualVariant === 'footnote' && 'text-[13px] leading-[18px] text-muted-foreground',
        // Caption1 - 12pt regular
        actualVariant === 'caption1' && 'text-[12px] leading-[16px] text-muted-foreground',
        // Caption2 - 11pt regular
        actualVariant === 'caption2' && 'text-[11px] leading-[13px] text-muted-foreground',
        // Labels (medium weight)
        actualVariant === 'labelLarge' && 'text-[17px] leading-[22px] font-medium',
        actualVariant === 'labelMedium' && 'text-[15px] leading-[20px] font-medium',
        actualVariant === 'labelSmall' && 'text-[13px] leading-[18px] font-medium',
        // Metrics - tabular numerals so counts don't jitter
        actualVariant === 'metric' && 'text-[40px] leading-[44px] font-bold tracking-tight',
        actualVariant === 'metricSm' && 'text-[24px] leading-[30px] font-bold',
        // Overline - section labels
        actualVariant === 'overline' &&
          'text-[11px] leading-[14px] uppercase tracking-widest font-medium text-muted-foreground',
        className
      )}
      style={[
        {
          fontFamily:
            actualVariant === 'headline' || actualVariant === 'title2' || actualVariant === 'title3'
              ? fontFamilySemibold
              : actualVariant === 'largeTitle' ||
                actualVariant === 'title1' ||
                actualVariant === 'metric' ||
                actualVariant === 'metricSm'
              ? fontFamilyBold
              : actualVariant === 'labelLarge' ||
                actualVariant === 'labelMedium' ||
                actualVariant === 'labelSmall' ||
                actualVariant === 'overline'
              ? fontFamilyMedium
              : fontFamily,
        },
        (actualVariant === 'metric' || actualVariant === 'metricSm') && TABULAR_NUMS,
        style,
      ]}
      {...props}
    />
  );
}
