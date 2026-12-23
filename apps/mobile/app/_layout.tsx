import '../global.css';

import { Stack } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { View, ActivityIndicator } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useCallback } from 'react';
import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AuthProvider } from '../contexts/AuthContext';
import { AccountProvider } from '../contexts/AccountContext';
import { NetworkProvider } from '../contexts/NetworkContext';
import { ToastProvider } from '../contexts/ToastContext';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { useThemeColors } from '../hooks/useThemeColors';

// Keep splash screen visible while loading
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const { isDark, background, primary } = useThemeColors();

  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  const onLayoutRootView = useCallback(async () => {
    if (fontsLoaded || fontError) {
      await SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  useEffect(() => {
    onLayoutRootView();
  }, [onLayoutRootView]);

  // Show loading state while fonts are loading
  if (!fontsLoaded && !fontError) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator size="large" color={primary} />
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: background }}>
      <SafeAreaProvider>
        <ErrorBoundary>
          <NetworkProvider>
            <ToastProvider>
              <AuthProvider>
                <AccountProvider>
                  <StatusBar style={isDark ? 'light' : 'dark'} />
                  <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: background } }}>
                    <Stack.Screen name="index" />
                    <Stack.Screen name="(auth)" />
                    <Stack.Screen name="(tabs)" />
                    <Stack.Screen name="post/[id]" />
                    <Stack.Screen
                      name="post/create"
                      options={{
                        // Full-screen so the header starts at the screen top and the composer's
                        // keyboardVerticalOffset={headerHeight} is exact (a page sheet adds an unknown inset).
                        presentation: 'fullScreenModal',
                        animation: 'slide_from_bottom',
                      }}
                    />
                  </Stack>
                </AccountProvider>
              </AuthProvider>
            </ToastProvider>
          </NetworkProvider>
        </ErrorBoundary>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
