import React from 'react';
import { Modal, View, Image, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { Ad } from '../../types';

interface Props {
  ad: Ad | null;
  onPress: (ad: Ad) => void;
  onClose: () => void;
}

export const FullScreenAd: React.FC<Props> = ({ ad, onPress, onClose }) => (
  <Modal visible={!!ad} transparent animationType="fade" onRequestClose={onClose}>
    <SafeAreaView style={styles.backdrop}>
      {ad ? (
        <TouchableOpacity
          style={styles.imageWrap}
          activeOpacity={0.9}
          onPress={() => onPress(ad)}
          accessibilityRole="link"
          accessibilityLabel={ad.title || 'Advertisement'}
        >
          <Image source={{ uri: ad.imageURL }} style={styles.image} resizeMode="contain" />
          {/* 'Full Screen Ad' is the form's fallback title, not text the admin wrote. */}
          {ad.title && ad.title !== 'Full Screen Ad' ? <Text style={styles.title}>{ad.title}</Text> : null}
          {ad.description ? <Text style={styles.description}>{ad.description}</Text> : null}
        </TouchableOpacity>
      ) : null}
      <View style={styles.closeWrap}>
        <TouchableOpacity
          style={styles.close}
          onPress={onClose}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Close ad"
        >
          <Ionicons name="close" size={24} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  </Modal>
);

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.9)' },
  imageWrap: { flex: 1, padding: 16 },
  image: { width: '100%', flex: 1 },
  title: { color: '#FFFFFF', fontSize: 20, fontWeight: '700', textAlign: 'center', marginTop: 16 },
  description: { color: 'rgba(255,255,255,0.85)', fontSize: 15, textAlign: 'center', marginTop: 8, marginBottom: 8 },
  closeWrap: { position: 'absolute', top: 0, right: 0, left: 0, alignItems: 'flex-end' },
  close: {
    marginTop: 48,
    marginRight: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
