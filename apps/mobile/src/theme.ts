/**
 * Central design tokens for the mobile app. Keeping the palette and
 * spacing scale in one file lets us mirror the Web app's look & feel
 * without pulling in Tailwind / CSS-in-JS toolchains that don't fit
 * React Native.
 */
export const colors = {
  background: '#0b0b0e',
  card: '#14141a',
  cardAlt: '#1c1c24',
  border: '#26262f',
  borderStrong: '#3a3a45',
  foreground: '#f5f5f7',
  muted: '#a1a1aa',
  mutedStrong: '#d4d4d8',
  primary: '#6366f1',
  primaryForeground: '#ffffff',
  destructive: '#ef4444',
  destructiveBg: 'rgba(239, 68, 68, 0.12)',
  success: '#10b981',
  successBg: 'rgba(16, 185, 129, 0.12)',
  warning: '#f59e0b',
  warningBg: 'rgba(245, 158, 11, 0.12)',
  overlay: 'rgba(0, 0, 0, 0.85)',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 6,
  md: 10,
  lg: 14,
  full: 9999,
} as const;

export const typography = {
  h1: { fontSize: 24, fontWeight: '700' as const },
  h2: { fontSize: 20, fontWeight: '600' as const },
  h3: { fontSize: 16, fontWeight: '600' as const },
  body: { fontSize: 14, fontWeight: '400' as const },
  small: { fontSize: 12, fontWeight: '400' as const },
  mono: {
    fontSize: 12,
    fontFamily: 'Courier',
  },
};
