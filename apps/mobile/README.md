# ComfyRemote Mobile (Android)

Expo / React Native client for ComfyRemote. Mirrors the Web app's core
flows: login, workflow list, parameter form (with image uploads),
real-time job progress via WebSocket, cancel, resubmit, and a
full-screen output viewer with save-to-album.

## Architecture

- **UI**: plain React Native + `StyleSheet` (no CSS-in-JS toolchain).
  Design tokens live in `src/theme.ts`.
- **State**: [Zustand](https://github.com/pmndrs/zustand) for auth and
  toast state; [TanStack Query](https://tanstack.com/query) for all
  server state.
- **Contract**: types come from the workspace package
  `@comfyremote/shared` — same as the API and Web clients.
- **Nav**: `@react-navigation/native` (stack + bottom tabs), gated on
  the presence of an access token in the auth store.

```
src/
├── App.tsx              # Auth gate + navigation
├── navigation.ts        # Param-list types
├── theme.ts             # Colors, spacing, typography
├── lib/
│   ├── config.ts        # Resolves API URL from Expo `extra`
│   ├── api-client.ts    # apiFetch + putBinary
│   ├── ws-client.ts     # WebSocket wrapper
│   ├── format.ts        # formatDateTime / formatRelativeTime
│   └── stores/
│       ├── auth-store.ts    # Persisted via AsyncStorage
│       └── toast-store.ts
├── components/          # Button / Card / Progress / AssetThumb / ...
└── screens/             # Login / Workflow* / Job*
```

## Pointing the app at your API

The app reads `API_BASE_URL` and `API_WS_URL` from Expo's `extra`
config (populated by `app.config.ts` from environment variables).

Defaults assume an Android emulator running on the same host as the API
(`10.0.2.2` is the emulator's alias for the host's `localhost`). For
real hardware you need the **LAN IP** of the machine running the API.

### For Expo Go on a real phone (same Wi-Fi)

```powershell
# PowerShell — find your LAN IP
(Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.InterfaceAlias -notmatch 'Loopback|vEthernet' }).IPAddress
# e.g. 192.168.1.42

# Then set the env vars before starting the dev server:
$env:API_BASE_URL = "http://192.168.1.42:4000/api/v1"
$env:API_WS_URL   = "ws://192.168.1.42:4000/ws"
pnpm --filter @comfyremote/mobile run start
```

### For the Android emulator

The default `http://10.0.2.2:4000/api/v1` already works — just run
`pnpm --filter @comfyremote/mobile run start`.

## Running

### 1) Expo Go (fastest, no Android SDK required)

1. Install the **Expo Go** app from the Play Store on your phone.
2. Make sure the phone and the dev machine are on the **same Wi-Fi**.
3. In the repo root:
   ```bash
   pnpm --filter @comfyremote/shared run build
   pnpm --filter @comfyremote/mobile run start
   ```
4. Scan the QR from Expo CLI with the Expo Go app. The app will boot on
   your phone with hot reload.

### 2) EAS Build (produces a real APK)

Requires a free Expo account. Uses Expo's cloud builders so no local
Android SDK / JDK is needed.

```bash
pnpm dlx eas-cli login
pnpm dlx eas-cli build -p android --profile preview --local=false
```

Download the APK from the link printed by the CLI and sideload onto any
Android device.

### 3) Local Android build (requires JDK 17 + Android Studio)

Install [Android Studio](https://developer.android.com/studio) with:
- Android SDK 34
- Build-Tools 34.0.0
- NDK (Side by side) — only if EAS flags it

Then:

```bash
pnpm --filter @comfyremote/mobile run prebuild   # generates android/ and ios/ folders
pnpm --filter @comfyremote/mobile run android    # launches gradlew assembleDebug + installs
```

## Dev login

Default credentials inside `LoginScreen.tsx` point at the API seed
user (`demo@example.com` / `demopass123`). Change them or log out from
the Workflows tab header.

## Known limitations / roadmap

- Background uploads aren't supported — closing the app mid-upload will
  cancel the job submission.
- Asset thumbnails are loaded from presigned S3 URLs which eventually
  expire; TanStack Query's default stale time (15 s) refreshes them
  before that matters in normal navigation patterns.
- The fullscreen viewer supports swipe navigation and save-to-album but
  not pinch-to-zoom yet — add `react-native-gesture-handler` + a zoom
  component if you need it.
