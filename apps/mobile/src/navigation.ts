import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps } from '@react-navigation/native';

/**
 * Shape of the navigation stack. `RootStackParamList` is the
 * authenticated stack (everything behind the auth gate); the `Auth`
 * stack lives above it at the app shell level and hosts only the Login
 * screen. Tabs live inside RootStackParamList via nested navigators.
 */
export type AuthStackParamList = {
  Login: undefined;
  Register: undefined;
};

export type RootTabParamList = {
  Workflows: undefined;
  Jobs: undefined;
  Gallery: undefined;
  Settings: undefined;
};

export type RootStackParamList = {
  Tabs: undefined;
  WorkflowDetail: { workflowId: string; fromJobId?: string };
  JobDetail: { jobId: string };
  UploadWorkflow: undefined;
  Admin: undefined;
  AccountCenter: undefined;
  ResourceCenter: undefined;
  TeamCenter: undefined;
  CanvasComposer: undefined;
  CustomNodes: undefined;
  MessageCenter: undefined;
  Billing: undefined;
  AiCenter: undefined;
  InviteFriends: undefined;
};

export type TabsScreenProps<T extends keyof RootTabParamList> =
  CompositeScreenProps<
    BottomTabScreenProps<RootTabParamList, T>,
    NativeStackScreenProps<RootStackParamList>
  >;

export type StackScreenProps<T extends keyof RootStackParamList> =
  NativeStackScreenProps<RootStackParamList, T>;

export type AuthScreenProps<T extends keyof AuthStackParamList> =
  NativeStackScreenProps<AuthStackParamList, T>;
