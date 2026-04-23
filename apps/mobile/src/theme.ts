/**
 * Central design tokens for the mobile app. Keeping the palette and
 * spacing scale in one file lets us mirror the Web app's look & feel
 * without pulling in Tailwind / CSS-in-JS toolchains that don't fit
 * React Native.
 */
export const colors = {
  background: '#07111f',
  card: '#0e1a2d',
  cardAlt: '#13233b',
  border: '#1f3352',
  borderStrong: '#33527d',
  foreground: '#f8fbff',
  muted: '#91a4c2',
  mutedStrong: '#d6e4ff',
  primary: '#5b7cff',
  primaryForeground: '#ffffff',
  destructive: '#ff5d67',
  destructiveBg: 'rgba(239, 68, 68, 0.12)',
  success: '#18c37e',
  successBg: 'rgba(16, 185, 129, 0.12)',
  warning: '#ffb648',
  warningBg: 'rgba(245, 158, 11, 0.12)',
  overlay: 'rgba(3, 8, 17, 0.9)',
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
