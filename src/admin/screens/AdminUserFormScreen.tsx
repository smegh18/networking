import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  useWindowDimensions,
} from "react-native";
import { StackScreenProps } from "@react-navigation/stack";
import { Ionicons } from "@expo/vector-icons";

import { AdminLayout } from "../components/layout/AdminLayout";
import {
  AdminFormField,
  AdminDropdownField,
} from "../components/ui/AdminFormField";
import { ADMIN_LAYOUT } from "../constants/layout";

import { colors, typography, spacing, borderRadius } from "../../theme";
import { useBusinessConfig, useRealtimeCollection } from "../../hooks/useRealtimeData";
import { DEFAULT_CHAPTER_ID, DEFAULT_CHAPTER_NAME, getUserChapterId } from "../../utils/chapter";

import {
  getUserAdmin,
  createUserAdmin,
  updateUserAdmin,
  setPresidentCredentials,
} from "../services/adminFirestore";
import { checkIdentifiersAvailability } from "../../services/firebase/auth";
import {
  createAdminRecaptchaVerifier,
  sendAdminPhoneOtp,
  confirmAdminPhoneOtpAndCleanup,
} from "../utils/adminPhoneVerify";
import { AdminPhoneOtpModal } from "../components/ui/AdminPhoneOtpModal";
import { assignMembersToTeam, removeMemberFromTeam } from "../../services/firebase/game";

import type { AccessRole, Chapter, GameTeam, User } from "../../types";
import type { AdminStackParamList } from "../types/admin";

type Props = StackScreenProps<AdminStackParamList, "AdminUserForm">;

const AdminUserFormScreen: React.FC<Props> = ({ navigation, route }) => {
  const { width } = useWindowDimensions();
  const isCompact = width < 960;
  const userId = route.params?.userId;
  const isEdit = !!userId;

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [originalPhone, setOriginalPhone] = useState("");

  const [businessName, setBusinessName] = useState("");
  const [businessDescription, setBusinessDescription] = useState("");
  const [businessCategory, setBusinessCategory] = useState("");
  const [selectedServices, setSelectedServices] = useState<string[]>([]);
  const [newServiceText, setNewServiceText] = useState("");
  const [sponsoredBy, setSponsoredBy] = useState("");
  const [sponsoredByName, setSponsoredByName] = useState("");
  const [sponsoredByUid, setSponsoredByUid] = useState("");

  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [chapterId, setChapterId] = useState(getUserChapterId(""));

  const [role, setRole] = useState<AccessRole>("member");
  const [leadershipRole, setLeadershipRole] = useState("member");
  const [gameTeamId, setGameTeamId] = useState("");
  const [initialGameTeamId, setInitialGameTeamId] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  
  const [otpModalVisible, setOtpModalVisible] = useState(false);
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [confirmationResult, setConfirmationResult] = useState<any>(null);

  const { config: businessConfig } = useBusinessConfig();
  const { items: chapters } = useRealtimeCollection<Chapter>("chapters");
  const { items: gameTeams } = useRealtimeCollection<GameTeam>("gameTeams");
  const { items: allUsers } = useRealtimeCollection<User>("users");

  const sponsorOptions = useMemo(
    () => [
      { key: "", label: "None (Direct)" },
      ...allUsers
        .filter((u) => u.uid !== userId && u.name)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((u) => ({
          key: u.uid,
          label: `${u.name}${u.businessName ? ` (${u.businessName})` : ""}`,
        })),
    ],
    [allUsers, userId]
  );

  // Old records stored only a typed name; match it to a member so the dropdown shows them selected.
  const sponsorValue = useMemo(() => {
    if (sponsoredByUid) return sponsoredByUid;
    const typed = sponsoredByName.trim().toLowerCase();
    return (typed && allUsers.find((u) => u.name?.trim().toLowerCase() === typed)?.uid) || "";
  }, [sponsoredByUid, sponsoredByName, allUsers]);

  useEffect(() => {
    if (isEdit && userId) loadUser(userId);
  }, [userId]);

  const loadUser = async (uid: string) => {
    try {
      const user = await getUserAdmin(uid);
      if (user) {
        setName(user.name);
        setEmail(user.email);
        setPhone(user.phone);
        setOriginalPhone(user.phone || "");
        setBusinessName(user.businessName);
        setBusinessDescription(user.businessDescription);
        setBusinessCategory(user.businessCategory);
        setSelectedServices(user.services && user.services.length > 0 ? [user.services[0]] : []);
        setSponsoredBy(user.sponsoredBy || user.sponsoredByName || "");
        setSponsoredByName(user.sponsoredByName || user.sponsoredBy || "");
        setSponsoredByUid(user.sponsoredByUid || "");
        setSelectedTags(user.businessTags || []);
        setCity(user.location?.city || "");
        setState(user.location?.state || "");
        setChapterId(getUserChapterId(user.chapterId));
        setRole((user.role as AccessRole) || "member");
        setLeadershipRole(user.leadershipRole || "member");
        setGameTeamId(user.gameTeamId || "");
        setInitialGameTeamId(user.gameTeamId || "");
      }
    } catch {
      Alert.alert("Error", "Failed to load user data.");
    }
  };

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const categoryOptions = useMemo(
    () =>
      businessConfig.businessCategories.map((c) => ({
        key: c,
        label: c,
      })),
    [businessConfig.businessCategories]
  );

  const roleOptions = useMemo(
    () => [
      { key: "member", label: "Member" },
      { key: "admin", label: "Admin" },
      { key: "superadmin", label: "Super Admin" },
    ],
    []
  );

  const leadershipRoleOptions = useMemo(
    () => [
      { key: "member", label: "Regular Member" },
      { key: "title_sponsor", label: "Title Sponsor (3.0X BBL)" },
      { key: "team_sponsor", label: "Team Sponsor (2.0X BBL)" },
      { key: "commissioner", label: "Commissioner (1.5X BBL)" },
      { key: "president", label: "President" },
      { key: "vice_president", label: "Vice President" },
      { key: "secretary_treasurer", label: "Secretary Treasurer" },
      { key: "lead_visitor_host", label: "Lead Visitor Host" },
      { key: "coordinator", label: "Coordinator" },
      { key: "mentor_coordinator", label: "Mentor Coordinator" },
    ],
    []
  );

  const generateRandomPassword = () => {
    const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*";
    let newPassword = "";
    for (let i = 0; i < 12; i++) {
      newPassword += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setPassword(newPassword);
  };

  const chapterOptions = useMemo(
    () => (
      chapters.length > 0
        ? chapters.map((chapter) => ({ key: chapter.id, label: chapter.name }))
        : [{ key: DEFAULT_CHAPTER_ID, label: DEFAULT_CHAPTER_NAME }]
    ),
    [chapters],
  );

  const availableSubCategories = useMemo(() => {
    if (!businessCategory) return [];
    return businessConfig.servicesByCategory?.[businessCategory] || [];
  }, [businessConfig, businessCategory]);

  const toggleService = (service: string) => {
    // Single category selection only
    setSelectedServices((prev) => (prev.includes(service) ? [] : [service]));
  };

  const handleAddCustomService = () => {
    const trimmed = newServiceText.trim();
    if (!trimmed) return;
    setSelectedServices([trimmed]);
    setNewServiceText("");
  };

  const availableTags = useMemo(
    () =>
      businessConfig.tagsByCategory?.[businessCategory] ??
      businessConfig.popularTags ??
      [],
    [businessConfig, businessCategory]
  );

  const performSave = async () => {
    try {
      setSaving(true);

      if (isEdit && userId) {
        await updateUserAdmin(userId, {
          name,
          email,
          phone,
          businessName,
          businessDescription,
          businessCategory,
          services: selectedServices.slice(0, 1),
          category: selectedServices[0] || "",
          sponsoredBy: sponsoredBy.trim(),
          sponsoredByName: sponsoredByName.trim() || sponsoredBy.trim(),
          sponsoredByUid: sponsorValue,
          businessTags: selectedTags,
          location: { city, state },
          chapterId: getUserChapterId(chapterId),
          role,
          leadershipRole: leadershipRole as any,
          gameRole: leadershipRole === 'title_sponsor' ? 'title_sponsor' : leadershipRole === 'team_sponsor' ? 'team_sponsor' : leadershipRole === 'commissioner' ? 'commissioner' : undefined,
          gameTeamId: gameTeamId || undefined,
        });

        // Update Tournament Team membership if changed
        if (gameTeamId !== initialGameTeamId) {
          if (gameTeamId) {
            const targetTeam = gameTeams.find((t) => t.id === gameTeamId);
            const currentUids = Array.isArray(targetTeam?.memberUids) ? targetTeam.memberUids : [];
            if (!currentUids.includes(userId)) {
              await assignMembersToTeam(gameTeamId, [...currentUids, userId]);
            }
          } else if (initialGameTeamId) {
            await removeMemberFromTeam(initialGameTeamId, userId);
          }
        }
        
        if (leadershipRole === 'president' && password) {
          await setPresidentCredentials(userId, password);
        }
      } else {
        const uid = `u_${Date.now()}`;

        await createUserAdmin({
          uid,
          name,
          email,
          phone,
          photoURL: "",
          businessName,
          businessDescription,
          businessCategory,
          services: selectedServices.slice(0, 1),
          category: selectedServices[0] || "",
          sponsoredBy: sponsoredBy.trim(),
          sponsoredByName: sponsoredByName.trim() || sponsoredBy.trim(),
          sponsoredByUid: sponsorValue,
          businessTags: selectedTags,
          businessPhotos: [],
          socialLinks: {
            instagram: "",
            facebook: "",
            whatsapp: phone,
            linkedin: "",
          },
          chapterId: getUserChapterId(chapterId),
          location: { city, state },
          dateOfBirth: "",
          language: "en",
          biometricEnabled: false,
          role,
          leadershipRole: leadershipRole as any,
          gameRole: leadershipRole === 'title_sponsor' ? 'title_sponsor' : leadershipRole === 'team_sponsor' ? 'team_sponsor' : leadershipRole === 'commissioner' ? 'commissioner' : undefined,
          leadershipRolePoints: 0,
          leadershipRoleCity: '',
          gameTeamId: gameTeamId || undefined,
          isActive: true,
        });

        if (gameTeamId) {
          const targetTeam = gameTeams.find((t) => t.id === gameTeamId);
          const currentUids = Array.isArray(targetTeam?.memberUids) ? targetTeam.memberUids : [];
          await assignMembersToTeam(gameTeamId, [...currentUids, uid]);
        }
        
        if (leadershipRole === 'president' && password) {
          await setPresidentCredentials(uid, password);
        }
      }

      navigation.goBack();
    } catch {
      Alert.alert("Error", "Failed to save user.");
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    if (!name.trim() || !email.trim()) {
      Alert.alert("Error", "Name and Email are required.");
      return;
    }

    if (isEdit && phone !== originalPhone) {
      setSaving(true);
      try {
        const { phoneInUse } = await checkIdentifiersAvailability({ phone, excludeUid: userId });
        if (phoneInUse) {
          Alert.alert("Error", "This phone number is already registered to another user.");
          setSaving(false);
          return;
        }

        const normalizedPhone = phone.replace(/\D/g, '');
        const phoneE164 = normalizedPhone.length === 10 ? `+91${normalizedPhone}` : phone;
        const verifier = createAdminRecaptchaVerifier('admin-recaptcha-container');
        const confirm = await sendAdminPhoneOtp(phoneE164, verifier);
        
        setConfirmationResult(confirm);
        setOtpModalVisible(true);
      } catch (err: any) {
        Alert.alert("OTP Error", err.message || "Failed to send OTP.");
      } finally {
        setSaving(false);
      }
      return;
    }

    await performSave();
  };

  const handleOtpConfirm = async (otp: string) => {
    if (!confirmationResult) return;
    setOtpLoading(true);
    setOtpError(null);
    try {
      await confirmAdminPhoneOtpAndCleanup(confirmationResult, otp);
      setOtpModalVisible(false);
      await performSave();
    } catch (err: any) {
      setOtpError("Invalid or expired OTP. Please try again.");
    } finally {
      setOtpLoading(false);
    }
  };

  return (
    <AdminLayout
      title={isEdit ? "Edit User" : "Create User"}
      activeScreen="AdminUsers"
      showBackButton
      onBack={() => navigation.goBack()}
    >
      <View style={styles.formCard}>
        <View style={[styles.row, isCompact && styles.rowCompact]}>
          <View style={styles.fieldColumn}>
            <AdminFormField label="Full Name *" value={name} onChangeText={setName} />
          </View>
          <View style={styles.fieldColumn}>
            <AdminFormField
              label="Email *"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
            />
          </View>
        </View>

        <View style={[styles.row, isCompact && styles.rowCompact]}>
          <View style={styles.fieldColumn}>
            <AdminFormField label="Phone" value={phone} onChangeText={setPhone} />
          </View>
          <View style={styles.fieldColumn}>
            <AdminDropdownField
              label="Sponsored By (Inducted by Member)"
              value={sponsorValue}
              options={sponsorOptions}
              onSelect={(uid) => {
                const sponsor = allUsers.find((u) => u.uid === uid);
                const sponsorName = sponsor?.name || "";
                setSponsoredByUid(uid);
                setSponsoredBy(sponsorName);
                setSponsoredByName(sponsorName);
              }}
              placeholder={sponsoredByName || "Select sponsoring member"}
              searchable
              searchPlaceholder="Search member..."
            />
          </View>
        </View>

        <View style={[styles.row, isCompact && styles.rowCompact]}>
          <View style={styles.fieldColumn}>
            <AdminFormField
              label="Business Name"
              value={businessName}
              onChangeText={setBusinessName}
            />
          </View>
          <View style={styles.fieldColumn}>
            <AdminDropdownField
              label="Business Cluster"
              value={businessCategory}
              options={categoryOptions}
              onSelect={setBusinessCategory}
              placeholder="Select business cluster"
            />
          </View>
        </View>

        {/* Category Selection */}
        <View style={{ marginBottom: spacing.lg, backgroundColor: '#F8FAFC', padding: spacing.md, borderRadius: borderRadius.md, borderWidth: 1, borderColor: '#E2E8F0' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.xs }}>
            <Text style={{ ...typography.bodySmallMedium, color: colors.text, fontWeight: '700' }}>
              Category {businessCategory ? `(${businessCategory})` : ''}
            </Text>
            <Text style={{ ...typography.captionSmall, color: colors.textSecondary }}>
              {selectedServices.length > 0 ? selectedServices[0] : 'None selected'}
            </Text>
          </View>
          <Text style={{ ...typography.caption, color: colors.textSecondary, marginBottom: spacing.sm }}>
            Select from predefined categories or type a custom category below (single selection):
          </Text>

          {/* Predefined categories chips */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: spacing.md }}>
            {availableSubCategories.length > 0 ? (
              availableSubCategories.map((subCat) => {
                const isSelected = selectedServices.includes(subCat);
                return (
                  <TouchableOpacity
                    key={subCat}
                    onPress={() => toggleService(subCat)}
                    style={{
                      backgroundColor: isSelected ? colors.primary : '#FFFFFF',
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: borderRadius.full,
                      borderWidth: 1,
                      borderColor: isSelected ? colors.primary : '#CBD5E1',
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <Ionicons
                      name={isSelected ? "checkmark-circle" : "add-circle-outline"}
                      size={14}
                      color={isSelected ? '#FFFFFF' : colors.textSecondary}
                    />
                    <Text
                      style={{
                        ...typography.captionMedium,
                        color: isSelected ? '#FFFFFF' : colors.text,
                        fontWeight: isSelected ? '600' : '400',
                      }}
                    >
                      {subCat}
                    </Text>
                  </TouchableOpacity>
                );
              })
            ) : (
              <Text style={{ ...typography.caption, color: colors.textTertiary, fontStyle: 'italic' }}>
                {businessCategory ? 'No standard categories configured for this cluster.' : 'Select a business cluster above to see available categories.'}
              </Text>
            )}
          </View>

          {/* Add custom service input */}
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <AdminFormField
                label="Custom Category"
                value={newServiceText}
                onChangeText={setNewServiceText}
                placeholder="e.g. GST Filing, Root Canal, Corporate Gifting"
              />
            </View>
            <TouchableOpacity
              onPress={handleAddCustomService}
              style={{
                backgroundColor: colors.primary,
                paddingHorizontal: 16,
                paddingVertical: 12,
                borderRadius: borderRadius.md,
                marginTop: 18,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Ionicons name="add" size={16} color="#FFFFFF" />
              <Text style={{ ...typography.captionMedium, color: '#FFFFFF', fontWeight: 'bold' }}>Set</Text>
            </TouchableOpacity>
          </View>

          {/* Show all selected custom services if any */}
          {selectedServices.some((s) => !availableSubCategories.includes(s)) && (
            <View style={{ marginTop: spacing.sm }}>
              <Text style={{ ...typography.captionSmall, color: colors.textSecondary, marginBottom: 4 }}>Custom Category Selected:</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {selectedServices
                  .filter((s) => !availableSubCategories.includes(s))
                  .map((custom) => (
                    <TouchableOpacity
                      key={custom}
                      onPress={() => toggleService(custom)}
                      style={{
                        backgroundColor: colors.accent,
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: borderRadius.full,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <Text style={{ ...typography.captionMedium, color: '#FFFFFF' }}>{custom}</Text>
                      <Ionicons name="close-circle" size={14} color="#FFFFFF" />
                    </TouchableOpacity>
                  ))}
              </View>
            </View>
          )}
        </View>

        <View style={[styles.row, isCompact && styles.rowCompact]}>
          <View style={styles.fieldColumn}>
            <AdminDropdownField
              label="Access Role"
              value={role}
              options={roleOptions}
              onSelect={(key) => setRole(key as AccessRole)}
            />
          </View>

          <View style={styles.fieldColumn}>
            <AdminDropdownField
              label="Leadership Role"
              value={leadershipRole}
              options={leadershipRoleOptions}
              onSelect={setLeadershipRole}
            />
          </View>
        </View>

        <View style={[styles.row, isCompact && styles.rowCompact]}>
          <View style={styles.fieldColumn}>
            <AdminDropdownField
              label="Tournament Game Team"
              value={gameTeamId}
              options={[
                { key: '', label: 'None (Unassigned)' },
                ...gameTeams.map((t) => ({ key: t.id, label: `${t.name} (${t.memberUids?.length || 0} members)` })),
              ]}
              onSelect={setGameTeamId}
            />
          </View>
        </View>

        <View style={[styles.row, isCompact && styles.rowCompact]}>
          <View style={styles.fieldColumn}>
            <AdminDropdownField
              label="Chapter *"
              value={chapterId}
              options={chapterOptions}
              onSelect={setChapterId}
              placeholder="Select chapter..."
              searchable
              searchPlaceholder="Search chapters..."
            />
          </View>
          <View style={styles.fieldColumn}>
            <AdminFormField label="City" value={city} onChangeText={setCity} />
          </View>
        </View>

        {leadershipRole === 'president' && (
          <View style={[styles.row, isCompact && styles.rowCompact]}>
            <View style={styles.fieldColumn}>
              <AdminFormField
                label="President Password (optional, will email if set)"
                value={password}
                onChangeText={setPassword}
              />
            </View>
            <View style={[styles.fieldColumn, { justifyContent: 'center', paddingTop: 20 }]}>
              <TouchableOpacity
                style={styles.generateButton}
                onPress={generateRandomPassword}
                activeOpacity={0.7}
              >
                <Text style={styles.generateButtonText}>Generate Random Password</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        <View style={[styles.row, isCompact && styles.rowCompact]}>
          <View style={styles.fieldColumn}>
            <AdminFormField label="City" value={city} onChangeText={setCity} />
          </View>
          <View style={styles.fieldColumn}>
            <AdminFormField label="State" value={state} onChangeText={setState} />
          </View>
        </View>

{/*
        <Text style={styles.label}>Business Tags</Text>

        <View style={styles.tagGrid}>
          {availableTags.map((tag) => {
            const selected = selectedTags.includes(tag);

            return (
              <TouchableOpacity
                key={tag}
                style={[styles.tag, selected && styles.tagSelected]}
                onPress={() => toggleTag(tag)}
              >
                <Text
                  style={[
                    styles.tagText,
                    selected && styles.tagTextSelected,
                  ]}
                >
                  {tag}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
*/}

        <TouchableOpacity
          style={styles.saveButton}
          onPress={handleSave}
          disabled={saving}
          activeOpacity={0.7}
        >
          <Text style={styles.saveText}>
            {saving ? "Saving..." : isEdit ? "Update User" : "Create User"}
          </Text>
        </TouchableOpacity>
      </View>

      <AdminPhoneOtpModal
        visible={otpModalVisible}
        phone={phone}
        loading={otpLoading}
        error={otpError}
        onConfirm={handleOtpConfirm}
        onCancel={() => setOtpModalVisible(false)}
      />
    </AdminLayout>
  );
};

export default AdminUserFormScreen;

const styles = StyleSheet.create({
  formCard: {
    width: "100%",
    maxWidth: 960,
    alignSelf: "center",
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: spacing.xl,
  },

  row: {
    flexDirection: "row",
    gap: ADMIN_LAYOUT.elementGap,
    marginBottom: spacing.sm,
  },

  rowCompact: {
    flexDirection: "column",
    gap: 0,
  },

  fieldColumn: {
    flex: 1,
    minWidth: 0,
  },

  label: {
    ...typography.bodySmallMedium,
    marginBottom: 8,
  },

  tagGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginBottom: 16,
  },

  tag: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: 8,
    marginBottom: 8,
  },

  tagSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryFaded,
  },

  tagText: {
    ...typography.caption,
  },

  tagTextSelected: {
    color: colors.primary,
    fontWeight: "600",
  },

  saveButton: {
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: borderRadius.md,
    alignItems: "center",
    marginTop: spacing.sm,
  },

  saveText: {
    ...typography.bodyMedium,
    color: colors.textInverse,
  },

  generateButton: {
    backgroundColor: colors.primaryFaded,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: borderRadius.md,
    alignItems: "center",
  },
  generateButtonText: {
    ...typography.bodySmallMedium,
    color: colors.primary,
  },
});
