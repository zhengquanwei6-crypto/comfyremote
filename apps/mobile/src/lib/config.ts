import Constants from 'expo-constants';

interface Extra {
  apiBaseUrl?: string;
  apiWsUrl?: string;
}

/**
 * Resolves the API base URL and WebSocket URL from Expo's `extra` config
 * (populated by `app.config.ts`). Runtime consumers should import from
 * this module instead of reading `process.env` directly — Expo strips
 * `process.env.*` at build time except for `EXPO_PUBLIC_*` entries.
 */
function readExtra(): Extra {
  const expoConfig = (Constants.expoConfig ?? Constants.manifest2?.extra) as
    | { extra?: Extra }
    | Extra
    | null
    | undefined;
  if (!expoConfig) return {};
  if ('extra' in (expoConfig as { extra?: Extra })) {
    return (expoConfig as { extra?: Extra }).extra ?? {};
  }
  return expoConfig as Extra;
}

const extra = readExtra();

/**
 * When the app is running under Expo Go / a dev client, Expo injects the
 * dev server's host (e.g. `192.168.1.7:8081`) via `hostUri`. Assuming the
 * API is on the same machine as Metro, we can auto-derive a LAN-reachable
 * base URL from it — this is the single most common cause of the "works
 * on emulator but not on my phone" problem so we prefer it over the
 * 10.0.2.2 emulator default.
 */
function deriveFromDevServer(): { base: string; ws: string } | null {
  const hostUri =
    (Constants.expoConfig as { hostUri?: string } | null)?.hostUri ??
    (Constants as unknown as { expoGoConfig?: { debuggerHost?: string } })
      .expoGoConfig?.debuggerHost ??
    (Constants as unknown as { manifest?: { debuggerHost?: string } })
      .manifest?.debuggerHost;
  if (!hostUri) return null;
  const host = hostUri.split(':')[0];
  if (!host || host === 'localhost' || host === '127.0.0.1') return null;
  return {
    base: `http://${host}:4000/api/v1`,
    ws: `ws://${host}:4000/ws`,
  };
}

const derived = deriveFromDevServer();

export const API_BASE_URL: string =
  extra.apiBaseUrl ?? derived?.base ?? 'http://10.0.2.2:4000/api/v1';

export const API_WS_URL: string =
  extra.apiWsUrl ?? derived?.ws ?? 'ws://10.0.2.2:4000/ws';
