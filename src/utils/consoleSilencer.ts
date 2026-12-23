// Silence noisy console output in production while keeping critical errors visible.
type SilencedMethod = 'log' | 'info' | 'debug' | 'warn' | 'trace' | 'group' | 'groupCollapsed' | 'groupEnd' | 'table';

const noop = (): void => {};

if (process.env.NODE_ENV === 'production') {
  const methods: SilencedMethod[] = [
    'log',
    'info',
    'debug',
    'warn',
    'trace',
    'group',
    'groupCollapsed',
    'groupEnd',
    'table',
  ];
  methods.forEach((method) => {
    try {
      // eslint-disable-next-line no-console
      console[method] = noop;
    } catch {
      // Ignore environments that prevent reassignment
    }
  });
}

// Side-effect module; the empty export makes it a module under isolatedModules.
export {};
