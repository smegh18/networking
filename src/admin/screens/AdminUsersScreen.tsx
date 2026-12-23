import React, { useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
  ActivityIndicator,
  Alert,
  Platform,
} from "react-native";
import { StackScreenProps } from "@react-navigation/stack";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";

import { AdminLayout } from "../components/layout/AdminLayout";
import { AdminDataTable } from "../components/ui/AdminDataTable";
import { AdminTabFilter } from "../components/ui/AdminTabFilter";
import { AdminStatusBadge } from "../components/ui/AdminStatusBadge";
import { AdminKPICard } from "../components/ui/AdminKPICard";
import { AdminModal } from "../components/ui/AdminModal";
import { AdminBreadcrumb } from "../components/ui/AdminBreadcrumb";
import { SearchBar } from "../../components/ui/SearchBar";
import { MemberProfileContent } from "../../components/profile/MemberProfileContent";
import { Button } from "../../components/ui/Button";
import { ADMIN_LAYOUT } from "../constants/layout";
import { useRealtimeCollection } from "../../hooks/useRealtimeData";
import { useAdminUsers, byMemberName } from '../hooks/useAdminUsers';

import { colors, spacing, typography, borderRadius } from "../../theme";

import {
  activateUser,
  deactivateUser,
  deleteUserDoc,
  repairDuplicateProfiles,
  getUserAdmin,
  getAllEventsAdmin,
  getAllReferrals,
  getAllMeetingsAdmin,
  getAllAsks,
  getAllVisitorInvitesAdmin,
  getAllBusinessTransactions,
} from "../services/adminFirestore";

import type { AdminStackParamList } from "../types/admin";
import { AdminTimeFilterBar } from "../components/ui/AdminTimeFilterBar";
import { downloadExcelSpreadsheet, type ExcelColumn } from "../../utils/excelExport";
import { getTimeFilterRange, isWithinTimeRange, TIME_FILTER_LABELS, type TimeFilterOption } from "../utils/timeFilter";
import type { User, Event, Meeting, Referral, Ask, VisitorInvite, Business, Chapter } from "../../types";
import { normalizeTextLower } from "../../utils/helpers";
import { normalizeAdminUserProfile } from "../utils/normalizeAdminUser";
import { getChapterName } from "../../utils/chapter";
import { useAdminAuth } from "../hooks/useAdminAuth";
import { filterUsersByAdminScope, canAdminDelete } from "../utils/adminRBAC";
import { AdminUserBusinessActivity } from "../components/ui/AdminUserBusinessActivity";
import { AdminUserMemberActivity } from "../components/ui/AdminUserMemberActivity";
import { AdminUserPaymentLedger } from "../components/ui/AdminUserPaymentLedger";
import AdminDropdownField from "../components/ui/AdminDropdownField";

type Props = StackScreenProps<AdminStackParamList, "AdminUsers">;

function formatCurrency(amount: number): string {
  return `₹${amount.toLocaleString("en-IN")}`;
}

const AdminUsersScreen: React.FC<Props> = ({ navigation }) => {
  const { width } = useWindowDimensions();
  const isCompact = width < 900;
  const { items: liveUsers, loading: usersLoading } = useAdminUsers();
  const { items: chapters, loading: chaptersLoading } = useRealtimeCollection<Chapter>("chapters");
  const { items: tableBusinessEntries, loading: businessLoading } = useRealtimeCollection<Business>("business");
  const { items: tableReferrals, loading: referralsLoading } = useRealtimeCollection<Referral>("referrals");
  const { items: tableMeetings, loading: meetingsLoading } = useRealtimeCollection<Meeting>("meetings");
  const { items: tableEvents, loading: eventsLoading } = useRealtimeCollection<Event>("events");

  // Same time filter as Business Transactions; applies to every activity column (not to which members are listed).
  const [timeFilter, setTimeFilter] = useState<TimeFilterOption>("all");
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");
  const timeRange = useMemo(
    () => getTimeFilterRange(timeFilter, customStartDate, customEndDate),
    [timeFilter, customStartDate, customEndDate],
  );
  const { user: adminUser, isGlobalAdmin } = useAdminAuth();
  const [search, setSearch] = useState("");
  const [repairingDuplicates, setRepairingDuplicates] = useState(false);

  const notify = (title: string, message: string) =>
    Platform.OS === "web" ? window.alert(`${title}

${message}`) : Alert.alert(title, message);

  // Members whose first sign-in created an empty duplicate profile: dry run, confirm, then link.
  const handleRepairDuplicates = async () => {
    setRepairingDuplicates(true);
    try {
      const { matches, referralFixes } = await repairDuplicateProfiles(true);
      if (matches.length === 0 && referralFixes === 0) {
        notify("Nothing to fix", "Every member signs in to their own profile and all ask-board referrals are correct.");
        return;
      }
      const list = matches.map((m) => `• ${m.name || m.phone}`).join("\n");
      const title = `Fix ${matches.length} duplicate profile(s) and ${referralFixes} reversed referral(s)?`;
      const body = [
        matches.length
          ? `These members are signed in to an empty copy of their profile. Their login will be linked to the real profile and the empty copy removed:\n\n${list}`
          : '',
        referralFixes
          ? `${referralFixes} ask-board referral(s) saved before the fix have giver and receiver reversed and will be corrected.`
          : '',
      ].filter(Boolean).join("\n\n");
      const runFix = async () => {
        try {
          const res = await repairDuplicateProfiles(false);
          notify("Done", `Linked ${res.matches.length} member(s) to their real profile and corrected ${res.referralFixes} ask-board referral(s).`);
        } catch (err: any) {
          notify("Error", err?.message || "Failed to fix duplicate profiles.");
        }
      };
      // Alert buttons are a no-op on react-native-web, where the admin panel also runs.
      if (Platform.OS === "web") {
        if (window.confirm(`${title}

${body}`)) await runFix();
      } else {
        Alert.alert(title, body, [
          { text: "Cancel", style: "cancel" },
          { text: "Fix", onPress: runFix },
        ]);
      }
    } catch (err: any) {
      notify("Error", err?.message || "Failed to check for duplicate profiles.");
    } finally {
      setRepairingDuplicates(false);
    }
  };
  const [activeTab, setActiveTab] = useState("all");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [selectedCity, setSelectedCity] = useState("");
  const [selectedChapter, setSelectedChapter] = useState("");
  const [deleteModal, setDeleteModal] = useState<User | null>(null);

  const [detailTab, setDetailTab] = useState<"profile" | "business" | "activity" | "ledger">("profile");

  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [profileIncomplete, setProfileIncomplete] = useState(false);

  const [events, setEvents] = useState<Event[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [referrals, setReferrals] = useState<Referral[]>([]);
  const [asks, setAsks] = useState<Ask[]>([]);
  const [visitorInvites, setVisitorInvites] = useState<VisitorInvite[]>([]);
  const [businessEntries, setBusinessEntries] = useState<Business[]>([]);

  const users = useMemo(
    () =>
      filterUsersByAdminScope(liveUsers, adminUser, isGlobalAdmin)
        .filter((user) => (user as any).profileComplete === true)
        .map((user) => normalizeAdminUserProfile(user.uid, user))
        .sort(byMemberName),
    [liveUsers, adminUser, isGlobalAdmin],
  );
  const loading = usersLoading || chaptersLoading || businessLoading || referralsLoading || meetingsLoading || eventsLoading;

  const loadUserDetails = async (userId: string, listFallback?: User) => {
    const listUser = listFallback ?? users.find((u) => u.uid === userId);

    setDetailLoading(true);
    setSelectedUser(null);
    setSelectedUserId(userId);
    setProfileIncomplete(false);
    setDetailTab("profile");

    try {
      const [
        remoteUser,
        ev,
        me,
        re,
        as,
        vi,
        bu,
      ] = await Promise.all([
        getUserAdmin(userId).catch(() => null),
        getAllEventsAdmin().catch(() => [] as Event[]),
        getAllMeetingsAdmin().catch(() => [] as Meeting[]),
        getAllReferrals().catch(() => [] as Referral[]),
        getAllAsks().catch(() => [] as Ask[]),
        getAllVisitorInvitesAdmin().catch(() => [] as VisitorInvite[]),
        getAllBusinessTransactions().catch(() => [] as Business[]),
      ]);

      const hasRemoteRecord = Boolean(remoteUser);
      const merged = normalizeAdminUserProfile(
        userId,
        remoteUser ?? listUser ?? { uid: userId },
      );

      setSelectedUser(merged);
      setProfileIncomplete(!hasRemoteRecord);
      setEvents(Array.isArray(ev) ? ev : []);
      setMeetings(Array.isArray(me) ? me : []);
      setReferrals(Array.isArray(re) ? re : []);
      setAsks(Array.isArray(as) ? as : []);
      setVisitorInvites(Array.isArray(vi) ? vi : []);
      setBusinessEntries(Array.isArray(bu) ? bu : []);
    } catch (err) {
      console.error(err);
      setSelectedUser(
        normalizeAdminUserProfile(userId, listUser ?? { uid: userId }),
      );
      setProfileIncomplete(true);
      setEvents([]);
      setMeetings([]);
      setReferrals([]);
      setAsks([]);
      setVisitorInvites([]);
      setBusinessEntries([]);
    } finally {
      setDetailLoading(false);
    }
  };

  const chapterName = useMemo(
    () => (selectedUser ? getChapterName(selectedUser.chapterId, chapters) : undefined),
    [selectedUser?.chapterId, chapters],
  );

  const businessTotalsByUser = useMemo(() => {
    const totals: Record<string, { given: number; received: number; leads: number; referralGiven: number; referralReceived: number }> = {};
    const memberIds = new Set(liveUsers.map((u) => u.uid));

    tableBusinessEntries.forEach((entry) => {
      if (entry.status && entry.status !== "approved") return;
      if (!isWithinTimeRange(entry.date || entry.createdAt, timeRange)) return;

      const amount = Number(entry.amount) || 0;
      if (!Number.isFinite(amount) || amount <= 0) return;

      // No current member gave it (outside the app, or a deleted profile): a lead, not member business.
      const isLead = !entry.givenById || !memberIds.has(entry.givenById);

      if (!isLead) {
        totals[entry.givenById] = totals[entry.givenById] || { given: 0, received: 0, leads: 0, referralGiven: 0, referralReceived: 0 };
        totals[entry.givenById].given += amount;
        if (entry.type === "referral") totals[entry.givenById].referralGiven += amount;
      }

      if (entry.givenToId) {
        totals[entry.givenToId] = totals[entry.givenToId] || { given: 0, received: 0, leads: 0, referralGiven: 0, referralReceived: 0 };
        totals[entry.givenToId][isLead ? "leads" : "received"] += amount;
        if (entry.type === "referral") totals[entry.givenToId].referralReceived += amount;
      }
    });

    return totals;
  }, [tableBusinessEntries, liveUsers, timeRange]);

  const referralTotalsByUser = useMemo(() => {
    const totals: Record<string, { given: number; received: number }> = {};
    tableReferrals.forEach((ref) => {
      if (!isWithinTimeRange(ref.createdAt, timeRange)) return;
      if (ref.giverId) {
        totals[ref.giverId] = totals[ref.giverId] || { given: 0, received: 0 };
        totals[ref.giverId].given += 1;
      }
      if (ref.receiverId) {
        totals[ref.receiverId] = totals[ref.receiverId] || { given: 0, received: 0 };
        totals[ref.receiverId].received += 1;
      }
    });
    return totals;
  }, [tableReferrals, timeRange]);

  // B-2-B meetings held (accepted/completed, same rule as member points) per member.
  const b2bCountByUser = useMemo(() => {
    const counts: Record<string, number> = {};
    tableMeetings.forEach((m) => {
      if (m.status !== "accepted" && m.status !== "completed") return;
      if (!isWithinTimeRange(m.scheduledDate || m.createdAt, timeRange)) return;
      [m.requesterId, m.requesteeId].forEach((uid) => {
        if (uid) counts[uid] = (counts[uid] || 0) + 1;
      });
    });
    return counts;
  }, [tableMeetings, timeRange]);

  // Chapter meeting attendance per member, by event date; same rules as the Event Attendance screen.
  const meetingAttendanceByUser = useMemo(() => {
    const counts: Record<string, { present: number; absent: number; substitute: number }> = {};
    const bump = (uid: string, k: "present" | "absent" | "substitute") => {
      counts[uid] = counts[uid] || { present: 0, absent: 0, substitute: 0 };
      counts[uid][k] += 1;
    };
    tableEvents.forEach((ev) => {
      if (!isWithinTimeRange(ev.date || ev.createdAt, timeRange)) return;
      Object.entries(ev.attendanceRecords || {}).forEach(([uid, rec]) => {
        if (rec?.isSubstitute) bump(uid, "substitute");
        else if (rec?.status === "present" || rec?.status === "late") bump(uid, "present");
        else if (rec?.status === "absent") bump(uid, "absent");
      });
      // Sent a substitute without an attendance record.
      Object.entries(ev.attendanceDetails || {}).forEach(([uid, d]) => {
        if (d?.status === "substituted" && !ev.attendanceRecords?.[uid]) bump(uid, "substitute");
      });
    });
    return counts;
  }, [tableEvents, timeRange]);

  const availableCategories = useMemo(() => {
    const cats = new Set<string>();
    users.forEach((u) => {
      if (u.businessCategory) cats.add(u.businessCategory);
    });
    return Array.from(cats).sort().map((c) => ({ key: c, label: c }));
  }, [users]);

  const availableCities = useMemo(() => {
    const cities = new Set<string>();
    chapters.forEach((c) => {
      if (c.location?.city) cities.add(c.location.city);
    });
    return Array.from(cities).sort().map((c) => ({ key: c, label: c }));
  }, [chapters]);

  const availableChapters = useMemo(() => {
    const valid = chapters.filter((c) => {
      if (selectedCity && c.location?.city !== selectedCity) return false;
      return true;
    });
    return valid
      .sort((a, b) => (a.name || "").localeCompare(b.name || ""))
      .map((c) => ({ key: c.id, label: c.name || "Unnamed Chapter" }));
  }, [chapters, selectedCity]);

  const filteredUsers = useMemo(() => {
    let result = users.map((u) => ({
      ...u,
      referralGiven: referralTotalsByUser[u.uid]?.given || 0,
      referralReceived: referralTotalsByUser[u.uid]?.received || 0,
      businessGiven: businessTotalsByUser[u.uid]?.given || 0,
      businessReceived: businessTotalsByUser[u.uid]?.received || 0,
      businessLeads: businessTotalsByUser[u.uid]?.leads || 0,
      referralBusinessGiven: businessTotalsByUser[u.uid]?.referralGiven || 0,
      referralBusinessReceived: businessTotalsByUser[u.uid]?.referralReceived || 0,
      b2bCount: b2bCountByUser[u.uid] || 0,
      meetingPresent: meetingAttendanceByUser[u.uid]?.present || 0,
      meetingAbsent: meetingAttendanceByUser[u.uid]?.absent || 0,
      meetingSubstitute: meetingAttendanceByUser[u.uid]?.substitute || 0,
    }));

    if (activeTab === "active") result = result.filter((u) => u.isActive !== false);
    if (activeTab === "inactive") result = result.filter((u) => u.isActive === false);

    if (selectedCategory) {
      result = result.filter((u) => u.businessCategory === selectedCategory);
    }

    if (selectedChapter) {
      result = result.filter((u) => u.chapterId === selectedChapter);
    } else if (selectedCity) {
      const cityChapterIds = new Set<string>();
      chapters.forEach((c) => {
        if (c.location?.city === selectedCity) cityChapterIds.add(c.id);
      });
      result = result.filter((u) => cityChapterIds.has(u.chapterId));
    }

    if (search.trim()) {
      const q = normalizeTextLower(search);
      result = result.filter(
        (u) =>
          normalizeTextLower(u.name).includes(q) ||
          normalizeTextLower(u.email).includes(q) ||
          normalizeTextLower(u.phone).includes(q) ||
          normalizeTextLower(u.businessCategory).includes(q) ||
          normalizeTextLower(u.businessName).includes(q) ||
          normalizeTextLower(getChapterName(u.chapterId, chapters)).includes(q),
      );
    }

    return result;
  }, [users, activeTab, search, chapters, referralTotalsByUser, businessTotalsByUser, b2bCountByUser, meetingAttendanceByUser, selectedCategory, selectedCity, selectedChapter]);

  const filteredStats = useMemo(() => {
    let totalBusinessReceived = 0;
    let totalBusinessLeads = 0;
    let totalReferralGiven = 0;
    let totalReferralReceived = 0;

    filteredUsers.forEach((u) => {
      totalBusinessReceived += u.businessReceived;
      totalBusinessLeads += u.businessLeads;
      totalReferralGiven += u.referralGiven;
      totalReferralReceived += u.referralReceived;
    });

    return { totalBusinessReceived, totalBusinessLeads, totalReferralGiven, totalReferralReceived };
  }, [filteredUsers]);

  const tabs = useMemo(
    () => [
      { key: "all", label: "All", count: users.length },
      {
        key: "active",
        label: "Active",
        count: users.filter((u) => u.isActive !== false).length,
      },
      {
        key: "inactive",
        label: "Inactive",
        count: users.filter((u) => u.isActive === false).length,
      },
    ],
    [users],
  );

  // Exports exactly what the table shows: current tab, search, filters and time period.
  const handleExportExcel = async () => {
    type Row = (typeof filteredUsers)[number];
    const num = (header: string, key: keyof Row): ExcelColumn<Row> => ({
      header, key: String(key), type: "Number", getValue: (u) => Number(u[key]) || 0, includeInTotal: true, totalFormula: "SUM",
    });
    const columns: ExcelColumn<Row>[] = [
      { header: "Name", key: "name", getValue: (u) => u.name || "" },
      { header: "Status", key: "isActive", getValue: (u) => (u.isActive === false ? "Inactive" : "Active") },
      { header: "Phone", key: "phone", getValue: (u) => u.phone || "" },
      { header: "Email", key: "email", getValue: (u) => u.email || "" },
      { header: "Business Cluster", key: "businessCategory", getValue: (u) => u.businessCategory || "" },
      { header: "Category", key: "category", getValue: (u) => u.services?.[0] || u.category || "" },
      { header: "Business Name", key: "businessName", getValue: (u) => u.businessName || "" },
      { header: "Chapter", key: "chapterId", getValue: (u) => getChapterName(u.chapterId, chapters) || "" },
      num("Meeting Present", "meetingPresent"),
      num("Meeting Absent", "meetingAbsent"),
      num("Meeting Substitute", "meetingSubstitute"),
      num("B2B", "b2bCount"),
      num("Referrals Given", "referralGiven"),
      num("Referrals Received", "referralReceived"),
      num("Business Given (INR)", "businessGiven"),
      num("Business Received (INR)", "businessReceived"),
      num("Referral Business Given (INR)", "referralBusinessGiven"),
      num("Referral Business Received (INR)", "referralBusinessReceived"),
    ];
    const period = timeFilter === "all" ? "All time" : timeFilter === "custom" ? `${customStartDate || "…"} to ${customEndDate || "…"}` : (TIME_FILTER_LABELS[timeFilter] || timeFilter);
    await downloadExcelSpreadsheet({
      filename: `BBC_Users_${new Date().toISOString().slice(0, 10)}.xls`,
      sheetName: "Users",
      title: `BBC Brahmin Business Connect - Users (${period})`,
      columns,
      data: filteredUsers,
      includeSummaryRow: true,
    });
  };

  const columns = useMemo(
    () => [
      {
        key: "name",
        label: "Name",
        width: 220,
        render: (item: User) => (
          <View style={styles.nameCell}>
            <Text style={styles.name} selectable={true}>{item.name}</Text>
            <AdminStatusBadge
              label={item.isActive === false ? "Inactive" : "Active"}
              color={item.isActive === false ? colors.error : colors.success}
            />
          </View>
        ),
      },
      {
        key: "phone",
        label: "Mobile\nNumber",
        width: 155,
        render: (item: User) => (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={styles.cellText} numberOfLines={1} selectable={true}>
              {item.phone || "—"}
            </Text>
            {item.phone ? (
              <TouchableOpacity
                onPress={(e) => {
                  e.stopPropagation();
                  Clipboard.setStringAsync(item.phone);
                }}
                style={{ padding: 4 }}
                activeOpacity={0.6}
              >
                <Ionicons name="copy-outline" size={14} color={colors.primary} />
              </TouchableOpacity>
            ) : null}
          </View>
        ),
      },
      {
        key: "businessCategory",
        label: "Business\nCluster",
        width: 185,
        render: (item: User) => (
          <View>
            <Text style={styles.cellText} numberOfLines={1}>
              {item.businessCategory || "—"}
            </Text>
            {(item.services?.[0] || item.category) ? (
              <Text style={{ ...typography.captionSmall, color: colors.textSecondary }} numberOfLines={1}>
                {item.services?.[0] || item.category}
              </Text>
            ) : null}
          </View>
        ),
      },
      {
        key: "businessName",
        label: "Company",
        width: 210,
        render: (item: User) => (
          <Text style={styles.cellText} numberOfLines={1}>
            {item.businessName || "—"}
          </Text>
        ),
      },
      {
        key: "chapterId",
        label: "Chapter",
        width: 190,
        render: (item: User) => (
          <Text style={styles.cellText} numberOfLines={1}>
            {getChapterName(item.chapterId, chapters)}
          </Text>
        ),
      },
      {
        key: "meetingPresent",
        label: "Meeting\nPresent",
        width: 115,
        sortable: true,
        render: (item: any) => <Text style={styles.amountText}>{item.meetingPresent}</Text>,
      },
      {
        key: "meetingAbsent",
        label: "Meeting\nAbsent",
        width: 115,
        sortable: true,
        render: (item: any) => <Text style={styles.amountText}>{item.meetingAbsent}</Text>,
      },
      {
        key: "meetingSubstitute",
        label: "Meeting\nSubstitute",
        width: 130,
        sortable: true,
        render: (item: any) => <Text style={styles.amountText}>{item.meetingSubstitute}</Text>,
      },
      {
        key: "b2bCount",
        label: "B2B",
        width: 85,
        sortable: true,
        render: (item: any) => <Text style={styles.amountText}>{item.b2bCount}</Text>,
      },
      {
        key: "referralGiven",
        label: "Referrals\nGiven",
        width: 120,
        sortable: true,
        render: (item: any) => (
          <Text style={styles.amountText}>
            {item.referralGiven}
          </Text>
        ),
      },
      {
        key: "referralReceived",
        label: "Referrals\nReceived",
        width: 120,
        sortable: true,
        render: (item: any) => (
          <Text style={styles.amountText}>
            {item.referralReceived}
          </Text>
        ),
      },
      {
        key: "businessGiven",
        label: "Business\nGiven",
        width: 130,
        sortable: true,
        render: (item: any) => (
          <Text style={styles.amountText}>
            {formatCurrency(item.businessGiven)}
          </Text>
        ),
      },
      {
        key: "businessReceived",
        label: "Business\nReceived",
        width: 130,
        sortable: true,
        render: (item: any) => (
          <Text style={styles.amountText}>
            {formatCurrency(item.businessReceived)}
          </Text>
        ),
      },
      {
        key: "referralBusinessGiven",
        label: "Referral Business\nGiven",
        width: 145,
        sortable: true,
        render: (item: any) => (
          <Text style={styles.amountText}>
            {formatCurrency(item.referralBusinessGiven)}
          </Text>
        ),
      },
      {
        key: "referralBusinessReceived",
        label: "Referral Business\nReceived",
        width: 145,
        sortable: true,
        render: (item: any) => (
          <Text style={styles.amountText}>
            {formatCurrency(item.referralBusinessReceived)}
          </Text>
        ),
      },
      {
        key: "actions",
        label: "Actions",
        width: 155,
        render: (item: User) => (
          <View style={styles.actions}>
            <TouchableOpacity onPress={() => loadUserDetails(item.uid, item)}>
              <Ionicons name="eye-outline" size={18} color={colors.success} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => navigation.navigate("AdminUserForm", { userId: item.uid })}
            >
              <Ionicons name="create-outline" size={18} color={colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={async () => {
                if (item.isActive === false) {
                  await activateUser(item.uid);
                } else {
                  await deactivateUser(item.uid);
                }
              }}
            >
              <Ionicons
                name={item.isActive === false ? "checkmark-circle-outline" : "ban-outline"}
                size={18}
                color={item.isActive === false ? colors.success : colors.warning}
              />
            </TouchableOpacity>
            {canAdminDelete(adminUser, isGlobalAdmin) && (
              <TouchableOpacity onPress={() => setDeleteModal(item)}>
                <Ionicons name="trash-outline" size={18} color={colors.error} />
              </TouchableOpacity>
            )}
          </View>
        ),
      },
    ],
    [businessTotalsByUser, referralTotalsByUser, chapters, navigation, adminUser, isGlobalAdmin],
  );

  const handleDelete = async () => {
    if (!deleteModal) return;
    if (!canAdminDelete(adminUser, isGlobalAdmin)) {
      setDeleteModal(null);
      return;
    }
    await deleteUserDoc(deleteModal.uid);
    setDeleteModal(null);
    if (selectedUserId === deleteModal.uid) {
      setSelectedUserId(null);
      setSelectedUser(null);
    }
  };

  const handleToggleActive = async () => {
    if (!selectedUser) return;
    if (selectedUser.isActive === false) {
      await activateUser(selectedUser.uid);
    } else {
      await deactivateUser(selectedUser.uid);
    }
    const updated = await getUserAdmin(selectedUser.uid);
    setSelectedUser(
      normalizeAdminUserProfile(selectedUser.uid, updated ?? selectedUser),
    );
    setProfileIncomplete(!updated);
  };

  const renderAdminToolbar = () => {
    if (!selectedUser) return null;
    const isActive = selectedUser.isActive !== false;
    return (
      <View style={styles.adminToolbar}>
        <View style={styles.adminToolbarLeft}>
          <AdminStatusBadge
            label={isActive ? "Active" : "Inactive"}
            color={isActive ? colors.success : colors.error}
          />
          <Text style={styles.adminEmail}>{selectedUser.email}</Text>
        </View>
        <View style={styles.adminToolbarActions}>
          <TouchableOpacity
            style={[styles.adminIconButton, !isActive && styles.adminIconButtonSuccess]}
            onPress={handleToggleActive}
            activeOpacity={0.7}
          >
            <Ionicons
              name={isActive ? "ban-outline" : "checkmark-circle-outline"}
              size={20}
              color={isActive ? colors.warning : colors.success}
            />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.adminIconButton}
            onPress={() => navigation.navigate("AdminUserForm", { userId: selectedUser.uid })}
            activeOpacity={0.7}
          >
            <Ionicons name="create-outline" size={20} color={colors.primary} />
          </TouchableOpacity>
          {canAdminDelete(adminUser, isGlobalAdmin) && (
            <TouchableOpacity
              style={[styles.adminIconButton, styles.adminIconButtonDanger]}
              onPress={() => setDeleteModal(selectedUser)}
              activeOpacity={0.7}
            >
              <Ionicons name="trash-outline" size={20} color={colors.error} />
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  const goBackToList = () => {
    setSelectedUserId(null);
    setSelectedUser(null);
    setProfileIncomplete(false);
  };

  const renderDetailBreadcrumb = (currentLabel: string) => (
    <AdminBreadcrumb
      items={[
        { label: "User Management", onPress: goBackToList },
        { label: currentLabel },
      ]}
    />
  );

  const renderDetailView = () => {
    if (detailLoading) {
      return (
        <>
          {renderDetailBreadcrumb("Loading…")}
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.loadingText}>Loading profile…</Text>
          </View>
        </>
      );
    }

    if (!selectedUser) {
      return (
        <>
          {renderDetailBreadcrumb("Loading failed")}
          <View style={styles.errorContainer}>
            <Ionicons name="person-outline" size={48} color={colors.textTertiary} />
            <Text style={styles.errorText}>Could not open this profile</Text>
            <TouchableOpacity onPress={goBackToList} style={styles.backButton}>
              <Text style={styles.backButtonText}>Back to List</Text>
            </TouchableOpacity>
          </View>
        </>
      );
    }

    return (
      <>
        {renderDetailBreadcrumb(selectedUser.name)}
        {profileIncomplete ? (
          <View style={styles.incompleteBanner}>
            <Ionicons name="information-circle-outline" size={20} color={colors.warning} />
            <Text style={styles.incompleteBannerText}>
              This user record is missing or incomplete in the database. Showing available data with empty
              sections.
            </Text>
          </View>
        ) : null}

        <View style={styles.detailTabBar}>
          <TouchableOpacity
            style={[styles.detailTab, detailTab === "profile" && styles.detailTabActive]}
            onPress={() => setDetailTab("profile")}
          >
            <Text style={[styles.detailTabText, detailTab === "profile" && styles.detailTabTextActive]}>
              Profile Info
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.detailTab, detailTab === "business" && styles.detailTabActive]}
            onPress={() => setDetailTab("business")}
          >
            <Text style={[styles.detailTabText, detailTab === "business" && styles.detailTabTextActive]}>
              Business Activity
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.detailTab, detailTab === "activity" && styles.detailTabActive]}
            onPress={() => setDetailTab("activity")}
          >
            <Text style={[styles.detailTabText, detailTab === "activity" && styles.detailTabTextActive]}>
              Member Activity
            </Text>
          </TouchableOpacity>
          {isGlobalAdmin ? (
            <TouchableOpacity
              style={[styles.detailTab, detailTab === "ledger" && styles.detailTabActive]}
              onPress={() => setDetailTab("ledger")}
            >
              <Text style={[styles.detailTabText, detailTab === "ledger" && styles.detailTabTextActive]}>
                Payment Ledger
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {detailTab === "profile" ? (
          <MemberProfileContent
            user={selectedUser}
            chapterName={chapterName}
            events={events}
            meetings={meetings}
            referrals={referrals}
            asks={asks}
            visitorInvites={visitorInvites}
            businessEntries={businessEntries}
            layout="scroll"
            headerSlot={renderAdminToolbar()}
            businessTabFooter={<View style={styles.adminFooter} />}
            hideMemberActivity={true}
          />
        ) : detailTab === "business" ? (
          <AdminUserBusinessActivity
            user={selectedUser}
            businessEntries={businessEntries}
            chapters={chapters}
          />
        ) : detailTab === "ledger" ? (
          <AdminUserPaymentLedger uid={selectedUser.uid} />
        ) : (
          <AdminUserMemberActivity
            user={selectedUser}
            events={events}
            meetings={meetings}
            referrals={referrals}
            asks={asks}
            visitorInvites={visitorInvites}
            businessEntries={businessEntries}
          />
        )}
      </>
    );
  };

  return (
    <AdminLayout
      title={selectedUserId ? selectedUser?.name ?? "User Details" : "User Management"}
      activeScreen="AdminUsers"
      showBackButton={!!selectedUserId}
      onBack={goBackToList}
    >
      {!selectedUserId ? (
        <>
          <View style={styles.kpiRow}>
            <AdminKPICard
              title="Total Business"
              // Every deal counted once, on the receiving member: business between members plus leads.
              value={formatCurrency(filteredStats.totalBusinessReceived + filteredStats.totalBusinessLeads)}
              icon="cash-outline"
              iconColor={colors.success}
              iconBg={colors.success + "15"}
            />
            <AdminKPICard
              title="Referrals Given"
              value={filteredStats.totalReferralGiven}
              icon="paper-plane"
              iconColor="#8B5CF6"
              iconBg="#8B5CF615"
            />
            <AdminKPICard
              title="Referrals Received"
              value={filteredStats.totalReferralReceived}
              icon="download"
              iconColor={colors.accent}
              iconBg={colors.accent + "15"}
            />
          </View>

          <View style={[styles.topBar, isCompact && styles.topBarCompact, { flexDirection: "column", alignItems: "stretch", zIndex: 20 }]}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: ADMIN_LAYOUT.elementGap, flexWrap: "wrap" }}>
              <View style={styles.searchWrap}>
                <SearchBar
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Search users..."
                />
              </View>
              <TouchableOpacity
                style={styles.addButton}
                onPress={() => navigation.navigate("AdminUserForm", {})}
                activeOpacity={0.7}
              >
                <Ionicons name="add" size={20} color="#fff" />
                <Text style={styles.addText}>Add User</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.addButton, { backgroundColor: colors.textSecondary }]}
                onPress={handleRepairDuplicates}
                disabled={repairingDuplicates}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Fix duplicate profiles and reversed ask-board referrals"
              >
                <Ionicons name="git-merge-outline" size={18} color="#fff" />
                <Text style={styles.addText}>{repairingDuplicates ? "Checking…" : "Fix duplicate profiles"}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.addButton, { backgroundColor: colors.success }]}
                onPress={handleExportExcel}
                disabled={loading}
                activeOpacity={0.7}
                accessibilityRole="button"
              >
                <Ionicons name="download-outline" size={18} color="#fff" />
                <Text style={styles.addText}>Export Excel</Text>
              </TouchableOpacity>
            </View>
            <View style={{ marginTop: spacing.md }}>
              <AdminTimeFilterBar
                value={timeFilter}
                onChange={setTimeFilter}
                customStart={customStartDate}
                customEnd={customEndDate}
                onCustomStartChange={setCustomStartDate}
                onCustomEndChange={setCustomEndDate}
              />
            </View>
            <View style={{ flexDirection: "row", gap: spacing.md, marginTop: spacing.md, flexWrap: "wrap", zIndex: 10 }}>
              <View style={{ flex: 1, minWidth: 150 }}>
                <AdminDropdownField
                  value={selectedCategory}
                  options={[{ key: "", label: "All Business Clusters" }, ...availableCategories]}
                  onSelect={setSelectedCategory}
                />
              </View>
              <View style={{ flex: 1, minWidth: 150 }}>
                <AdminDropdownField
                  value={selectedCity}
                  options={[{ key: "", label: "All Cities" }, ...availableCities]}
                  onSelect={(val) => {
                    setSelectedCity(val);
                    setSelectedChapter("");
                  }}
                />
              </View>
              <View style={{ flex: 1, minWidth: 150 }}>
                <AdminDropdownField
                  value={selectedChapter}
                  options={[{ key: "", label: "All Chapters" }, ...availableChapters]}
                  onSelect={setSelectedChapter}
                />
              </View>
            </View>
          </View>

          <AdminTabFilter tabs={tabs} activeKey={activeTab} onSelect={setActiveTab} />

          <AdminDataTable
            columns={columns}
            data={filteredUsers}
            keyExtractor={(item) => item.uid}
            loading={loading}
            paginate={false}
            fullWidth
            onRowPress={(item) => loadUserDetails(item.uid, item)}
          />
        </>
      ) : (
        renderDetailView()
      )}

      <AdminModal
        visible={!!deleteModal}
        title="Delete User"
        message={`Delete ${deleteModal?.name}?`}
        confirmLabel="Delete"
        confirmColor={colors.error}
        onConfirm={handleDelete}
        onCancel={() => setDeleteModal(null)}
      />
    </AdminLayout>
  );
};

const styles = StyleSheet.create({
  kpiRow: {
    flexDirection: "row",
    gap: ADMIN_LAYOUT.elementGap,
    marginBottom: ADMIN_LAYOUT.sectionGap,
    flexWrap: "wrap",
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: ADMIN_LAYOUT.sectionGap,
    gap: ADMIN_LAYOUT.elementGap,
    flexWrap: "wrap",
  },
  topBarCompact: {
    alignItems: "stretch",
  },
  searchWrap: {
    flex: 1,
    minWidth: 240,
  },
  addButton: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: borderRadius.md,
  },
  addText: {
    color: "#fff",
    marginLeft: 6,
  },
  name: {
    ...typography.bodySmallMedium,
  },
  nameCell: {
    gap: spacing.xs,
    alignItems: "flex-start",
  },
  cellText: {
    ...typography.bodySmall,
    color: colors.text,
  },
  amountText: {
    ...typography.bodySmallMedium,
    color: colors.text,
  },
  email: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: spacing["3xl"],
    gap: spacing.md,
  },
  loadingText: {
    ...typography.bodySmall,
    color: colors.textSecondary,
  },
  errorContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: spacing["3xl"],
    gap: spacing.md,
  },
  errorText: {
    ...typography.bodyMedium,
    color: colors.error,
  },
  backButton: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: borderRadius.md,
    marginTop: spacing.sm,
  },
  backButtonText: {
    ...typography.bodySmallMedium,
    color: "#fff",
  },
  adminToolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.borderLight,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  adminToolbarLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    flex: 1,
    minWidth: 200,
  },
  adminEmail: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    flex: 1,
  },
  adminToolbarActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  adminIconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceVariant,
  },
  adminIconButtonSuccess: {
    backgroundColor: colors.successLight,
  },
  adminIconButtonDanger: {
    backgroundColor: colors.errorLight,
  },
  adminFooter: {
    marginBottom: spacing["4xl"],
  },
  incompleteBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    backgroundColor: colors.warningLight,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.warning,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    marginBottom: spacing.lg,
  },
  incompleteBannerText: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    flex: 1,
    lineHeight: 20,
  },
  detailTabBar: {
    flexDirection: "row",
    backgroundColor: colors.surfaceVariant,
    borderRadius: borderRadius.lg,
    padding: spacing.xs,
    marginBottom: spacing.xl,
  },
  detailTab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.md,
  },
  detailTabActive: {
    backgroundColor: colors.primary,
  },
  detailTabText: {
    ...typography.bodySmallMedium,
    color: colors.textSecondary,
  },
  detailTabTextActive: {
    color: "#fff",
  },
});

export default AdminUsersScreen;
