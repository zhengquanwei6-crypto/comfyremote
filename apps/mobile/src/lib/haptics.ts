import * as Haptics from 'expo-haptics';

/**
 * Thin, fire-and-forget wrapper around expo-haptics. Keeps call sites
 * free of try/catch noise — haptics are a best-effort UX sugar and
 * should never break a flow if the device denies them (web, emulator,
 * or older hardware without a taptic engine).
 */
export const haptics = {
  /** Subtle tick for taps on neutral controls (button press, tab switch). */
  selection: () => {
    Haptics.selectionAsync().catch(() => {});
  },
  /** Light tap for positive confirmations (picker open, toggle on). */
  light: () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  },
  /** Medium thump for meaningful actions (submit, save). */
  medium: () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  },
  /** Strong thump for destructive or high-stakes actions. */
  heavy: () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
  },
  /** Success chime — job finished, file saved. */
  success: () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  },
  /** Warning chime — validation failure, missing input. */
  warning: () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  },
  /** Error chime — job failed, upload rejected. */
  error: () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
  },
};
