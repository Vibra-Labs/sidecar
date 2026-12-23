import confetti, { ConfettiOptions } from 'canvas-confetti';
import { notifications } from '@mantine/notifications';
import { IconSparkles, IconRocket, TablerIconsProps } from '@tabler/icons-react';

/**
 * Celebrations Utility
 * Confetti animations and enhanced toasts for first-time milestones
 */

type IconComponent = (props: TablerIconsProps) => JSX.Element;

interface CelebrationToastOptions {
  title: string;
  message: string;
  icon?: IconComponent;
  color?: string;
  autoClose?: number;
}

/**
 * Fire confetti animation
 */
const fireConfetti = (options: ConfettiOptions = {}): void => {
  const defaults: ConfettiOptions = {
    particleCount: 100,
    spread: 70,
    origin: { y: 0.6 }
  };

  confetti({
    ...defaults,
    ...options
  });
};

/**
 * Confetti Patterns
 */
const patterns = {
  // Standard celebration burst
  burst: (): void => {
    fireConfetti({
      particleCount: 100,
      spread: 70,
      origin: { y: 0.6 }
    });
  },

  // Side cannons
  sideCannons: (): void => {
    const end = Date.now() + 1000;

    const colors = ['#c2410c', '#f97316', '#fdba74'];

    (function frame(): void {
      confetti({
        particleCount: 2,
        angle: 60,
        spread: 55,
        origin: { x: 0 },
        colors: colors
      });
      confetti({
        particleCount: 2,
        angle: 120,
        spread: 55,
        origin: { x: 1 },
        colors: colors
      });

      if (Date.now() < end) {
        requestAnimationFrame(frame);
      }
    })();
  },
};

/**
 * Show enhanced success toast with celebration
 */
const showCelebrationToast = ({
  title,
  message,
  icon: Icon = IconSparkles,
  color = 'violet',
  autoClose = 5000
}: CelebrationToastOptions): void => {
  notifications.show({
    title,
    message,
    icon: <Icon size={20} />,
    color,
    autoClose,
    // Design tokens switch with light/dark mode (theme/sidecar.css)
    styles: {
      root: {
        backgroundColor: 'var(--surface)',
        borderLeft: '4px solid var(--accent)',
      },
      title: {
        color: 'var(--ink)',
        fontWeight: 600,
      },
      description: {
        color: 'var(--ink-muted)',
      },
      icon: {
        backgroundColor: 'var(--accent-soft)',
        color: 'var(--accent-ink)',
      },
    },
  });
};

const FIRST_POST_MESSAGE = 'Amazing start! Keep this momentum going - consistency is key to success!';

/**
 * Celebrate first post scheduled
 */
export const celebrateFirstPost = (): void => {
  patterns.burst();
  showCelebrationToast({
    title: '🎉 First Post Scheduled!',
    message: FIRST_POST_MESSAGE,
    icon: IconRocket,
    color: 'violet'
  });
};

/**
 * Celebrate first account connected
 */
export const celebrateFirstAccount = (): void => {
  patterns.sideCannons();
  showCelebrationToast({
    title: '🎊 Account Connected!',
    message: "You're all set up! Ready to start scheduling posts.",
    icon: IconSparkles,
    color: 'blue'
  });
};

/**
 * Get a random motivational message
 */
export const getMotivationalMessage = (): string => {
  const messages = [
    'Great job! Keep the momentum going - your audience is waiting!',
    'Fantastic! You\'re building something amazing, one post at a time.',
    'Well done! Consistency wins - keep showing up for your audience!',
    'Awesome work! Every post brings you closer to your goals.',
    'You\'re on fire! Keep creating and inspiring your community!',
    'Excellent! Your dedication is paying off - keep it up!',
    'Brilliant! You\'re making progress every single day.',
    'Outstanding! Keep this energy going - you\'re doing great!'
  ];

  return messages[Math.floor(Math.random() * messages.length)];
};

/**
 * Get first post message
 */
export const getFirstPostMessage = (): string => FIRST_POST_MESSAGE;
