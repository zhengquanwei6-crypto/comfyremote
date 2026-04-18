import type { ExpoConfig, ConfigContext } from 'expo/config';

/**
 * Dynamic expo config. Pulls `API_BASE_URL` / `API_WS_URL` from the env so
 * the same binary can target localhost (during dev) or a tunnel / LAN IP
 * on real hardware.
 *
 * IMPORTANT: we only inject these keys when the env var is actually set.
 * If we hard-coded a fallback (like `10.0.2.2`, the Android emulator's
 * host alias) it would always win over the runtime auto-derivation in
 * `src/lib/config.ts`, leaving real phones talking to an unreachable
 * address. With `undefined` entries omitted here, the client code falls
 * back to Expo's `Constants.expoConfig.hostUri` (i.e. the Metro LAN
 * host) and hits the API on the same machine that's serving the bundle.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const extra: Record<string, unknown> = { ...(config.extra ?? {}) };
  if (process.env.API_BASE_URL) {
    extra.apiBaseUrl = process.env.API_BASE_URL;
  }
  if (process.env.API_WS_URL) {
    extra.apiWsUrl = process.env.API_WS_URL;
  }
  return {
    ...(config as ExpoConfig),
    extra,
  };
};
