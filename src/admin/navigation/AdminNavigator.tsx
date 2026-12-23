import React from 'react';
import { createStackNavigator } from '@react-navigation/stack';
import type { AdminStackParamList } from '../types/admin';
import AdminDashboardScreen from '../screens/AdminDashboardScreen';
import AdminUsersScreen from '../screens/AdminUsersScreen';
import AdminRolesScreen from '../screens/AdminRolesScreen';
import AdminUserFormScreen from '../screens/AdminUserFormScreen';
import AdminChaptersScreen from '../screens/AdminChaptersScreen';
import AdminEventsScreen from '../screens/AdminEventsScreen';
import AdminEventAttendanceListScreen from '../screens/AdminEventAttendanceListScreen';
import AdminEventFormScreen from '../screens/AdminEventFormScreen';
import AdminEventAttendanceScreen from '../screens/AdminEventAttendanceScreen';
import AdminReferralsScreen from '../screens/AdminReferralsScreen';
import AdminB2BMeetingsScreen from '../screens/AdminB2BMeetingsScreen';
import AdminAdsScreen from '../screens/AdminAdsScreen';
import AdminAdFormScreen from '../screens/AdminAdFormScreen';
import AdminAsksScreen from '../screens/AdminAsksScreen';
import AdminNotificationsScreen from '../screens/AdminNotificationsScreen';
import AdminBusinessConfigScreen from '../screens/AdminBusinessConfigScreen';
import AdminTransactionScreen from '../screens/AdminTransactionScreen';
import AdminTransactionFormScreen from '../screens/AdminTransactionFormScreen';
import AdminUserDetailsScreen from '../screens/AdminUserDetailsScreen';
import AdminCategoryRequestsScreen from '../screens/AdminCategoryRequestsScreen';
import AdminReportsScreen from '../screens/AdminReportsScreen';
import AdminCreateMediaScreen from '../screens/AdminCreateMediaScreen';
import AdminWalletScreen from '../screens/AdminWalletScreen';
import AdminGameScreen from '../screens/AdminGameScreen';

const Stack = createStackNavigator<AdminStackParamList>();

export const AdminNavigator: React.FC = () => (
  <Stack.Navigator screenOptions={{ headerShown: false }}>
    <Stack.Screen name="AdminDashboard" component={AdminDashboardScreen} />
    <Stack.Screen name="AdminUsers" component={AdminUsersScreen} />
    <Stack.Screen name="AdminUserDetails" component={AdminUserDetailsScreen} />
    <Stack.Screen name="AdminRoles" component={AdminRolesScreen} />
    <Stack.Screen name="AdminUserForm" component={AdminUserFormScreen} />
    <Stack.Screen name="AdminChapters" component={AdminChaptersScreen} />
    <Stack.Screen name="AdminEvents" component={AdminEventsScreen} />
    <Stack.Screen name="AdminEventAttendanceList" component={AdminEventAttendanceListScreen} />
    <Stack.Screen name="AdminEventForm" component={AdminEventFormScreen} />
    <Stack.Screen name="AdminEventAttendance" component={AdminEventAttendanceScreen} />
    <Stack.Screen name="AdminReferrals" component={AdminReferralsScreen} />
    <Stack.Screen name="AdminB2BMeetings" component={AdminB2BMeetingsScreen} />
    <Stack.Screen name="AdminTransactions" component={AdminTransactionScreen} />
    <Stack.Screen name="AdminTransactionForm" component={AdminTransactionFormScreen} />
    <Stack.Screen name="AdminAds" component={AdminAdsScreen} />
    <Stack.Screen name="AdminAdForm" component={AdminAdFormScreen} />
    <Stack.Screen name="AdminAsks" component={AdminAsksScreen} />
    <Stack.Screen name="AdminBusinessConfig" component={AdminBusinessConfigScreen} />
    <Stack.Screen name="AdminCategoryRequests" component={AdminCategoryRequestsScreen} />
    <Stack.Screen name="AdminReports" component={AdminReportsScreen} />
    <Stack.Screen name="AdminNotifications" component={AdminNotificationsScreen} />
    <Stack.Screen name="AdminCreateMedia" component={AdminCreateMediaScreen} />
    <Stack.Screen name="AdminWallet" component={AdminWalletScreen} />
    <Stack.Screen name="AdminGame" component={AdminGameScreen} />
  </Stack.Navigator>
);
