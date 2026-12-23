import React, { useState } from 'react';
import {
  Text,
  Stack,
  Group,
  TextInput,
  PasswordInput,
  Button,
  Alert,
  Divider,
  Progress,
} from '@mantine/core';
import {
  IconBrandGoogle,
  IconMail,
  IconLock,
  IconCheck,
  IconAlertCircle,
  IconPlus,
} from '@tabler/icons-react';
import { useAuth } from '../contexts/AuthContext';
import { notifications } from '@mantine/notifications';
import { sanitizeErrorMessage } from '../utils/errorHandler';

// Password strength calculation
const calculatePasswordStrength = (password: string): number => {
  let strength = 0;
  if (password.length >= 8) strength += 25;
  if (password.length >= 12) strength += 10;
  if (/[a-z]/.test(password)) strength += 15;
  if (/[A-Z]/.test(password)) strength += 20;
  if (/[0-9]/.test(password)) strength += 15;
  if (/[^a-zA-Z0-9]/.test(password)) strength += 15;
  return Math.min(100, strength);
};

const getPasswordStrengthColor = (strength: number): string => {
  if (strength < 30) return 'red';
  if (strength < 60) return 'yellow';
  return 'green';
};

export interface AccountLinkingSectionProps {
  isMobile?: boolean;
}

const AccountLinkingSection = ({ isMobile = false }: AccountLinkingSectionProps): JSX.Element => {
  const { currentUser, linkedProviders, linkEmailCredential, linkGoogleAccount } = useAuth();

  const [showLinkForm, setShowLinkForm] = useState<boolean>(false);
  const [email, setEmail] = useState<string>(currentUser?.email || '');
  const [password, setPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [showConfirmation, setShowConfirmation] = useState<boolean>(false);
  const [showGoogleConfirmation, setShowGoogleConfirmation] = useState<boolean>(false);
  const [linkingGoogle, setLinkingGoogle] = useState<boolean>(false);

  // Validation states
  const [emailError, setEmailError] = useState<string>('');
  const [passwordError, setPasswordError] = useState<string>('');
  const [confirmPasswordError, setConfirmPasswordError] = useState<string>('');

  const passwordStrength = calculatePasswordStrength(password);

  const hasGoogleProvider = linkedProviders.includes('google.com');
  const hasEmailProvider = linkedProviders.includes('password');

  const validateEmail = (value: string): string => {
    if (!value) return 'Email is required';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return 'Invalid email format';
    return '';
  };

  const validatePassword = (value: string): string => {
    if (!value) return 'Password is required';
    if (value.length < 8) return 'Password must be at least 8 characters';
    return '';
  };

  const validateConfirmPassword = (value: string): string => {
    if (!value) return 'Please confirm your password';
    if (value !== password) return 'Passwords do not match';
    return '';
  };

  // Actual linking logic separated for CSRF protection
  const performLinkEmail = async (): Promise<void> => {
    setLoading(true);
    setShowConfirmation(false);
    try {
      await linkEmailCredential(email, password);
      notifications.show({
        title: 'Success!',
        message: 'Email sign-in method has been added to your account.',
        color: 'green',
        icon: <IconCheck size={16} />,
      });
      setShowLinkForm(false);
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      console.error('Failed to link email credential:', err);
      setError(sanitizeErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleLinkEmail = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setError('');

    // Validate
    const emailErr = validateEmail(email);
    const passwordErr = validatePassword(password);
    const confirmErr = validateConfirmPassword(confirmPassword);
    setEmailError(emailErr);
    setPasswordError(passwordErr);
    setConfirmPasswordError(confirmErr);

    if (emailErr || passwordErr || confirmErr) return;

    // CSRF protection: Show confirmation before sensitive action
    setShowConfirmation(true);
  };

  const handleCancel = (): void => {
    setShowLinkForm(false);
    setShowConfirmation(false);
    setShowGoogleConfirmation(false);
    setError('');
    setPassword('');
    setConfirmPassword('');
    setEmailError('');
    setPasswordError('');
    setConfirmPasswordError('');
  };

  // Link Google account for email/password users
  const handleLinkGoogle = async (): Promise<void> => {
    setLinkingGoogle(true);
    setShowGoogleConfirmation(false);
    setError('');
    try {
      await linkGoogleAccount();
      notifications.show({
        title: 'Success!',
        message: 'Google sign-in has been added to your account.',
        color: 'green',
        icon: <IconCheck size={16} />,
      });
    } catch (err) {
      console.error('Failed to link Google account:', err);
      setError(sanitizeErrorMessage(err));
    } finally {
      setLinkingGoogle(false);
    }
  };

  return (
    <section className="sc-card" aria-labelledby="signin-methods-title" style={{ padding: 20 }}>
      <h2 id="signin-methods-title" style={{ margin: 0, fontSize: 16, lineHeight: '24px', fontWeight: 600, color: 'var(--ink)' }}>
        Sign-in methods
      </h2>
      <Text fz={13} lh="20px" c="dimmed" mt={2} mb="md">
        How you sign in to Sidecar
      </Text>

      {/* Current Providers */}
      <Stack gap="sm">
        {/* Google Provider */}
        {hasGoogleProvider && (
          <Group justify="space-between" wrap="nowrap" gap="sm">
            <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
              <IconBrandGoogle size={18} color="var(--ink-muted)" />
              <div>
                <Text size="sm" fw={500}>Google</Text>
                <Text size="xs" c="dimmed" style={{ overflowWrap: 'anywhere' }}>{currentUser?.email}</Text>
              </div>
            </Group>
            <span className="sc-badge sc-badge-success">Connected</span>
          </Group>
        )}

        {/* Email Provider */}
        {hasEmailProvider && (
          <Group justify="space-between" wrap="nowrap" gap="sm">
            <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
              <IconMail size={18} color="var(--ink-muted)" />
              <div>
                <Text size="sm" fw={500}>Email & Password</Text>
                <Text size="xs" c="dimmed" style={{ overflowWrap: 'anywhere' }}>{currentUser?.email}</Text>
              </div>
            </Group>
            <span className="sc-badge sc-badge-success">Connected</span>
          </Group>
        )}
      </Stack>

      {/* Add Email/Password Option - Only show for Google users without email provider */}
      {hasGoogleProvider && !hasEmailProvider && (
        <>
          <Divider my="md" />

          {!showLinkForm ? (
            <Button
              variant="default"
              leftSection={<IconPlus size={16} />}
              onClick={() => setShowLinkForm(true)}
              fullWidth={isMobile}
            >
              Add email and password sign-in
            </Button>
          ) : showConfirmation ? (
            /* CSRF Protection: Confirmation step before sensitive action */
            <Stack gap="md">
              <Alert icon={<IconAlertCircle size={16} />} color="gray" variant="light">
                <Text size="sm" fw={500} mb="xs">Confirm Action</Text>
                <Text size="sm">
                  Are you sure you want to add email/password sign-in to your account?
                  You will be able to sign in with either Google or email/password.
                </Text>
              </Alert>
              <Group justify="flex-end">
                <Button variant="subtle" onClick={() => setShowConfirmation(false)} disabled={loading}>
                  Cancel
                </Button>
                <Button onClick={performLinkEmail} loading={loading}>
                  Yes, Add Sign-in Method
                </Button>
              </Group>
            </Stack>
          ) : (
            <form onSubmit={handleLinkEmail}>
              <Stack gap="md">
                <Text size="sm" fw={500}>
                  Add an alternative sign-in method
                </Text>
                <Text size="xs" c="dimmed">
                  This allows you to sign in with either Google or email/password
                </Text>

                {error && (
                  <Alert icon={<IconAlertCircle size={16} />} color="red" variant="light">
                    {error}
                  </Alert>
                )}

                <TextInput
                  label="Email"
                  placeholder="your@email.com"
                  leftSection={<IconMail size={16} />}
                  value={email}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                    setEmail(e.target.value);
                    setEmailError('');
                  }}
                  error={emailError}
                  required
                  disabled={loading}
                />

                <div>
                  <PasswordInput
                    label="Password"
                    placeholder="Create a password"
                    description="At least 8 characters"
                    leftSection={<IconLock size={16} />}
                    value={password}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                      setPassword(e.target.value);
                      setPasswordError('');
                    }}
                    error={passwordError}
                    required
                    disabled={loading}
                  />
                  {password && (
                    <Progress
                      value={passwordStrength}
                      color={getPasswordStrengthColor(passwordStrength)}
                      size="xs"
                      mt="xs"
                    />
                  )}
                </div>

                <PasswordInput
                  label="Confirm Password"
                  placeholder="Confirm your password"
                  leftSection={<IconLock size={16} />}
                  value={confirmPassword}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                    setConfirmPassword(e.target.value);
                    setConfirmPasswordError('');
                  }}
                  error={confirmPasswordError}
                  required
                  disabled={loading}
                />

                <Group justify="flex-end" mt="sm">
                  <Button
                    variant="subtle"
                    onClick={handleCancel}
                    disabled={loading}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    loading={loading}
                  >
                    Add Sign-in Method
                  </Button>
                </Group>
              </Stack>
            </form>
          )}
        </>
      )}

      {/* Add Google Option - Only show for email users without Google provider */}
      {hasEmailProvider && !hasGoogleProvider && (
        <>
          <Divider my="md" />

          {error && (
            <Alert icon={<IconAlertCircle size={16} />} color="red" variant="light" mb="md">
              {error}
            </Alert>
          )}

          {showGoogleConfirmation ? (
            <Stack gap="md">
              <Alert icon={<IconAlertCircle size={16} />} color="gray" variant="light">
                <Text size="sm" fw={500} mb="xs">Confirm Action</Text>
                <Text size="sm">
                  Are you sure you want to link your Google account?
                  You will be able to sign in with either Google or email/password.
                </Text>
              </Alert>
              <Group justify="flex-end">
                <Button variant="subtle" onClick={() => setShowGoogleConfirmation(false)} disabled={linkingGoogle}>
                  Cancel
                </Button>
                <Button onClick={handleLinkGoogle} loading={linkingGoogle} leftSection={<IconBrandGoogle size={16} />}>
                  Yes, Link Google
                </Button>
              </Group>
            </Stack>
          ) : (
            <Button
              variant="default"
              leftSection={<IconBrandGoogle size={16} />}
              onClick={() => setShowGoogleConfirmation(true)}
              fullWidth={isMobile}
              loading={linkingGoogle}
            >
              Link Google Account
            </Button>
          )}
        </>
      )}

      {/* Info for users with both providers */}
      {hasGoogleProvider && hasEmailProvider && (
        <>
          <Divider my="md" />
          <Alert color="gray" variant="light" icon={<IconCheck size={16} />}>
            <Text size="sm">
              You have multiple sign-in methods enabled. You can use either Google or your email/password to sign in.
            </Text>
          </Alert>
        </>
      )}
    </section>
  );
};

export default AccountLinkingSection;
