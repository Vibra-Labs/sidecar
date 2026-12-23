export interface PasswordStrengthLevel {
  label: 'Weak' | 'Fair' | 'Good' | 'Strong';
  color: string;
}

// Password strength score from 0 to 100, shown as a meter on the signup form
export const calculatePasswordStrength = (password: string): number => {
  let strength = 0;
  if (password.length >= 8) strength += 25;
  if (password.length >= 12) strength += 10;
  if (/[a-z]/.test(password)) strength += 15;
  if (/[A-Z]/.test(password)) strength += 20;
  if (/[0-9]/.test(password)) strength += 15;
  if (/[^a-zA-Z0-9]/.test(password)) strength += 15;
  return Math.min(100, strength);
};

// Label and token color for a strength score
export const getPasswordStrengthLevel = (strength: number): PasswordStrengthLevel => {
  if (strength < 30) return { label: 'Weak', color: 'var(--danger)' };
  if (strength < 60) return { label: 'Fair', color: 'var(--warning)' };
  if (strength < 80) return { label: 'Good', color: 'var(--accent)' };
  return { label: 'Strong', color: 'var(--success)' };
};
