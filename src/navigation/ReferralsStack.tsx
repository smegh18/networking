import React from 'react';
import { createStackNavigator } from '@react-navigation/stack';
import ReferralStatusScreen from '../screens/dashboard/ReferralStatusScreen';
import GiveDirectReferralScreen from '../screens/dashboard/GiveDirectReferralScreen';

type ReferralsStackParamList = {
  ReferralStatus: undefined;
  GiveDirectReferral: undefined;
};

const Stack = createStackNavigator<ReferralsStackParamList>();

export const ReferralsStack: React.FC = () => {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        cardStyle: { backgroundColor: '#F8FAFC' },
      }}
    >
      <Stack.Screen name="ReferralStatus" component={ReferralStatusScreen} />
      <Stack.Screen name="GiveDirectReferral" component={GiveDirectReferralScreen} />
    </Stack.Navigator>
  );
};
