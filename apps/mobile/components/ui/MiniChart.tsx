import * as React from 'react';
import { View, LayoutChangeEvent, StyleProp, ViewStyle } from 'react-native';
import Svg, { Path, Defs, LinearGradient, Stop, Circle } from 'react-native-svg';

import { Card } from './Card';
import { Text } from './Text';
import { DeltaPill } from './DeltaPill';
import { useThemeColors } from '../../hooks/useThemeColors';

interface Point {
  x: number;
  y: number;
}

export interface SparklinePaths {
  line: string;
  area: string;
  last: Point | null;
}

/** Pure geometry: smooth line path, closed area path and last point for a data series. */
export function buildSparklinePaths(
  data: number[],
  width: number,
  height: number,
  padding: number = 3
): SparklinePaths {
  if (data.length < 2 || width <= 0 || height <= 0) {
    return { line: '', area: '', last: null };
  }

  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min;
  const innerHeight = height - padding * 2;

  const points: Point[] = data.map((value, i) => ({
    x: (i / (data.length - 1)) * width,
    // Flat series draws a centered line instead of dividing by zero
    y: range === 0 ? height / 2 : padding + innerHeight - ((value - min) / range) * innerHeight,
  }));

  let line = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const current = points[i];
    const next = points[i + 1];
    const midX = (current.x + next.x) / 2;
    line += ` C ${midX} ${current.y}, ${midX} ${next.y}, ${next.x} ${next.y}`;
  }

  const last = points[points.length - 1];
  const area = `${line} L ${last.x} ${height} L ${points[0].x} ${height} Z`;

  return { line, area, last };
}

interface SparklineProps {
  data: number[];
  /** Stroke color. Defaults to the brand primary. */
  color?: string;
  height?: number;
  /** Fixed width. When omitted the chart fills its container (use with `style={{ flex: 1 }}`). */
  width?: number;
  /** Fade a gradient area under the line */
  filled?: boolean;
  strokeWidth?: number;
  showEndDot?: boolean;
  style?: StyleProp<ViewStyle>;
}

let gradientCounter = 0;

/** Clean react-native-svg sparkline / area chart. */
export function Sparkline({
  data,
  color,
  height = 32,
  width,
  filled = false,
  strokeWidth = 2,
  showEndDot = false,
  style,
}: SparklineProps) {
  const { primary } = useThemeColors();
  const stroke = color ?? primary;
  const [measuredWidth, setMeasuredWidth] = React.useState<number>(0);
  const gradientId = React.useRef<string>(`spark-${gradientCounter++}`).current;
  const chartWidth = width ?? measuredWidth;

  const handleLayout = (event: LayoutChangeEvent): void => {
    if (width === undefined) setMeasuredWidth(event.nativeEvent.layout.width);
  };

  const { line, area, last } = React.useMemo(
    () => buildSparklinePaths(data, chartWidth, height),
    [data, chartWidth, height]
  );

  return (
    <View
      onLayout={handleLayout}
      style={[width !== undefined ? { width, height } : { height }, style]}
      accessibilityRole="image"
      accessibilityLabel="Trend chart"
    >
      {line !== '' && (
        <Svg width={chartWidth} height={height}>
          {filled && (
            <>
              <Defs>
                <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0%" stopColor={stroke} stopOpacity={0.28} />
                  <Stop offset="100%" stopColor={stroke} stopOpacity={0} />
                </LinearGradient>
              </Defs>
              <Path d={area} fill={`url(#${gradientId})`} />
            </>
          )}
          <Path
            d={line}
            stroke={stroke}
            strokeWidth={strokeWidth}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {showEndDot && last && <Circle cx={last.x} cy={last.y} r={3.5} fill={stroke} />}
        </Svg>
      )}
    </View>
  );
}

interface DataPoint {
  date: string;
  value: number;
}

interface MiniChartProps {
  data: DataPoint[];
  label?: string;
  /** Percent change shown as a DeltaPill */
  trend?: number;
  height?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
}

/** Card with a label, optional trend pill and a filled sparkline. */
export function MiniChart({ data, label, trend, height = 60, color, style }: MiniChartProps) {
  return (
    <Card elevation="flat" className="gap-3" style={style}>
      {(label || trend !== undefined) && (
        <View className="flex-row items-center justify-between">
          {label && <Text variant="overline">{label}</Text>}
          {trend !== undefined && <DeltaPill value={trend} />}
        </View>
      )}
      {data.length < 2 ? (
        <View style={{ height }} className="items-center justify-center">
          <Text variant="footnote">Not enough data</Text>
        </View>
      ) : (
        <Sparkline data={data.map((d) => d.value)} height={height} color={color} filled showEndDot />
      )}
    </Card>
  );
}
