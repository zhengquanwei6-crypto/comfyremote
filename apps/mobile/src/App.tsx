import {
  DarkTheme,
  NavigationContainer,
  type Theme as NavTheme,
} from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import * as React from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AnimatedTabBar } from './components/AnimatedTabBar';
import { ForceUpdateModal } from './components/ForceUpdateModal';
import { SplashScreen } from './components/SplashScreen';
import { Toaster } from './components/Toaster';
import { useAuthStore } from './lib/stores/auth-store';
import type {
  AuthStackParamList,
  RootStackParamList,
  RootTabParamList,
} from './navigation';
import { AccountCenterScreen } from './screens/AccountCenterScreen';
import { AdminScreen } from './screens/AdminScreen';
import { AiCenterScreen } from './screens/AiCenterScreen';
import { BillingScreen } from './screens/BillingScreen';
import { CanvasComposerScreen } from './screens/CanvasComposerScreen';
import { CustomNodesScreen } from './screens/CustomNodesScreen';
import { InviteFriendsScreen } from './screens/InviteFriendsScreen';
import { JobDetailScreen } from './screens/JobDetailScreen';
import { JobListScreen } from './screens/JobListScreen';
import { LoginScreen } from './screens/LoginScreen';
import { MessageCenterScreen } from './screens/MessageCenterScreen';
import { OutputGalleryScreen } from './screens/OutputGalleryScreen';
import { RegisterScreen } from './screens/RegisterScreen';
import { ResourceCenterScreen } from './screens/ResourceCenterScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { TeamCenterScreen } from './screens/TeamCenterScreen';
import { UploadWorkflowScreen } from './screens/UploadWorkflowScreen';
import { WorkflowDetailScreen } from './screens/WorkflowDetailScreen';
import { WorkflowListScreen } from './screens/WorkflowListScreen';
import { colors } from './theme';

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
const AuthStack = createNativeStackNavigator<AuthStackParamList>();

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
      tabBar={(props) => <AnimatedTabBar {...props} />}
      screenOptions={{ headerShown: false }}
    >
      <Tab.Screen name="Workflows" component={WorkflowListScreen} />
      <Tab.Screen name="Jobs" component={JobListScreen} />
      <Tab.Screen name="Gallery" component={OutputGalleryScreen} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
}

function AuthShell() {
  return (
    <AuthStack.Navigator
      screenOptions={{
        headerShown: true,
        headerStyle: styles.header,
        headerTitleStyle: styles.headerTitle,
        headerTintColor: colors.foreground,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <AuthStack.Screen
        name="Login"
        component={LoginScreen}
        options={{ headerShown: false }}
      />
      <AuthStack.Screen
        name="Register"
        component={RegisterScreen}
        options={{ title: '注册账号' }}
      />
    </AuthStack.Navigator>
  );
}

function AppShell() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const hydrating = useAuthStore((s) => s.hydrating);
  const hydrate = useAuthStore((s) => s.hydrate);
  const [splashDone, setSplashDone] = React.useState(false);

  React.useEffect(() => {
    hydrate();
  }, [hydrate]);

  if (hydrating || !splashDone) {
    return <SplashScreen onFinish={() => setSplashDone(true)} />;
  }

  if (!accessToken) {
    return <AuthShell />;
  }

  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: true,
        headerStyle: styles.header,
        headerTitleStyle: styles.headerTitle,
        headerTintColor: colors.foreground,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen
        name="Tabs"
        component={Tabs}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="WorkflowDetail"
        component={WorkflowDetailScreen}
        options={{ title: '工作流详情' }}
      />
      <Stack.Screen
        name="JobDetail"
        component={JobDetailScreen}
        options={{ title: '任务详情' }}
      />
      <Stack.Screen
        name="UploadWorkflow"
        component={UploadWorkflowScreen}
        options={{ title: '导入工作流' }}
      />
      <Stack.Screen
        name="CanvasComposer"
        component={CanvasComposerScreen}
        options={{ title: '创建画布工作流' }}
      />
      <Stack.Screen
        name="CustomNodes"
        component={CustomNodesScreen}
        options={{ title: '自定义节点申请' }}
      />
      <Stack.Screen
        name="Admin"
        component={AdminScreen}
        options={{ title: '管理后台' }}
      />
      <Stack.Screen
        name="AccountCenter"
        component={AccountCenterScreen}
        options={{ title: '账户中心' }}
      />
      <Stack.Screen
        name="ResourceCenter"
        component={ResourceCenterScreen}
        options={{ title: '资源中心' }}
      />
      <Stack.Screen
        name="TeamCenter"
        component={TeamCenterScreen}
        options={{ title: '成员与权限' }}
      />
      <Stack.Screen
        name="MessageCenter"
        component={MessageCenterScreen}
        options={{ title: '消息中心' }}
      />
      <Stack.Screen
        name="Billing"
        component={BillingScreen}
        options={{ title: '套餐状态' }}
      />
      <Stack.Screen
        name="AiCenter"
        component={AiCenterScreen}
        options={{ title: 'AI 能力中心' }}
      />
      <Stack.Screen
        name="InviteFriends"
        component={InviteFriendsScreen}
        options={{ title: '邀请好友' }}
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
            <ForceUpdateModal />
            <AppShell />
            <StatusBar style="light" />
            <Toaster />
          </NavigationContainer>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  header: {
    backgroundColor: colors.background,
  },
  headerTitle: {
    color: colors.foreground,
    fontSize: 17,
    fontWeight: '700',
  },
});
