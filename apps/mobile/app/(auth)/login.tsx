import { useState } from 'react';
import { View, KeyboardAvoidingView, Platform, ScrollView, Pressable, TextInput } from 'react-native';
import { Link, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';

import { useAuth } from '../../contexts/AuthContext';
import { useHaptics } from '../../hooks';
import { Text } from '../../components/ui/Text';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Separator } from '../../components/ui/Separator';

export default function LoginScreen() {
  const haptics = useHaptics();
  const { signIn, signInWithGoogle, googleAuthLoading, loading, error, clearError } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleLogin = async () => {
    clearError();
    setLocalError(null);
    haptics.lightImpact();

    if (!email.trim()) {
      setLocalError('Please enter your email address.');
      return;
    }
    if (!password) {
      setLocalError('Please enter your password.');
      return;
    }

    try {
      await signIn(email.trim(), password);
      haptics.notificationSuccess();
      router.replace('/(tabs)');
    } catch (err: any) {
      haptics.notificationError();
    }
  };

  const handleGoogleSignIn = async () => {
    clearError();
    setLocalError(null);
    haptics.lightImpact();

    try {
      await signInWithGoogle();
      haptics.notificationSuccess();
      router.replace('/(tabs)');
    } catch (err: any) {
      haptics.notificationError();
    }
  };

  const displayError = localError || error;

  return (
    <View className="flex-1 bg-background">
      <SafeAreaView className="flex-1">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          className="flex-1"
        >
          <ScrollView
            contentContainerClassName="flex-grow justify-center p-6"
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Header */}
            <Animated.View
              entering={FadeInDown.duration(400).springify().damping(15)}
              className="items-center mb-8"
            >
              <View className="w-16 h-16 rounded-xl bg-primary items-center justify-center mb-6">
                <Ionicons name="sparkles" size={32} color="#FFFFFF" />
              </View>
              <Text className="text-3xl font-bold mb-2">Welcome back</Text>
              <Text variant="muted" className="text-center">
                Sign in to manage your social presence
              </Text>
            </Animated.View>

            {/* Form */}
            <Animated.View
              entering={FadeInDown.delay(100).duration(400).springify().damping(15)}
              className="w-full max-w-md self-center"
            >
              <View className="mb-4">
                <Input
                  label="Email"
                  value={email}
                  onChangeText={(text) => {
                    setEmail(text);
                    setLocalError(null);
                  }}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                  autoCorrect={false}
                  error={displayError && !password ? displayError : undefined}
                />
              </View>

              <View className="mb-4">
                <View className="relative">
                  <Input
                    label="Password"
                    value={password}
                    onChangeText={(text) => {
                      setPassword(text);
                      setLocalError(null);
                    }}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoComplete="password"
                    error={displayError || undefined}
                  />
                  <Pressable
                    onPress={() => setShowPassword(!showPassword)}
                    className="absolute right-4 top-10"
                  >
                    <Ionicons
                      name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                      size={20}
                      color="#71717A"
                    />
                  </Pressable>
                </View>
              </View>

              {displayError && (
                <Animated.View entering={FadeInUp.duration(200)} className="mb-4">
                  <Text className="text-sm text-destructive">{displayError}</Text>
                </Animated.View>
              )}

              <Button
                onPress={handleLogin}
                loading={loading}
                disabled={loading}
                className="mt-2"
              >
                Sign In
              </Button>

              {/* Divider */}
              <View className="flex-row items-center my-6">
                <Separator className="flex-1" />
                <Text variant="muted" className="px-4 text-xs">or</Text>
                <Separator className="flex-1" />
              </View>

              {/* Social Login */}
              <Pressable
                onPress={handleGoogleSignIn}
                disabled={googleAuthLoading || loading}
                className={`flex-row items-center justify-center gap-3 py-3 px-6 rounded-lg border border-border bg-card ${
                  googleAuthLoading || loading ? 'opacity-60' : ''
                }`}
              >
                {googleAuthLoading ? (
                  <Text className="font-medium">Signing in...</Text>
                ) : (
                  <>
                    <Ionicons name="logo-google" size={20} color="#09090B" />
                    <Text className="font-medium">Continue with Google</Text>
                  </>
                )}
              </Pressable>

              {/* Sign Up Link */}
              <Animated.View
                entering={FadeInDown.delay(200).duration(400).springify().damping(15)}
                className="flex-row justify-center items-center mt-8"
              >
                <Text variant="muted">Don't have an account? </Text>
                <Link href="/(auth)/signup" asChild>
                  <Pressable>
                    <Text className="text-accent font-semibold">Sign Up</Text>
                  </Pressable>
                </Link>
              </Animated.View>
            </Animated.View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
