import React from 'react';
import { useTranslation } from 'react-i18next';
import { StackScreenProps } from '@react-navigation/stack';
import { ScreenWrapper } from '../../components/layout/ScreenWrapper';
import { Header } from '../../components/layout/Header';
import { WalletPanel } from '../../components/wallet/WalletPanel';
import { useWallet } from '../../hooks/useWallet';
import type { MoreStackParamList } from '../../types';

const WalletScreen: React.FC<StackScreenProps<MoreStackParamList, 'Wallet'>> = ({ navigation }) => {
  const { t } = useTranslation();
  const wallet = useWallet();
  return (
    <ScreenWrapper uniformLayout>
      <Header title={t('wallet.title', 'Wallet')} onBack={() => navigation.goBack()} />
      <WalletPanel wallet={wallet} />
    </ScreenWrapper>
  );
};

export default WalletScreen;
