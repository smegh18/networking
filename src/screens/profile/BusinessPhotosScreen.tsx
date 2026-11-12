import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Image, TouchableOpacity, Dimensions, Alert } from 'react-native';
import { useTranslation } from 'react-i18next';
import { StackScreenProps } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { ref, update } from 'firebase/database';
import { rtdb } from '../../../firebase.config';
import { uploadBusinessPhoto, uploadBusinessDocument } from '../../services/firebase/storage';
import { ScreenWrapper } from '../../components/layout/ScreenWrapper';
import { Header } from '../../components/layout/Header';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { useAuthStore } from '../../stores/authStore';
import { colors, typography, spacing, borderRadius, layout, shadows } from '../../theme';
import type { ProfileStackParamList } from '../../types';

type Props = StackScreenProps<ProfileStackParamList, 'BusinessPhotos'>;

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const IMAGE_MARGIN = spacing.sm;
const IMAGES_PER_ROW = 5;
const IMAGE_SIZE = (SCREEN_WIDTH - layout.screenPadding * 2 - IMAGE_MARGIN * (IMAGES_PER_ROW - 1)) / IMAGES_PER_ROW;

const MAX_PHOTOS = 8;

const BusinessPhotosScreen: React.FC<Props> = ({ navigation }) => {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const [uploadingType, setUploadingType] = React.useState<'businessPhotos' | 'gstCertificates' | null>(null);

  const photos = useMemo(() => user?.businessPhotos ?? [], [user?.businessPhotos]);
  const gstCerts = useMemo(() => user?.gstCertificates ?? [], [user?.gstCertificates]);

  const updateField = async (field: 'businessPhotos' | 'gstCertificates', nextArray: string[]) => {
    if (!user?.uid) return;
    await update(ref(rtdb, `users/${user.uid}`), {
      [field]: nextArray,
      updatedAt: new Date().toISOString(),
    });
    if (user) {
      setUser({ ...user, [field]: nextArray });
    }
  };

  const handleAddPhoto = async (type: 'businessPhotos' | 'gstCertificates') => {
    try {
      if (type === 'gstCertificates') {
        const result = await DocumentPicker.getDocumentAsync({
          type: ['image/*', 'application/pdf'],
          copyToCacheDirectory: true,
        });

        if (!result.canceled && result.assets && result.assets.length > 0 && user?.uid) {
          setUploadingType(type);
          const asset = result.assets[0];
          const currentArray = gstCerts;
          const index = currentArray.length;
          
          let extension = 'jpg';
          if (asset.mimeType === 'application/pdf' || asset.name.toLowerCase().endsWith('.pdf')) {
            extension = 'pdf';
          } else if (asset.name.match(/\.(png|jpeg|jpg|gif)$/i)) {
            extension = asset.name.split('.').pop() || 'jpg';
          }
          
          const downloadUrl = await uploadBusinessDocument(user.uid, asset.uri, index, extension);
          const nextArray = [...currentArray, downloadUrl];
          await updateField(type, nextArray);
        }
      } else {
        const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permissionResult.granted) {
          Alert.alert(t('common.error'), t('photos.permissionDenied', 'Permission to access gallery is required.'));
          return;
        }

        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          allowsEditing: true,
          quality: 0.8,
        });

        if (!result.canceled && result.assets && result.assets.length > 0 && user?.uid) {
          setUploadingType(type);
          const asset = result.assets[0];
          const currentArray = photos;
          const index = currentArray.length;
          
          const downloadUrl = await uploadBusinessPhoto(user.uid, asset.uri, index);
          const nextArray = [...currentArray, downloadUrl];
          await updateField(type, nextArray);
        }
      }
    } catch (error) {
      Alert.alert(t('common.error'), t('photos.uploadFailed', 'Failed to upload image.'));
    } finally {
      setUploadingType(null);
    }
  };

  const handleDeletePhoto = (type: 'businessPhotos' | 'gstCertificates', index: number) => {
    Alert.alert(
      t('photos.deletePhoto', 'Delete Photo'),
      t('photos.deleteConfirm', 'Are you sure you want to delete this photo?'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            const currentArray = type === 'businessPhotos' ? photos : gstCerts;
            const nextArray = currentArray.filter((_, i) => i !== index);
            try {
              await updateField(type, nextArray);
            } catch {
              Alert.alert(t('common.error'), t('photos.deleteFailed', 'Failed to delete photo'));
            }
          },
        },
      ],
    );
  };

  if (!user) {
    return (
      <ScreenWrapper uniformLayout>
        <Header title={t('profile.uploads', 'Uploads')} onBack={() => navigation.goBack()} />
        <Text style={styles.emptyText}>{t('profile.noProfileData', 'No profile data found')}</Text>
      </ScreenWrapper>
    );
  }

  return (
    <ScreenWrapper uniformLayout>
      <Header title={t('profile.uploads', 'Uploads')} onBack={() => navigation.goBack()} />

      <Text style={styles.sectionTitle}>{t('profile.businessPhotos')}</Text>

      <Text style={styles.subtitle}>
        {t('photos.subtitle', { defaultValue: '{{count}} of {{max}} uploaded', count: photos.length, max: MAX_PHOTOS })}
      </Text>

      {photos.length > 0 ? (
        <View style={styles.grid}>
          {photos.map((photo, index) => (
            <View key={`photo-${index}`} style={styles.photoContainer}>
              <Image source={{ uri: photo }} style={styles.photo} resizeMode="cover" />
              <TouchableOpacity style={styles.deleteButton} onPress={() => handleDeletePhoto('businessPhotos', index)}>
                <Ionicons name="close-circle" size={20} color={colors.error} />
              </TouchableOpacity>
            </View>
          ))}

          {photos.length < MAX_PHOTOS ? (
            <TouchableOpacity style={styles.addPhotoCell} onPress={() => handleAddPhoto('businessPhotos')}>
              <Ionicons name="add-outline" size={24} color={colors.textTertiary} />
              <Text style={styles.addPhotoText}>{t('photos.add', 'Add')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : (
        <EmptyState
          icon="images-outline"
          title={t('photos.noPhotos', 'No Photos')}
          message={t('photos.noPhotosMessage', 'Upload your business photos here.')}
          actionLabel={t('photos.addFirst', 'Add Photo')}
          onAction={() => handleAddPhoto('businessPhotos')}
        />
      )}

      {photos.length > 0 && photos.length < MAX_PHOTOS ? (
        <Button
          title={t('photos.addPhoto', 'Add Photo')}
          onPress={() => handleAddPhoto('businessPhotos')}
          icon="camera-outline"
          fullWidth
          style={styles.addButton}
          loading={uploadingType === 'businessPhotos'}
          disabled={!!uploadingType}
        />
      ) : null}

      <View style={styles.divider} />

      <Text style={styles.sectionTitle}>{t('profile.businessDocuments', 'Business Documents')}</Text>
      <Text style={styles.subtitle}>
        {t('photos.subtitle', { defaultValue: '{{count}} of {{max}} uploaded', count: gstCerts.length, max: MAX_PHOTOS })}
      </Text>

      {gstCerts.length > 0 ? (
        <View style={styles.grid}>
          {gstCerts.map((cert, index) => {
            const isPdf = cert.toLowerCase().includes('.pdf');
            return (
              <View key={`cert-${index}`} style={styles.photoContainer}>
                {isPdf ? (
                  <View style={[styles.photo, { justifyContent: 'center', alignItems: 'center' }]}>
                    <Ionicons name="document-text" size={32} color={colors.textSecondary} />
                    <Text style={{ ...typography.caption, color: colors.textSecondary, marginTop: 4 }}>PDF</Text>
                  </View>
                ) : (
                  <Image source={{ uri: cert }} style={styles.photo} resizeMode="cover" />
                )}
                <TouchableOpacity style={styles.deleteButton} onPress={() => handleDeletePhoto('gstCertificates', index)}>
                  <Ionicons name="close-circle" size={20} color={colors.error} />
                </TouchableOpacity>
              </View>
            );
          })}

          {gstCerts.length < MAX_PHOTOS ? (
            <TouchableOpacity style={styles.addPhotoCell} onPress={() => handleAddPhoto('gstCertificates')}>
              <Ionicons name="add-outline" size={24} color={colors.textTertiary} />
              <Text style={styles.addPhotoText}>{t('photos.add', 'Add')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : (
        <EmptyState
          icon="document-text-outline"
          title={t('photos.noCertificates', 'No Documents')}
          message={t('photos.noCertificatesMessage', 'Upload your business documents here.')}
          actionLabel={t('photos.addFirstCertificate', 'Add Document')}
          onAction={() => handleAddPhoto('gstCertificates')}
        />
      )}

      {gstCerts.length > 0 && gstCerts.length < MAX_PHOTOS ? (
        <Button
          title={t('photos.addCertificate', 'Add Document')}
          onPress={() => handleAddPhoto('gstCertificates')}
          icon="camera-outline"
          fullWidth
          style={styles.addButton}
          loading={uploadingType === 'gstCertificates'}
          disabled={!!uploadingType}
        />
      ) : null}


    </ScreenWrapper>
  );
};

export default BusinessPhotosScreen;

const styles = StyleSheet.create({
  emptyText: {
    ...typography.body,
    color: colors.textTertiary,
    textAlign: 'center',
    marginTop: spacing['2xl'],
  },
  sectionTitle: {
    ...typography.h4,
    color: colors.text,
    marginBottom: spacing.xs,
  },
  subtitle: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    marginBottom: spacing['2xl'],
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderLight,
    marginVertical: spacing.xl,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: IMAGE_MARGIN,
  },
  photoContainer: {
    width: IMAGE_SIZE,
    height: IMAGE_SIZE,
    borderRadius: borderRadius.lg,
    overflow: 'hidden',
    position: 'relative',
  },
  photo: {
    width: '100%',
    height: '100%',
    backgroundColor: colors.surfaceVariant,
  },
  deleteButton: {
    position: 'absolute',
    top: spacing.xs,
    right: spacing.xs,
    backgroundColor: colors.surface,
    borderRadius: borderRadius.full,
    padding: 2,
    ...shadows.sm,
  },
  addPhotoCell: {
    width: IMAGE_SIZE,
    height: IMAGE_SIZE,
    borderRadius: borderRadius.lg,
    borderWidth: 2,
    borderColor: colors.border,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceVariant,
  },
  addPhotoText: {
    ...typography.caption,
    color: colors.textTertiary,
    marginTop: spacing.xs,
  },
  addButton: {
    marginTop: spacing['2xl'],
    marginBottom: spacing['3xl'],
  },
});
