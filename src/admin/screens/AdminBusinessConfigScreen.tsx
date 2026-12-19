import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert, ScrollView } from 'react-native';
import { StackScreenProps } from '@react-navigation/stack';
import { AdminLayout } from '../components/layout/AdminLayout';
import { AdminDropdownField } from '../components/ui/AdminFormField';
import { AdminChipsInput } from '../components/ui/AdminChipsInput';
import { ADMIN_LAYOUT } from '../constants/layout';
import { colors, typography, spacing, borderRadius } from '../../theme';
import { getBusinessConfigAdmin, updateBusinessConfigAdmin } from '../services/adminFirestore';
import type { AdminStackParamList } from '../types/admin';
import type { BusinessConfig } from '../../types';
import { Ionicons } from '@expo/vector-icons';
import { downloadExcelSpreadsheet, type ExcelColumn } from '../../utils/excelExport';

type Props = StackScreenProps<AdminStackParamList, 'AdminBusinessConfig'>;

const AdminBusinessConfigScreen: React.FC<Props> = ({ navigation }) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [categories, setCategories] = useState<string[]>([]);
  const [popularTags, setPopularTags] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [servicesByCategory, setServicesByCategory] = useState<Record<string, string[]>>({});
  const [tagsByCategory, setTagsByCategory] = useState<Record<string, string[]>>({});

  const currentServices = servicesByCategory[selectedCategory] || [];
  const currentTags = tagsByCategory[selectedCategory] || [];

  useEffect(() => {
    if (categories.length === 0) {
      setSelectedCategory('');
      return;
    }
    if (!selectedCategory || !categories.includes(selectedCategory)) {
      setSelectedCategory(categories[0]);
    }
  }, [categories, selectedCategory]);

  useEffect(() => {
    const load = async () => {
      try {
        const config = await getBusinessConfigAdmin();
        setCategories(config.businessCategories || []);
        setPopularTags(config.popularTags || []);
        setServicesByCategory(config.servicesByCategory || {});
        setTagsByCategory(config.tagsByCategory || {});
        const first = (config.businessCategories || [])[0] || '';
        setSelectedCategory(first);
      } catch {
        Alert.alert('Error', 'Failed to load business config.');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const handleServicesChange = (newServices: string[]) => {
    if (!selectedCategory) return;
    setServicesByCategory((prev) => ({
      ...prev,
      [selectedCategory]: newServices,
    }));
  };

  const handleTagsChange = (newTags: string[]) => {
    if (!selectedCategory) return;
    setTagsByCategory((prev) => ({
      ...prev,
      [selectedCategory]: newTags,
    }));
  };

  const handleSave = async () => {
    if (categories.length === 0) {
      Alert.alert('Error', 'Add at least one business category.');
      return;
    }

    const nextServicesByCategory: Record<string, string[]> = {};
    const nextTagsByCategory: Record<string, string[]> = {};
    categories.forEach((category) => {
      nextServicesByCategory[category] = servicesByCategory[category] || [];
      nextTagsByCategory[category] = tagsByCategory[category] || [];
    });

    const payload: BusinessConfig = {
      businessCategories: categories,
      popularTags: popularTags,
      servicesByCategory: nextServicesByCategory,
      tagsByCategory: nextTagsByCategory,
    };

    setSaving(true);
    try {
      await updateBusinessConfigAdmin(payload);
      Alert.alert('Success', 'Business config updated.');
    } catch {
      Alert.alert('Error', 'Failed to save business config.');
    } finally {
      setSaving(false);
    }
  };

  const categoryOptions = categories.map((category) => ({ key: category, label: category }));

  // One row per cluster + category (a cluster with no categories still gets a row); exports what is on screen.
  const handleExportExcel = async () => {
    type Row = { cluster: string; category: string; tags: string };
    const rows: Row[] = categories.flatMap((cluster) => {
      const tags = (tagsByCategory[cluster] || []).join(', ');
      const list = servicesByCategory[cluster] || [];
      return list.length ? list.map((category) => ({ cluster, category, tags })) : [{ cluster, category: '', tags }];
    });
    const columns: ExcelColumn<Row>[] = [
      { header: 'Business Cluster', key: 'cluster', getValue: (r) => r.cluster },
      { header: 'Category', key: 'category', getValue: (r) => r.category },
      { header: 'Cluster Tags', key: 'tags', getValue: (r) => r.tags },
    ];
    await downloadExcelSpreadsheet({
      filename: `BBCN_Business_Categories_${new Date().toISOString().slice(0, 10)}.xls`,
      sheetName: 'Business Categories',
      title: 'BBCN Brahmin Business Connect - Business Clusters & Categories',
      columns,
      data: rows,
    });
  };

  return (
    <AdminLayout
      title="Business Categories"
      activeScreen="AdminBusinessConfig"
      showBackButton
      onBack={() => navigation.goBack()}
    >
      <ScrollView style={styles.container}>
        <View style={styles.headerRow}>
          <Text style={[styles.hint, { flex: 1, marginBottom: 0 }]}>
            Manage business clusters and their categories used across the app.
          </Text>
          <TouchableOpacity
            style={styles.exportButton}
            onPress={handleExportExcel}
            disabled={loading || categories.length === 0}
            accessibilityRole="button"
          >
            <Ionicons name="download-outline" size={16} color="#FFFFFF" />
            <Text style={styles.exportButtonText}>Export Excel</Text>
          </TouchableOpacity>
        </View>

        <AdminChipsInput
          label="Business Clusters"
          values={categories}
          onChange={setCategories}
          placeholder="Type cluster name and press Enter to add"
        />

        <View style={styles.divider} />

        <AdminDropdownField
          label="Categories"
          value={selectedCategory}
          options={categoryOptions}
          onSelect={(value) => setSelectedCategory(value)}
          placeholder="Select business cluster to manage categories"
        />

        {selectedCategory && (
          <>
            <AdminChipsInput
              label={`Categories for "${selectedCategory}"`}
              values={currentServices}
              onChange={handleServicesChange}
              placeholder="Type category and press Enter to add"
            />
          </>
        )}

        <TouchableOpacity style={[styles.saveButton, saving && styles.saveButtonDisabled]} onPress={handleSave} disabled={saving || loading}>
          <Text style={styles.saveButtonText}>{saving ? 'Saving...' : 'Save Categories'}</Text>
        </TouchableOpacity>
      </ScrollView>
    </AdminLayout>
  );
};

export default AdminBusinessConfigScreen;

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  hint: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    marginBottom: ADMIN_LAYOUT.elementGap,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: ADMIN_LAYOUT.elementGap,
    flexWrap: 'wrap',
  },
  exportButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.success,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: borderRadius.md,
  },
  exportButtonText: {
    ...typography.captionMedium,
    color: '#FFFFFF',
    fontWeight: '600',
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderLight,
    marginVertical: ADMIN_LAYOUT.elementGap,
  },
  saveButton: {
    marginTop: ADMIN_LAYOUT.sectionGap,
    backgroundColor: colors.primary,
    borderRadius: borderRadius.md,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  saveButtonDisabled: {
    opacity: 0.7,
  },
  saveButtonText: {
    ...typography.bodyMedium,
    color: colors.textInverse,
  },
});
