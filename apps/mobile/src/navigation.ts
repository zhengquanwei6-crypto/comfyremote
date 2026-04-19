import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps } from '@react-navigation/native';

/**
 * Shape of the navigation stack. `RootStackParamList` is the
 * authenticated stack (everything behind the auth gate); the `Auth`
 * stack lives above it at the app shell level and hosts only the Login
 * screen. Tabs live inside RootStackParamList via nested navigators.
 */
export type RootTabParamList = {
  Workflows: undefined;
  Jobs: undefined;
};

export type RootStackParamList = {
  Tabs: undefined;
  WorkflowDetail: { workflowId: string; fromJobId?: string };
  JobDetail: { jobId: string };
  UploadWorkflow: undefined;
  Settings: undefined;
};

export type TabsScreenProps<T extends keyof RootTabParamList> =
  CompositeScreenProps<
    BottomTabScreenProps<RootTabParamList, T>,
    NativeStackScreenProps<RootStackParamList>
  >;

export type StackScreenProps<T extends keyof RootStackParamList> =
  NativeStackScreenProps<RootStackParamList, T>;
