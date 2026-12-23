import * as React from 'react';
import { Tabs, Redirect, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { View, Pressable, StyleSheet, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

import { useAuth } from '../../contexts/AuthContext';
import { OfflineBanner } from '../../components/OfflineBanner';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import { useThemeColors } from '../../hooks/useThemeColors';
import { springConfigs } from '../../theme/animations';

/** Center tab button: the single, brand-gradient "New post" entry point. */
function NewPostButton() {
  const { gradient, primary, primaryForeground } = useThemeColors();
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const handlePress = (): void => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    router.push('/post/create');
  };

  const plus = <Ionicons name="add" size={30} color={primaryForeground} />;

  return (
    <View style={styles.newButtonSlot}>
      <Pressable
        onPress={handlePress}
        onPressIn={() => {
          scale.value = withSpring(0.92, springConfigs.buttonPress);
        }}
        onPressOut={() => {
          scale.value = withSpring(1, springConfigs.buttonPress);
        }}
        accessibilityRole="button"
        accessibilityLabel="New post"
        hitSlop={8}
      >
        <Animated.View style={[styles.newButton, { shadowColor: primary }, animatedStyle]}>
          <ErrorBoundary fallback={<View style={[styles.newButtonFill, { backgroundColor: primary }]}>{plus}</View>}>
            <LinearGradient
              colors={[gradient[0], gradient[1]]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.newButtonFill}
            >
              {plus}
            </LinearGradient>
          </ErrorBoundary>
        </Animated.View>
      </Pressable>
    </View>
  );
}

export default function TabsLayout() {
  const { user, loading } = useAuth();
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();

  // Redirect to login if not authenticated
  if (!loading && !user) {
    return <Redirect href="/(auth)/login" />;
  }

  const tabBarHeight = 49 + insets.bottom; // iOS tab bar is 49pt

  return (
    <View style={styles.container}>
      <OfflineBanner />
      <Tabs
        screenOptions={{
          headerShown: true,
          headerStyle: {
            backgroundColor: colors.background,
            elevation: 0,
            shadowOpacity: 0,
          },
          headerTintColor: colors.foreground,
          headerTitleStyle: {
            fontFamily: Platform.OS === 'ios' ? 'System' : 'Inter_600SemiBold',
            fontSize: 17,
            fontWeight: '600',
          },
          tabBarStyle: {
            position: 'absolute',
            backgroundColor: 'transparent',
            borderTopWidth: 0,
            elevation: 0,
            height: tabBarHeight,
          },
          tabBarBackground: () => (
            <View style={{ flex: 1 }}>
              <BlurView
                intensity={80}
                tint={colors.isDark ? 'dark' : 'light'}
                style={{ ...StyleSheet.absoluteFillObject, overflow: 'hidden' }}
              />
              <View
                style={{
                  ...StyleSheet.absoluteFillObject,
                  backgroundColor: colors.background,
                  opacity: 0.92,
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: colors.border,
                }}
              />
            </View>
          ),
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.mutedForeground,
          tabBarLabelStyle: {
            fontFamily: Platform.OS === 'ios' ? 'System' : 'Inter_500Medium',
            fontSize: 10,
            marginTop: -2,
            marginBottom: 2,
          },
          tabBarIconStyle: {
            marginTop: 4,
          },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: 'Home',
            // Home draws its own header (greeting + account chip)
            headerShown: false,
            tabBarIcon: ({ color, focused }) => (
              <TabIcon name={focused ? 'home' : 'home-outline'} color={color} focused={focused} />
            ),
          }}
        />
        <Tabs.Screen
          name="calendar"
          options={{
            title: 'Calendar',
            headerShown: false,
            tabBarIcon: ({ color, focused }) => (
              <TabIcon name={focused ? 'calendar' : 'calendar-outline'} color={color} focused={focused} />
            ),
          }}
        />
        <Tabs.Screen
          name="new"
          options={{
            title: 'New post',
            headerShown: false,
            tabBarButton: () => <NewPostButton />,
          }}
        />
        <Tabs.Screen
          name="posts"
          options={{
            title: 'Posts',
            tabBarIcon: ({ color, focused }) => (
              <TabIcon
                name={focused ? 'document-text' : 'document-text-outline'}
                color={color}
                focused={focused}
              />
            ),
          }}
        />
        <Tabs.Screen
          name="settings"
          options={{
            title: 'Profile',
            tabBarIcon: ({ color, focused }) => (
              <TabIcon
                name={focused ? 'person-circle' : 'person-circle-outline'}
                color={color}
                focused={focused}
              />
            ),
          }}
        />
      </Tabs>
    </View>
  );
}

interface TabIconProps {
  name: keyof typeof Ionicons.glyphMap;
  color: string;
  focused: boolean;
}

function TabIcon({ name, color, focused }: TabIconProps) {
  const scale = useSharedValue(focused ? 1 : 0.95);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  React.useEffect(() => {
    scale.value = withSpring(focused ? 1 : 0.95, springConfigs.gentle);
  }, [focused, scale]);

  return (
    <Animated.View style={animatedStyle}>
      <View className="items-center justify-center">
        <Ionicons name={name} size={focused ? 26 : 24} color={color} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  newButtonSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 2,
  },
  newButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
  newButtonFill: {
    flex: 1,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
