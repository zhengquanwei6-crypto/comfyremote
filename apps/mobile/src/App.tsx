import {
  DarkTheme,
  NavigationContainer,
  type Theme as NavTheme,
} from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import * as React from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Toaster } from './components/Toaster';
import { useAuthStore } from './lib/stores/auth-store';
import { JobDetailScreen } from './screens/JobDetailScreen';
import { JobListScreen } from './screens/JobListScreen';
import { LoginScreen } from './screens/LoginScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { UploadWorkflowScreen } from './screens/UploadWorkflowScreen';
import { WorkflowDetailScreen } from './screens/WorkflowDetailScreen';
import { WorkflowListScreen } from './screens/WorkflowListScreen';
import { colors } from './theme';
import type { RootStackParamList, RootTabParamList } from './navigation';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
    mutations: { retry: 0 },
  },
});

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<RootTabParamList>();

const navTheme: NavTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.background,
    card: colors.card,
    border: colors.border,
    primary: colors.primary,
    text: colors.foreground,
    notification: colors.primary,
  },
};

function Tabs() {
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
          marginTop: Platform.OS === 'android' ? 0 : -2,
        },
        tabBarStyle: {
          backgroundColor: colors.card,
          borderTopColor: colors.border,
          borderTopWidth: StyleSheet.hairlineWidth,
          height: Platform.OS === 'android' ? 60 : undefined,
          paddingTop: 6,
        },
      }}
    >
      <Tab.Screen
        name="Workflows"
        component={WorkflowListScreen}
        options={{
          title: '工作流',
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons
              name={focused ? 'apps' : 'apps-outline'}
              size={size ?? 22}
              color={color}
            />
          ),
        }}
      />
      <Tab.Screen
        name="Jobs"
        component={JobListScreen}
        options={{
          title: '任务',
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons
              name={focused ? 'list' : 'list-outline'}
              size={size ?? 22}
              color={color}
            />
          ),
        }}
      />
    </Tab.Navigator>
  );
}

function AppShell() {
  // Observe auth state to swap between the login screen and the
  // authenticated stack. Hydration runs once on app start; until it
  // finishes we show a blank splash to avoid flashing the login form
  // only to immediately navigate away.
  const accessToken = useAuthStore((s) => s.accessToken);
  const hydrating = useAuthStore((s) => s.hydrating);
  const hydrate = useAuthStore((s) => s.hydrate);

  React.useEffect(() => {
    hydrate();
  }, [hydrate]);

  if (hydrating) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.background,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <ActivityIndicator color={colors.muted} />
      </View>
    );
  }

  if (!accessToken) {
    return <LoginScreen />;
  }

  return (
    <Stack.Navigator screenOptions={{ headerShown: true }}>
      <Stack.Screen
        name="Tabs"
        component={Tabs}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="WorkflowDetail"
        component={WorkflowDetailScreen}
        options={{ title: '提交任务' }}
      />
      <Stack.Screen
        name="JobDetail"
        component={JobDetailScreen}
        options={{ title: '任务详情' }}
      />
      <Stack.Screen
        name="UploadWorkflow"
        component={UploadWorkflowScreen}
        options={{ title: '上传工作流' }}
      />
      <Stack.Screen
        name="Settings"
        component={SettingsScreen}
        options={{ title: '设置' }}
      />
    </Stack.Navigator>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <NavigationContainer theme={navTheme}>
            <AppShell />
            <StatusBar style="light" />
            <Toaster />
          </NavigationContainer>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
