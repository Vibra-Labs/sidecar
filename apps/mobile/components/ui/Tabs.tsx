import * as React from 'react';
import { View, Pressable, LayoutChangeEvent } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { cn } from '../../lib/utils';
import { Text } from './Text';
import { springConfigs } from '../../theme/animations';

interface TabLayout {
  x: number;
  width: number;
}

interface TabsContextValue {
  value: string;
  onValueChange: (value: string) => void;
  layouts: Record<string, TabLayout>;
  setLayout: (value: string, layout: TabLayout) => void;
}

const TabsContext = React.createContext<TabsContextValue | null>(null);

interface TabsProps {
  value: string;
  onValueChange: (value: string) => void;
  children: React.ReactNode;
  className?: string;
}

export function Tabs({ value, onValueChange, children, className }: TabsProps) {
  const [layouts, setLayouts] = React.useState<Record<string, TabLayout>>({});

  const setLayout = React.useCallback((tabValue: string, layout: TabLayout) => {
    setLayouts((prev) => {
      const current = prev[tabValue];
      if (current && current.x === layout.x && current.width === layout.width) return prev;
      return { ...prev, [tabValue]: layout };
    });
  }, []);

  const contextValue = React.useMemo(
    () => ({ value, onValueChange, layouts, setLayout }),
    [value, onValueChange, layouts, setLayout]
  );

  return (
    <TabsContext.Provider value={contextValue}>
      <View className={cn('w-full', className)}>{children}</View>
    </TabsContext.Provider>
  );
}

function useTabsContext(component: string): TabsContextValue {
  const context = React.useContext(TabsContext);
  if (!context) throw new Error(`${component} must be used within Tabs`);
  return context;
}

interface TabsListProps {
  children: React.ReactNode;
  className?: string;
}

/** Segmented control track with an animated sliding thumb behind the active trigger. */
export function TabsList({ children, className }: TabsListProps) {
  const { value, layouts } = useTabsContext('TabsList');
  const thumbX = useSharedValue(0);
  const thumbWidth = useSharedValue(0);
  const hasLayout = React.useRef(false);
  const active = layouts[value];

  React.useEffect(() => {
    if (!active) return;
    if (!hasLayout.current) {
      // First measurement: place the thumb without animating
      thumbX.value = active.x;
      thumbWidth.value = active.width;
      hasLayout.current = true;
      return;
    }
    thumbX.value = withSpring(active.x, springConfigs.stiff);
    thumbWidth.value = withSpring(active.width, springConfigs.stiff);
  }, [active, thumbX, thumbWidth]);

  const thumbStyle = useAnimatedStyle(() => ({
    width: thumbWidth.value,
    transform: [{ translateX: thumbX.value }],
  }));

  return (
    <View
      accessibilityRole="tablist"
      className={cn('flex-row p-1 bg-muted rounded-control', className)}
    >
      {active && (
        <Animated.View
          pointerEvents="none"
          className="absolute left-0 top-1 bottom-1 rounded-[9px] bg-background"
          style={[
            thumbStyle,
            {
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 1 },
              shadowOpacity: 0.12,
              shadowRadius: 3,
              elevation: 2,
            },
          ]}
        />
      )}
      {children}
    </View>
  );
}

interface TabsTriggerProps {
  value: string;
  children: React.ReactNode;
  className?: string;
}

export function TabsTrigger({ value, children, className }: TabsTriggerProps) {
  const context = useTabsContext('TabsTrigger');
  const isActive = context.value === value;

  const handleLayout = (event: LayoutChangeEvent): void => {
    const { x, width } = event.nativeEvent.layout;
    context.setLayout(value, { x, width });
  };

  const handlePress = (): void => {
    if (isActive) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    context.onValueChange(value);
  };

  return (
    <Pressable
      onPress={handlePress}
      onLayout={handleLayout}
      accessibilityRole="tab"
      accessibilityState={{ selected: isActive }}
      className={cn('flex-1 items-center px-4 py-2', className)}
    >
      <Text
        className={cn(
          'text-sm font-medium',
          isActive ? 'text-foreground' : 'text-muted-foreground'
        )}
      >
        {children}
      </Text>
    </Pressable>
  );
}

interface TabsContentProps {
  value: string;
  children: React.ReactNode;
  className?: string;
}

export function TabsContent({ value, children, className }: TabsContentProps) {
  const context = useTabsContext('TabsContent');

  if (context.value !== value) return null;

  return <View className={cn('mt-4', className)}>{children}</View>;
}
