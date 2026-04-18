import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';

import App from './src/App';

// registerRootComponent wires App into both the Expo Go runtime and the
// native entry point produced by `expo prebuild`.
registerRootComponent(App);
