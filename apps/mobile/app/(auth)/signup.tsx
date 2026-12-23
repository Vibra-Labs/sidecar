import { useState } from 'react';
import { View, KeyboardAvoidingView, Platform, ScrollView, Pressable } from 'react-native';
import { Link, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';

import { useAuth } from '../../contexts/AuthContext';
import { useHaptics } from '../../hooks';
import { Text } from '../../components/ui/Text';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';

export default function SignupScreen() {
  const haptics = useHaptics();
  const { signUp, loading, error, clearError } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSignup = async () => {
    clearError();
    setLocalError(null);
    haptics.lightImpact();

    if (!email.trim()) {
      setLocalError('Please enter your email address.');
      return;
    }
    if (!password) {
      setLocalError('Please enter a password.');
      return;
    }
    if (password.length < 6) {
      setLocalError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('Passwords do not match.');
      return;
    }

    try {
      await signUp(email.trim(), password);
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
                <Ionicons name="rocket" size={32} color="#FFFFFF" />
              </View>
              <Text className="text-3xl font-bold mb-2">Create account</Text>
              <Text variant="muted" className="text-center">
                Start managing your social media today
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
                    autoComplete="new-password"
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

              <View className="mb-4">
                <Input
                  label="Confirm Password"
                  value={confirmPassword}
                  onChangeText={(text) => {
                    setConfirmPassword(text);
                    setLocalError(null);
                  }}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoComplete="new-password"
                  error={displayError && password !== confirmPassword ? displayError : undefined}
                />
              </View>

              {/* Password Requirements */}
              <Animated.View
                entering={FadeInDown.delay(150).duration(300)}
                className="mb-4 gap-1"
              >
                <PasswordRequirement
                  met={password.length >= 6}
                  text="At least 6 characters"
                />
                <PasswordRequirement
                  met={password === confirmPassword && confirmPassword.length > 0}
                  text="Passwords match"
                />
              </Animated.View>

              {displayError && (
                <Animated.View entering={FadeInUp.duration(200)} className="mb-4">
                  <Text className="text-sm text-destructive">{displayError}</Text>
                </Animated.View>
              )}

              <Button
                onPress={handleSignup}
                loading={loading}
                disabled={loading}
                className="mt-2"
              >
                Create Account
              </Button>

              {/* Sign In Link */}
              <Animated.View
                entering={FadeInDown.delay(200).duration(400).springify().damping(15)}
                className="flex-row justify-center items-center mt-8"
              >
                <Text variant="muted">Already have an account? </Text>
                <Link href="/(auth)/login" asChild>
                  <Pressable>
                    <Text className="text-accent font-semibold">Sign In</Text>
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

interface PasswordRequirementProps {
  met: boolean;
  text: string;
}

function PasswordRequirement({ met, text }: PasswordRequirementProps) {
  return (
    <View className="flex-row items-center gap-2">
      <Ionicons
        name={met ? 'checkmark-circle' : 'ellipse-outline'}
        size={16}
        color={met ? '#10B981' : '#71717A'}
      />
      <Text
        className={met ? 'text-success text-sm' : 'text-muted-foreground text-sm'}
      >
        {text}
      </Text>
    </View>
  );
}
