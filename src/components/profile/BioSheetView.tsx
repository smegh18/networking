import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Share,
  Platform,
  Modal,
  Alert,
  KeyboardAvoidingView,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ref, update } from 'firebase/database';
import { rtdb } from '../../../firebase.config';
import { useAuthStore } from '../../stores/authStore';
import { colors, typography, spacing, borderRadius, shadows } from '../../theme';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { TextInput } from '../ui/TextInput';
import { shareToWhatsApp, openWhatsAppShare } from '../../utils/helpers';
import type { User, BioSheet, BioSheetGains, BioSheetTops } from '../../types';

interface BioSheetViewProps {
  user: User;
  onEditBioSheet?: () => void;
  isCurrentUser?: boolean;
}

type BioModalTab = 'personal' | 'gains' | 'tops' | 'drivers';

export const BioSheetView: React.FC<BioSheetViewProps> = ({
  user,
  onEditBioSheet,
  isCurrentUser = false,
}) => {
  const bio = user.bioSheet || {};
  const gains = bio.gains || {};
  const tops = bio.tops || {};

  // In-place interactive editor state
  const [modalVisible, setModalVisible] = useState(false);
  const [activeTab, setActiveTab] = useState<BioModalTab>('personal');
  const [isSaving, setIsSaving] = useState(false);

  // Form field states
  const [aboutMe, setAboutMe] = useState('');
  const [yearsInBusiness, setYearsInBusiness] = useState('');
  const [previousJobs, setPreviousJobs] = useState('');
  const [cityOfResidence, setCityOfResidence] = useState('');
  const [yearsInCity, setYearsInCity] = useState('');
  const [spouseName, setSpouseName] = useState('');
  const [children, setChildren] = useState('');
  const [pets, setPets] = useState('');
  const [hobbies, setHobbies] = useState('');
  const [burningDesire, setBurningDesire] = useState('');
  const [secretToSuccess, setSecretToSuccess] = useState('');
  const [unknownFact, setUnknownFact] = useState('');
  const [gainsGoals, setGainsGoals] = useState('');
  const [gainsAccomplishments, setGainsAccomplishments] = useState('');
  const [gainsInterests, setGainsInterests] = useState('');
  const [gainsNetworks, setGainsNetworks] = useState('');
  const [gainsSkills, setGainsSkills] = useState('');
  const [topsIdealReferral, setTopsIdealReferral] = useState('');
  const [topsTopProduct, setTopsTopProduct] = useState('');
  const [topsGoldenGoose, setTopsGoldenGoose] = useState('');

  // Sync state whenever user.bioSheet updates
  useEffect(() => {
    const b = user.bioSheet || {};
    setAboutMe(b.aboutMe || '');
    setYearsInBusiness(b.yearsInBusiness || '');
    setPreviousJobs(b.previousJobs || '');
    setCityOfResidence(b.cityOfResidence || user.location?.city || '');
    setYearsInCity(b.yearsInCity || '');
    setSpouseName(b.spouseName || '');
    setChildren(b.children || '');
    setPets(b.pets || '');
    setHobbies(b.hobbies || '');
    setBurningDesire(b.burningDesire || '');
    setSecretToSuccess(b.secretToSuccess || '');
    setUnknownFact(b.unknownFact || '');
    setGainsGoals(b.gains?.goals || '');
    setGainsAccomplishments(b.gains?.accomplishments || '');
    setGainsInterests(b.gains?.interests || '');
    setGainsNetworks(b.gains?.networks || '');
    setGainsSkills(b.gains?.skills || '');
    setTopsIdealReferral(b.tops?.idealReferral || '');
    setTopsTopProduct(b.tops?.topProduct || '');
    setTopsGoldenGoose(b.tops?.goldenGoose || '');
  }, [user.bioSheet, user.location?.city]);

  const handleOpenModal = () => {
    const b = user.bioSheet || {};
    setAboutMe(b.aboutMe || '');
    setYearsInBusiness(b.yearsInBusiness || '');
    setPreviousJobs(b.previousJobs || '');
    setCityOfResidence(b.cityOfResidence || user.location?.city || '');
    setYearsInCity(b.yearsInCity || '');
    setSpouseName(b.spouseName || '');
    setChildren(b.children || '');
    setPets(b.pets || '');
    setHobbies(b.hobbies || '');
    setBurningDesire(b.burningDesire || '');
    setSecretToSuccess(b.secretToSuccess || '');
    setUnknownFact(b.unknownFact || '');
    setGainsGoals(b.gains?.goals || '');
    setGainsAccomplishments(b.gains?.accomplishments || '');
    setGainsInterests(b.gains?.interests || '');
    setGainsNetworks(b.gains?.networks || '');
    setGainsSkills(b.gains?.skills || '');
    setTopsIdealReferral(b.tops?.idealReferral || '');
    setTopsTopProduct(b.tops?.topProduct || '');
    setTopsGoldenGoose(b.tops?.goldenGoose || '');
    setActiveTab('personal');
    setModalVisible(true);
  };

  const handleSaveBio = async () => {
    if (!user?.uid) {
      Alert.alert('Error', 'Unable to identify user profile.');
      return;
    }
    setIsSaving(true);
    try {
      const now = new Date().toISOString();
      const cleanBio: BioSheet = {
        aboutMe: (aboutMe || '').trim(),
        yearsInBusiness: (yearsInBusiness || '').trim(),
        previousJobs: (previousJobs || '').trim(),
        spouseName: (spouseName || '').trim(),
        children: (children || '').trim(),
        pets: (pets || '').trim(),
        hobbies: (hobbies || '').trim(),
        cityOfResidence: (cityOfResidence || '').trim(),
        yearsInCity: (yearsInCity || '').trim(),
        burningDesire: (burningDesire || '').trim(),
        secretToSuccess: (secretToSuccess || '').trim(),
        unknownFact: (unknownFact || '').trim(),
        gains: {
          goals: (gainsGoals || '').trim(),
          accomplishments: (gainsAccomplishments || '').trim(),
          interests: (gainsInterests || '').trim(),
          networks: (gainsNetworks || '').trim(),
          skills: (gainsSkills || '').trim(),
        },
        tops: {
          idealReferral: (topsIdealReferral || '').trim(),
          topProduct: (topsTopProduct || '').trim(),
          goldenGoose: (topsGoldenGoose || '').trim(),
        },
        updatedAt: now,
      };

      await update(ref(rtdb, `users/${user.uid}`), {
        bioSheet: cleanBio,
        updatedAt: now,
      });

      const currentAuthUser = useAuthStore.getState().user;
      if (currentAuthUser && currentAuthUser.uid === user.uid) {
        useAuthStore.getState().setUser({
          ...currentAuthUser,
          bioSheet: cleanBio,
          updatedAt: now,
        });
      }

      setModalVisible(false);
      Alert.alert('Success', 'Member Bio Sheet saved successfully!');
    } catch (err) {
      console.error('Failed to submit bio sheet:', err);
      Alert.alert('Error', 'Failed to save Member Bio Sheet. Please check your network connection.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleShareBioSheet = async () => {
    const text = `*BBCN Member Bio Sheet - ${user.name}*
Business: ${user.businessName} (${user.businessCategory || 'Member'})
Phone: ${user.phone}

*Professional & Personal Background*
• Years in Business: ${bio.yearsInBusiness || '-'}
• Previous Jobs: ${bio.previousJobs || '-'}
• Residence: ${bio.cityOfResidence || user.location?.city || '-'} (${bio.yearsInCity || '-'} years)
• Hobbies: ${bio.hobbies || '-'}
• Key to Success: ${bio.secretToSuccess || '-'}
• Burning Desire: ${bio.burningDesire || '-'}

*GAINS Profile*
• Goals: ${gains.goals || '-'}
• Accomplishments: ${gains.accomplishments || '-'}
• Interests: ${gains.interests || '-'}
• Networks: ${gains.networks || '-'}
• Skills: ${gains.skills || '-'}

*TOPS (Referral Triggers)*
• Ideal Referral: ${tops.idealReferral || '-'}
• Top Product/Service: ${tops.topProduct || '-'}
• Golden Goose: ${tops.goldenGoose || '-'}

Shared via Brahmin Business Connect (BBCN)`;

    await openWhatsAppShare(text);
  };

  const renderSectionHeader = (title: string, icon: keyof typeof Ionicons.glyphMap, color: string = colors.primary) => (
    <View style={styles.sectionHeaderRow}>
      <View style={[styles.sectionIconWrap, { backgroundColor: color + '15' }]}>
        <Ionicons name={icon} size={18} color={color} />
      </View>
      <Text style={styles.sectionTitle}>{title}</Text>
    </View>
  );

  const renderInfoRow = (label: string, value?: string, icon?: keyof typeof Ionicons.glyphMap) => {
    if (!value) return null;
    return (
      <View style={styles.infoRow}>
        <View style={styles.labelWrap}>
          {icon && <Ionicons name={icon} size={14} color={colors.textTertiary} style={{ marginRight: 4 }} />}
          <Text style={styles.infoLabel}>{label}:</Text>
        </View>
        <Text style={styles.infoValue}>{value}</Text>
      </View>
    );
  };

  const hasAnyData =
    bio.aboutMe ||
    bio.yearsInBusiness ||
    bio.previousJobs ||
    bio.burningDesire ||
    bio.secretToSuccess ||
    bio.unknownFact ||
    gains.goals ||
    tops.idealReferral;

  return (
    <View style={styles.container}>
      {/* Top Banner & Quick Share */}
      <View style={styles.topActionsRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Member Bio Sheet</Text>
          <Text style={styles.headerSubtitle}>
            B-2-B meeting preparation, personal profile & referral triggers
          </Text>
        </View>
        <View style={styles.buttonGroup}>
          <TouchableOpacity
            style={styles.whatsAppButton}
            onPress={handleShareBioSheet}
            activeOpacity={0.7}
          >
            <Ionicons name="logo-whatsapp" size={16} color="#FFFFFF" />
            <Text style={styles.whatsAppButtonText}>Share</Text>
          </TouchableOpacity>
          {isCurrentUser && (
            <TouchableOpacity
              style={styles.editButton}
              onPress={handleOpenModal}
              activeOpacity={0.7}
            >
              <Ionicons name="create-outline" size={16} color={colors.primary} />
              <Text style={styles.editButtonText}>Edit Bio Sheet</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {!hasAnyData ? (
        <Card style={styles.emptyCard}>
          <Ionicons name="document-text-outline" size={42} color={colors.textTertiary} />
          <Text style={styles.emptyTitle}>Bio Sheet Not Filled Yet</Text>
          <Text style={styles.emptySubtitle}>
            {isCurrentUser
              ? 'Complete your Bio Sheet to help fellow members understand your business, GAINS and ideal referrals.'
              : `${user.name} has not filled out their Bio Sheet yet.`}
          </Text>
          {isCurrentUser && (
            <Button
              title="Fill Bio Sheet"
              onPress={handleOpenModal}
              size="sm"
              icon="create-outline"
              style={{ marginTop: spacing.md }}
            />
          )}
        </Card>
      ) : (
        <>
          {/* About Me / Executive Summary */}
          {bio.aboutMe ? (
            <Card style={styles.card}>
              {renderSectionHeader('About Me', 'person-circle-outline')}
              <Text style={styles.bodyText}>{bio.aboutMe}</Text>
            </Card>
          ) : null}

          {/* Background Card */}
          <Card style={styles.card}>
            {renderSectionHeader('Professional & Personal Background', 'briefcase-outline')}
            {renderInfoRow('Years in Business', bio.yearsInBusiness, 'time-outline')}
            {renderInfoRow('Previous Types of Jobs', bio.previousJobs, 'newspaper-outline')}
            {renderInfoRow('City of Residence', bio.cityOfResidence || user.location?.city, 'home-outline')}
            {renderInfoRow('Years in City', bio.yearsInCity, 'calendar-outline')}
            {renderInfoRow('Spouse / Partner', bio.spouseName, 'heart-outline')}
            {renderInfoRow('Children', bio.children, 'people-outline')}
            {renderInfoRow('Pets', bio.pets, 'paw-outline')}
            {renderInfoRow('Hobbies & Interests', bio.hobbies, 'football-outline')}
          </Card>

          {/* Key Insights / Burning Desire */}
          <Card style={styles.card}>
            {renderSectionHeader('Core Drivers & Philosophy', 'flame-outline', '#EA580C')}
            {bio.burningDesire ? (
              <View style={styles.insightBox}>
                <Text style={styles.insightTitle}>🔥 Burning Desire</Text>
                <Text style={styles.insightText}>{bio.burningDesire}</Text>
              </View>
            ) : null}
            {bio.secretToSuccess ? (
              <View style={[styles.insightBox, { backgroundColor: '#F0FDF4', borderColor: '#BBF7D0' }]}>
                <Text style={[styles.insightTitle, { color: '#15803D' }]}>🔑 Key to Success</Text>
                <Text style={styles.insightText}>{bio.secretToSuccess}</Text>
              </View>
            ) : null}
            {bio.unknownFact ? (
              <View style={[styles.insightBox, { backgroundColor: '#F5F3FF', borderColor: '#DDD6FE' }]}>
                <Text style={[styles.insightTitle, { color: '#6D28D9' }]}>💡 Something No One Knows About Me</Text>
                <Text style={styles.insightText}>{bio.unknownFact}</Text>
              </View>
            ) : null}
          </Card>

          {/* GAINS Profile */}
          <Card style={styles.card}>
            {renderSectionHeader('GAINS Profile', 'trending-up-outline', '#2563EB')}
            <View style={styles.gainsGrid}>
              <View style={styles.gainItem}>
                <Text style={styles.gainLetter}>G</Text>
                <View style={styles.gainContent}>
                  <Text style={styles.gainLabel}>Goals</Text>
                  <Text style={styles.gainValue}>{gains.goals || 'Not specified'}</Text>
                </View>
              </View>
              <View style={styles.gainItem}>
                <Text style={styles.gainLetter}>A</Text>
                <View style={styles.gainContent}>
                  <Text style={styles.gainLabel}>Accomplishments</Text>
                  <Text style={styles.gainValue}>{gains.accomplishments || 'Not specified'}</Text>
                </View>
              </View>
              <View style={styles.gainItem}>
                <Text style={styles.gainLetter}>I</Text>
                <View style={styles.gainContent}>
                  <Text style={styles.gainLabel}>Interests</Text>
                  <Text style={styles.gainValue}>{gains.interests || 'Not specified'}</Text>
                </View>
              </View>
              <View style={styles.gainItem}>
                <Text style={styles.gainLetter}>N</Text>
                <View style={styles.gainContent}>
                  <Text style={styles.gainLabel}>Networks</Text>
                  <Text style={styles.gainValue}>{gains.networks || 'Not specified'}</Text>
                </View>
              </View>
              <View style={styles.gainItem}>
                <Text style={styles.gainLetter}>S</Text>
                <View style={styles.gainContent}>
                  <Text style={styles.gainLabel}>Skills</Text>
                  <Text style={styles.gainValue}>{gains.skills || 'Not specified'}</Text>
                </View>
              </View>
            </View>
          </Card>

          {/* TOPS Profile */}
          <Card style={styles.card}>
            {renderSectionHeader('TOPS Profile (Target Referrals)', 'locate-outline', '#059669')}
            <View style={styles.topItem}>
              <View style={styles.topHeader}>
                <Ionicons name="sparkles" size={16} color="#059669" />
                <Text style={styles.topTitle}>Ideal Referral / Client</Text>
              </View>
              <Text style={styles.topBody}>{tops.idealReferral || 'Not specified'}</Text>
            </View>
            <View style={styles.topItem}>
              <View style={styles.topHeader}>
                <Ionicons name="cube" size={16} color="#059669" />
                <Text style={styles.topTitle}>Top Product or Service</Text>
              </View>
              <Text style={styles.topBody}>{tops.topProduct || 'Not specified'}</Text>
            </View>
            <View style={styles.topItem}>
              <View style={styles.topHeader}>
                <Ionicons name="trophy" size={16} color="#D97706" />
                <Text style={[styles.topTitle, { color: '#B45309' }]}>Golden Goose (Best Referral Partner)</Text>
              </View>
              <Text style={styles.topBody}>{tops.goldenGoose || 'Not specified'}</Text>
            </View>
          </Card>
        </>
      )}

      {/* DEDICATED IN-PLACE BIO SHEET EDIT MODAL */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modalCard}>
            {/* Modal Header */}
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Member Bio Sheet</Text>
                <Text style={styles.modalSubtitle}>B-2-B profile, GAINS & referral targets</Text>
              </View>
              <TouchableOpacity
                onPress={() => setModalVisible(false)}
                style={styles.modalCloseBtn}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={24} color="#666666" />
              </TouchableOpacity>
            </View>

            {/* Segmented Filter Tabs */}
            <View style={styles.tabBar}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabBarContent}>
                <TouchableOpacity
                  style={[styles.tabItem, activeTab === 'personal' && styles.tabItemActive]}
                  onPress={() => setActiveTab('personal')}
                >
                  <Ionicons name="person-outline" size={14} color={activeTab === 'personal' ? '#FFFFFF' : colors.textSecondary} />
                  <Text style={[styles.tabText, activeTab === 'personal' && styles.tabTextActive]}>Background</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.tabItem, activeTab === 'gains' && styles.tabItemActive]}
                  onPress={() => setActiveTab('gains')}
                >
                  <Ionicons name="trending-up-outline" size={14} color={activeTab === 'gains' ? '#FFFFFF' : colors.textSecondary} />
                  <Text style={[styles.tabText, activeTab === 'gains' && styles.tabTextActive]}>GAINS Profile</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.tabItem, activeTab === 'tops' && styles.tabItemActive]}
                  onPress={() => setActiveTab('tops')}
                >
                  <Ionicons name="locate-outline" size={14} color={activeTab === 'tops' ? '#FFFFFF' : colors.textSecondary} />
                  <Text style={[styles.tabText, activeTab === 'tops' && styles.tabTextActive]}>TOPS Referrals</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.tabItem, activeTab === 'drivers' && styles.tabItemActive]}
                  onPress={() => setActiveTab('drivers')}
                >
                  <Ionicons name="flame-outline" size={14} color={activeTab === 'drivers' ? '#FFFFFF' : colors.textSecondary} />
                  <Text style={[styles.tabText, activeTab === 'drivers' && styles.tabTextActive]}>Core Drivers</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>

            {/* Scrollable Form Body */}
            <ScrollView
              style={styles.modalBody}
              contentContainerStyle={styles.modalBodyContent}
              keyboardShouldPersistTaps="handled"
            >
              {/* TAB 1: Background & Personal */}
              {activeTab === 'personal' && (
                <View>
                  <TextInput
                    label="About Me (Executive Summary)"
                    value={aboutMe}
                    onChangeText={setAboutMe}
                    placeholder="Short summary about your background, expertise and business..."
                    multiline
                    numberOfLines={3}
                  />
                  <TextInput
                    label="Years in Business"
                    value={yearsInBusiness}
                    onChangeText={setYearsInBusiness}
                    icon="time-outline"
                    placeholder="e.g. 10 years"
                  />
                  <TextInput
                    label="Previous Types of Jobs"
                    value={previousJobs}
                    onChangeText={setPreviousJobs}
                    icon="briefcase-outline"
                    placeholder="e.g. Software Engineer, Sales Director"
                  />
                  <TextInput
                    label="City of Residence"
                    value={cityOfResidence}
                    onChangeText={setCityOfResidence}
                    icon="home-outline"
                    placeholder="e.g. Surat, Gujarat"
                  />
                  <TextInput
                    label="Years in City"
                    value={yearsInCity}
                    onChangeText={setYearsInCity}
                    icon="calendar-outline"
                    placeholder="e.g. 15 years"
                  />
                  <TextInput
                    label="Spouse / Partner Name"
                    value={spouseName}
                    onChangeText={setSpouseName}
                    icon="heart-outline"
                    placeholder="Spouse / Partner name (optional)"
                  />
                  <TextInput
                    label="Children"
                    value={children}
                    onChangeText={setChildren}
                    icon="people-outline"
                    placeholder="Names / Ages (optional)"
                  />
                  <TextInput
                    label="Pets"
                    value={pets}
                    onChangeText={setPets}
                    icon="paw-outline"
                    placeholder="e.g. Golden Retriever, Labrador (optional)"
                  />
                  <TextInput
                    label="Hobbies & Interests"
                    value={hobbies}
                    onChangeText={setHobbies}
                    icon="football-outline"
                    placeholder="e.g. Cricket, Traveling, Books"
                  />
                </View>
              )}

              {/* TAB 2: GAINS Profile */}
              {activeTab === 'gains' && (
                <View>
                  <Text style={styles.tabIntroText}>
                    The GAINS profile helps chapter members discover common interests, mutual networks, and key competencies.
                  </Text>
                  <TextInput
                    label="Goals (G)"
                    value={gainsGoals}
                    onChangeText={setGainsGoals}
                    placeholder="What are your key business and personal goals this year?"
                    multiline
                    numberOfLines={2}
                  />
                  <TextInput
                    label="Accomplishments (A)"
                    value={gainsAccomplishments}
                    onChangeText={setGainsAccomplishments}
                    placeholder="Key achievements, awards or project milestones..."
                    multiline
                    numberOfLines={2}
                  />
                  <TextInput
                    label="Interests (I)"
                    value={gainsInterests}
                    onChangeText={setGainsInterests}
                    placeholder="Personal passions, causes and activities outside work..."
                    multiline
                    numberOfLines={2}
                  />
                  <TextInput
                    label="Networks (N)"
                    value={gainsNetworks}
                    onChangeText={setGainsNetworks}
                    placeholder="Associations, alumni networks, chambers, social groups..."
                    multiline
                    numberOfLines={2}
                  />
                  <TextInput
                    label="Skills (S)"
                    value={gainsSkills}
                    onChangeText={setGainsSkills}
                    placeholder="Specialized skills and capabilities you excel at..."
                    multiline
                    numberOfLines={2}
                  />
                </View>
              )}

              {/* TAB 3: TOPS Profile */}
              {activeTab === 'tops' && (
                <View>
                  <Text style={styles.tabIntroText}>
                    The TOPS profile defines your referral triggers and guides fellow members on who to introduce to you.
                  </Text>
                  <TextInput
                    label="Ideal Referral / Client"
                    value={topsIdealReferral}
                    onChangeText={setTopsIdealReferral}
                    placeholder="Who is your target ideal client or referral profile?"
                    multiline
                    numberOfLines={3}
                  />
                  <TextInput
                    label="Top Product or Service"
                    value={topsTopProduct}
                    onChangeText={setTopsTopProduct}
                    placeholder="What is your best-selling or highest-impact offering?"
                    multiline
                    numberOfLines={3}
                  />
                  <TextInput
                    label="Golden Goose (Dream Referral Partner)"
                    value={topsGoldenGoose}
                    onChangeText={setTopsGoldenGoose}
                    placeholder="Who is in regular contact with your ideal clients? (e.g. Architects for Interior Designers)"
                    multiline
                    numberOfLines={3}
                  />
                </View>
              )}

              {/* TAB 4: Core Drivers & Fun Facts */}
              {activeTab === 'drivers' && (
                <View>
                  <TextInput
                    label="Burning Desire (Core Ambition)"
                    value={burningDesire}
                    onChangeText={setBurningDesire}
                    icon="flame-outline"
                    placeholder="What is your biggest burning ambition or driving purpose?"
                    multiline
                    numberOfLines={2}
                  />
                  <TextInput
                    label="Key to Success"
                    value={secretToSuccess}
                    onChangeText={setSecretToSuccess}
                    icon="key-outline"
                    placeholder="What is your personal philosophy or secret to success?"
                    multiline
                    numberOfLines={2}
                  />
                  <TextInput
                    label="Something No One Knows About Me"
                    value={unknownFact}
                    onChangeText={setUnknownFact}
                    icon="bulb-outline"
                    placeholder="A fun, surprising or unique fact about you..."
                    multiline
                    numberOfLines={2}
                  />
                </View>
              )}
            </ScrollView>

            {/* Modal Footer with Submit Button */}
            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setModalVisible(false)}
                disabled={isSaving}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.saveBtn, isSaving && styles.saveBtnDisabled]}
                onPress={handleSaveBio}
                disabled={isSaving}
                activeOpacity={0.8}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons name="checkmark-circle-outline" size={18} color="#FFFFFF" />
                    <Text style={styles.saveBtnText}>Save Bio Sheet</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    paddingBottom: spacing.xl,
  },
  topActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  headerTitle: {
    ...typography.h3,
    color: colors.text,
  },
  headerSubtitle: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  buttonGroup: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  whatsAppButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#25D366',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.md,
  },
  whatsAppButtonText: {
    ...typography.captionMedium,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  editButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.md,
  },
  editButtonText: {
    ...typography.captionMedium,
    color: colors.primary,
    fontWeight: '600',
  },
  emptyCard: {
    alignItems: 'center',
    padding: spacing['2xl'],
    marginVertical: spacing.md,
  },
  emptyTitle: {
    ...typography.h4,
    color: colors.text,
    marginTop: spacing.md,
  },
  emptySubtitle: {
    ...typography.bodySmall,
    color: colors.textTertiary,
    textAlign: 'center',
    marginTop: spacing.xs,
    maxWidth: 320,
  },
  card: {
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  sectionIconWrap: {
    width: 32,
    height: 32,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    ...typography.bodyMedium,
    fontWeight: '700',
    color: colors.text,
  },
  bodyText: {
    ...typography.body,
    color: colors.textSecondary,
    lineHeight: 22,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: spacing.xs + 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  labelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  infoLabel: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  infoValue: {
    ...typography.bodySmall,
    color: colors.text,
    flex: 1,
    textAlign: 'right',
  },
  insightBox: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  insightTitle: {
    ...typography.captionMedium,
    fontWeight: '700',
    color: '#C2410C',
    marginBottom: 4,
  },
  insightText: {
    ...typography.bodySmall,
    color: colors.text,
    lineHeight: 20,
  },
  gainsGrid: {
    gap: spacing.sm,
  },
  gainItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.surfaceVariant,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    gap: spacing.md,
  },
  gainLetter: {
    ...typography.h3,
    color: colors.primary,
    fontWeight: '800',
    width: 24,
    textAlign: 'center',
  },
  gainContent: {
    flex: 1,
  },
  gainLabel: {
    ...typography.captionMedium,
    color: colors.textTertiary,
    textTransform: 'uppercase',
  },
  gainValue: {
    ...typography.bodySmall,
    color: colors.text,
    marginTop: 2,
  },
  topItem: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#DCFCE7',
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  topTitle: {
    ...typography.captionMedium,
    fontWeight: '700',
    color: '#047857',
  },
  topBody: {
    ...typography.bodySmall,
    color: colors.text,
  },

  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  modalCard: {
    width: '100%',
    maxWidth: 580,
    maxHeight: '90%',
    backgroundColor: '#FFFFFF',
    borderRadius: borderRadius.xl,
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
    ...shadows.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  modalTitle: {
    ...typography.h3,
    color: colors.text,
    fontWeight: '800',
  },
  modalSubtitle: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  modalCloseBtn: {
    padding: spacing.xs,
  },
  tabBar: {
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  tabBarContent: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
  },
  tabItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: borderRadius.full,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  tabItemActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  tabText: {
    ...typography.captionMedium,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  tabTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  tabIntroText: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: spacing.md,
    backgroundColor: '#F1F5F9',
    padding: spacing.sm,
    borderRadius: borderRadius.sm,
  },
  modalBody: {
    flex: 1,
  },
  modalBodyContent: {
    padding: spacing.lg,
    paddingBottom: spacing['2xl'],
  },
  modalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: '#F0F0F0',
    backgroundColor: '#FAFBFD',
    gap: spacing.sm,
  },
  cancelBtn: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.md,
  },
  cancelBtnText: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.md,
  },
  saveBtnDisabled: {
    opacity: 0.65,
  },
  saveBtnText: {
    ...typography.bodyMedium,
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
