import React, { useMemo, useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  Alert,
  Image,
  Linking,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ScreenWrapper } from '../../components/layout/ScreenWrapper';
import { Header } from '../../components/layout/Header';
import { Card } from '../../components/ui/Card';
import { useAuthStore } from '../../stores/authStore';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { colors, typography, spacing, borderRadius, shadows } from '../../theme';
import {
  getActiveGameTournament,
  checkAndProcessEliminationIfDue,
  JAY_THAKAR_EMAIL,
  JAY_THAKAR_NAME,
} from '../../services/firebase/game';
import { setRecord, updateRecord } from '../../services/firebase/realtimeDb';
import { downloadExcelSpreadsheet, downloadXmlSpreadsheet, type ExcelColumn } from '../../utils/excelExport';
import {
  recalculateTournamentScores,
  generateTournamentWorkbookXml,
  ROLE_MULTIPLIERS,
} from '../../services/firebase/tournamentScoring';
import type {
  GameTournament,
  GameTeam,
  GameTwist,
  GameTwistEntry,
  GameMiscPointsEvent,
  Ad,
  User,
} from '../../types';

export const GameScreen: React.FC<any> = ({ navigation }) => {
  const currentUser = useAuthStore((s) => s.user);

  const [tournament, setTournament] = useState<GameTournament | null>(null);
  const [activeTab, setActiveTab] = useState<'leaderboard' | 'twists' | 'my_points'>('leaderboard');
  const [timeLeft, setTimeLeft] = useState<{ d: number; h: number; m: number; s: number }>({
    d: 0,
    h: 0,
    m: 0,
    s: 0,
  });

  // Realtime collections
  const { items: teams, loading: teamsLoading } = useRealtimeCollection<GameTeam>('gameTeams');
  const { items: twists, loading: twistsLoading } = useRealtimeCollection<GameTwist>('gameTwists');
  const { items: twistEntries, loading: entriesLoading } = useRealtimeCollection<GameTwistEntry>('gameTwistEntries');
  const { items: miscPoints } = useRealtimeCollection<GameMiscPointsEvent>('gameMiscPoints');
  const { items: ads } = useRealtimeCollection<Ad>('ads');
  const { items: allUsers } = useRealtimeCollection<User>('users', 'uid');

  // Submit Twist Entry Modal (Items 41, 45)
  const [selectedTwist, setSelectedTwist] = useState<GameTwist | null>(null);
  const [proofText, setProofText] = useState('');
  const [proofImageUrl, setProofImageUrl] = useState('');
  const [submittingEntry, setSubmittingEntry] = useState(false);
  const [rulesModalVisible, setRulesModalVisible] = useState(false);

  useEffect(() => {
    getActiveGameTournament().then(setTournament);
    // Background recalculate on mount
    recalculateTournamentScores().catch(() => {});

    // Periodic background recalculation every 30 seconds
    const scoreTimer = setInterval(() => {
      recalculateTournamentScores().catch(() => {});
    }, 30000);
    return () => clearInterval(scoreTimer);
  }, []);

  // Elimination Countdown timer (Item 40)
  useEffect(() => {
    if (!tournament?.weeklyEliminationDeadline) return;

    // Check if elimination deadline has already passed
    checkAndProcessEliminationIfDue()
      .then((res) => {
        if (res.processed) recalculateTournamentScores().catch(() => {});
      })
      .catch(() => {});

    const interval = setInterval(() => {
      const now = Date.now();
      const target = new Date(tournament.weeklyEliminationDeadline).getTime();
      const diff = Math.max(0, target - now);

      if (diff === 0 && now >= target) {
        checkAndProcessEliminationIfDue()
          .then((res) => {
            if (res.processed) recalculateTournamentScores().catch(() => {});
          })
          .catch(() => {});
      }

      const d = Math.floor(diff / (24 * 60 * 60 * 1000));
      const h = Math.floor((diff % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
      const m = Math.floor((diff % (60 * 60 * 1000)) / (60 * 1000));
      const s = Math.floor((diff % (60 * 1000)) / 1000);

      setTimeLeft({ d, h, m, s });
    }, 1000);

    return () => clearInterval(interval);
  }, [tournament?.weeklyEliminationDeadline]);

  // Title Sponsor Ad banner (Item 36)
  const titleSponsorAd = useMemo(() => {
    if (tournament?.titleSponsorAdId) {
      const match = ads.find((a) => a.id === tournament.titleSponsorAdId && a.active);
      if (match) return match;
    }
    const sponsorAd = ads.find((a) => a.active && a.sponsorType === 'title_sponsor');
    if (sponsorAd) return sponsorAd;
    // Configured sponsor name beats a generic game_screen ad.
    if (tournament?.titleSponsorName) {
      return {
        id: 'tournament_title_sponsor',
        title: tournament.titleSponsorName,
        businessName: 'Official Title Sponsor (3.0X Points Multiplier)',
        active: true,
        sponsorType: 'title_sponsor',
      } as any;
    }
    return ads.find((a) => a.active && a.placement === 'game_screen') || ads.find((a) => a.active);
  }, [ads, tournament?.titleSponsorAdId, tournament?.titleSponsorName]);

  // Ranked active teams
  const rankedTeams = useMemo(() => {
    const list = [...teams];
    return list.sort((a, b) => {
      if (a.isEliminated && !b.isEliminated) return 1;
      if (!a.isEliminated && b.isEliminated) return -1;
      return (b.points || 0) - (a.points || 0);
    });
  }, [teams]);

  // Current user's team
  const userTeam = useMemo(() => {
    if (!currentUser?.gameTeamId && !currentUser?.uid) return null;
    return (
      teams.find((t) => t.id === currentUser?.gameTeamId) ||
      teams.find((t) => t.memberUids?.includes(currentUser?.uid || ''))
    );
  }, [teams, currentUser]);

  // Member's Jay Thakar points (Item 38)
  const userMiscPoints = useMemo(() => {
    if (!currentUser?.uid) return [];
    return miscPoints.filter((m) => m.memberUid === currentUser.uid);
  }, [miscPoints, currentUser]);

  // Member's twist entries
  const userTwistEntries = useMemo(() => {
    if (!currentUser?.uid) return [];
    return twistEntries.filter((e) => e.memberUid === currentUser.uid);
  }, [twistEntries, currentUser]);

  // Export Multi-sheet Workbook to Excel (Matching ALL IN ONE RECORDS_final round.xlsx & POINT STRUCTURE.xlsx)
  const handleExportStandings = async () => {
    try {
      const res = await recalculateTournamentScores();
      const xml = generateTournamentWorkbookXml({
        tournamentName: tournament?.name || 'BBCN Tournament Game',
        teams: res.teams,
        members: res.members,
        overallStats: res.overallStats,
      });

      await downloadXmlSpreadsheet(
        `BBL_TOURNAMENT_RECORDS_${new Date().toISOString().slice(0, 10)}.xls`,
        xml
      );
    } catch {
      // Fallback simple standings
      const excelColumns: ExcelColumn<GameTeam>[] = [
        {
          header: 'Rank',
          key: 'rank',
          getValue: (team) => `#${rankedTeams.findIndex((t) => t.id === team.id) + 1}`,
        },
        {
          header: 'Team Name',
          key: 'name',
          getValue: (team) => team.name || '',
        },
        {
          header: 'Team Sponsor',
          key: 'sponsorName',
          getValue: (team) => team.sponsorName || 'BBCN Partner',
        },
        {
          header: 'Commissioner',
          key: 'commissionerUid',
          getValue: (team) => {
            const user = allUsers.find((u) => u.uid === team.commissionerUid);
            return user?.name || 'Commissioner';
          },
        },
        {
          header: 'Members Count',
          key: 'memberUids',
          type: 'Number',
          getValue: (team) => (Array.isArray(team.memberUids) ? team.memberUids.length : 0),
          includeInTotal: true,
          totalFormula: 'SUM',
        },
        {
          header: 'Tournament Points',
          key: 'points',
          type: 'Number',
          getValue: (team) => Number(team.points) || 0,
          includeInTotal: true,
          totalFormula: 'SUM',
        },
        {
          header: 'Status',
          key: 'isEliminated',
          getValue: (team) => (team.isEliminated ? 'ELIMINATED' : 'ACTIVE'),
        },
      ];

      await downloadExcelSpreadsheet({
        filename: `BBCN_Tournament_Standings_${new Date().toISOString().slice(0, 10)}.xls`,
        sheetName: 'Standings',
        title: `${tournament?.name || 'BBCN Premier League'} - Tournament Standings`,
        columns: excelColumns,
        data: rankedTeams,
        includeSummaryRow: true,
      });
    }
  };

  // Submit Twist Entry (Item 41, 45)
  const handleSubmitTwistEntry = async (status: 'draft' | 'pending') => {
    if (!selectedTwist) return;
    if (!proofText.trim()) {
      Alert.alert('Required', 'Please enter your proof description.');
      return;
    }

    try {
      setSubmittingEntry(true);
      const entryId = `twist_entry_${Date.now()}`;
      const newEntry: GameTwistEntry = {
        id: entryId,
        twistId: selectedTwist.id,
        twistTitle: selectedTwist.title,
        teamId: userTeam?.id,
        teamName: userTeam?.name,
        memberUid: currentUser?.uid || '',
        memberName: currentUser?.name || 'Member',
        proofText: proofText.trim(),
        proofImageUrl: proofImageUrl.trim(),
        status,
        submittedAt: new Date().toISOString(),
        pointsAwarded: selectedTwist.points,
      };

      await setRecord(`gameTwistEntries/${entryId}`, newEntry);
      setSelectedTwist(null);
      setProofText('');
      setProofImageUrl('');

      Alert.alert(
        status === 'draft' ? 'Saved as Draft' : 'Submitted for Review',
        status === 'draft'
          ? 'Your twist submission has been saved as a draft.'
          : 'Your submission has been sent to tournament admins for point approval!',
      );
    } catch {
      Alert.alert('Error', 'Failed to submit twist entry.');
    } finally {
      setSubmittingEntry(false);
    }
  };

  return (
    <ScreenWrapper scrollable={true} padded={false}>
      <Header
        title={tournament?.name || 'BBCN Tournament Game'}
        onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined}
      />

      {/* Title Sponsor Ad Placement (Item 36) */}
      {titleSponsorAd && (
        <TouchableOpacity
          style={styles.sponsorBanner}
          onPress={() => {
            if (titleSponsorAd.redirectUrl) Linking.openURL(titleSponsorAd.redirectUrl);
          }}
          activeOpacity={0.9}
        >
          <View style={styles.sponsorBadge}>
            <Ionicons name="trophy" size={12} color="#D97706" />
            <Text style={styles.sponsorBadgeText}>TITLE SPONSOR</Text>
          </View>
          <View style={styles.sponsorContentRow}>
            {titleSponsorAd.imageURL ? (
              <Image source={{ uri: titleSponsorAd.imageURL }} style={styles.sponsorLogo} resizeMode="contain" />
            ) : (
              <View style={[styles.sponsorLogo, { backgroundColor: '#FEF3C7', alignItems: 'center', justifyContent: 'center' }]}>
                <Ionicons name="sparkles" size={20} color="#D97706" />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={styles.sponsorTitle}>{titleSponsorAd.title}</Text>
              <Text style={styles.sponsorBusiness}>{titleSponsorAd.businessName}</Text>
            </View>
            {titleSponsorAd.redirectUrl ? (
              <Ionicons name="open-outline" size={18} color="#D97706" />
            ) : null}
          </View>
        </TouchableOpacity>
      )}

      {/* Elimination Countdown Timer (Item 40) */}
      <View style={styles.eliminationCard}>
        <View style={styles.eliminationHeader}>
          <Ionicons name="time" size={18} color="#EF4444" />
          <Text style={styles.eliminationTitle}>WEEKLY ELIMINATION DEADLINE</Text>
        </View>

        <View style={styles.timerRow}>
          <View style={styles.timerBlock}>
            <Text style={styles.timerNumber}>{String(timeLeft.d).padStart(2, '0')}</Text>
            <Text style={styles.timerLabel}>Days</Text>
          </View>
          <Text style={styles.timerColon}>:</Text>
          <View style={styles.timerBlock}>
            <Text style={styles.timerNumber}>{String(timeLeft.h).padStart(2, '0')}</Text>
            <Text style={styles.timerLabel}>Hours</Text>
          </View>
          <Text style={styles.timerColon}>:</Text>
          <View style={styles.timerBlock}>
            <Text style={styles.timerNumber}>{String(timeLeft.m).padStart(2, '0')}</Text>
            <Text style={styles.timerLabel}>Mins</Text>
          </View>
          <Text style={styles.timerColon}>:</Text>
          <View style={styles.timerBlock}>
            <Text style={styles.timerNumber}>{String(timeLeft.s).padStart(2, '0')}</Text>
            <Text style={styles.timerLabel}>Secs</Text>
          </View>
        </View>

        <Text style={styles.eliminationHint}>
          ⚡ Lowest scoring team will be eliminated! Surviving teams receive divided points and spin-the-wheel members.
        </Text>
      </View>

      {/* Tabs */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'leaderboard' && styles.tabActive]}
          onPress={() => setActiveTab('leaderboard')}
        >
          <Ionicons
            name="podium-outline"
            size={16}
            color={activeTab === 'leaderboard' ? '#FFFFFF' : colors.textSecondary}
          />
          <Text style={[styles.tabText, activeTab === 'leaderboard' && styles.tabTextActive]}>Standings</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'twists' && styles.tabActive]}
          onPress={() => setActiveTab('twists')}
        >
          <Ionicons
            name="flash-outline"
            size={16}
            color={activeTab === 'twists' ? '#FFFFFF' : colors.textSecondary}
          />
          <Text style={[styles.tabText, activeTab === 'twists' && styles.tabTextActive]}>
            Twists ({twists.filter((t) => t.status === 'published').length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'my_points' && styles.tabActive]}
          onPress={() => setActiveTab('my_points')}
        >
          <Ionicons
            name="ribbon-outline"
            size={16}
            color={activeTab === 'my_points' ? '#FFFFFF' : colors.textSecondary}
          />
          <Text style={[styles.tabText, activeTab === 'my_points' && styles.tabTextActive]}>My Points</Text>
        </TouchableOpacity>
      </View>

      {/* Content Container */}
      <View style={styles.contentWrap}>
        {/* TAB 1: STANDINGS */}
        {activeTab === 'leaderboard' && (
          <View>
            <View style={styles.standingsHeaderRow}>
              <Text style={styles.sectionHeading}>Team Standings</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity
                  style={[styles.exportBtn, { backgroundColor: '#7C3AED' }]}
                  onPress={() => setRulesModalVisible(true)}
                  activeOpacity={0.8}
                >
                  <Ionicons name="book-outline" size={14} color="#FFFFFF" />
                  <Text style={styles.exportBtnText}>Point Rules</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.exportBtn}
                  onPress={handleExportStandings}
                  activeOpacity={0.8}
                >
                  <Ionicons name="download-outline" size={14} color="#FFFFFF" />
                  <Text style={styles.exportBtnText}>Excel (3 Sheets)</Text>
                </TouchableOpacity>
              </View>
            </View>

            {teamsLoading ? (
              <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 20 }} />
            ) : rankedTeams.length === 0 ? (
              <Text style={styles.emptyText}>No tournament teams registered yet.</Text>
            ) : (
              rankedTeams.map((team, idx) => {
                const isUserTeam = userTeam?.id === team.id;
                const commissionerUser = allUsers.find((u) => u.uid === team.commissionerUid);

                return (
                  <Card
                    key={team.id}
                    style={[
                      styles.teamCard,
                      team.isEliminated && styles.eliminatedTeamCard,
                      isUserTeam && styles.myTeamCard,
                    ]}
                  >
                    <View style={styles.teamCardRow}>
                      <View
                        style={[
                          styles.rankBadge,
                          idx === 0
                            ? styles.rankGold
                            : idx === 1
                            ? styles.rankSilver
                            : idx === 2
                            ? styles.rankBronze
                            : styles.rankDefault,
                        ]}
                      >
                        <Text style={styles.rankText}>#{idx + 1}</Text>
                      </View>

                      <View style={{ flex: 1, marginLeft: 12 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={styles.teamName}>{team.name}</Text>
                          {isUserTeam && <Text style={styles.myTeamBadge}>MY TEAM</Text>}
                          {team.isEliminated && <Text style={styles.eliminatedBadge}>ELIMINATED</Text>}
                        </View>

                        {/* Sponsor & Commissioner Badges (Item 35) */}
                        <View style={styles.metaRow}>
                          <View style={styles.metaPill}>
                            <Ionicons name="shield-outline" size={11} color={colors.primary} />
                            <Text style={styles.metaPillText}>{team.sponsorName || 'Team Sponsor'}</Text>
                          </View>
                          {commissionerUser && (
                            <View style={[styles.metaPill, { backgroundColor: '#F3E8FF' }]}>
                              <Ionicons name="person-circle-outline" size={11} color="#7E22CE" />
                              <Text style={[styles.metaPillText, { color: '#7E22CE' }]}>
                                Comm: {commissionerUser.name}
                              </Text>
                            </View>
                          )}
                          <View style={styles.metaPill}>
                            <Ionicons name="people-outline" size={11} color={colors.textSecondary} />
                            <Text style={styles.metaPillText}>{team.memberUids?.length || 0} members</Text>
                          </View>
                        </View>
                      </View>

                      <View style={styles.pointsBlock}>
                        <Text style={styles.pointsNumber}>{team.points || 0}</Text>
                        <Text style={styles.pointsLabel}>PTS</Text>
                      </View>
                    </View>
                  </Card>
                );
              })
            )}
          </View>
        )}

        {/* TAB 2: TWISTS (Items 41, 45, 46) */}
        {activeTab === 'twists' && (
          <View>
            <Text style={styles.sectionHeading}>Active Twists & Challenges</Text>
            <Text style={styles.sectionSubtitle}>
              Complete twist challenges to earn bonus points for yourself and your team!
            </Text>

            {twistsLoading ? (
              <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 20 }} />
            ) : twists.filter((t) => t.status === 'published').length === 0 ? (
              <Text style={styles.emptyText}>No active twists right now. Check back soon!</Text>
            ) : (
              twists
                .filter((t) => t.status === 'published')
                .map((twist) => (
                  <Card key={twist.id} style={styles.twistCard}>
                    <View style={styles.twistHeaderRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.twistTitle}>{twist.title}</Text>
                        <Text style={styles.twistDesc}>{twist.description}</Text>
                      </View>
                      <View style={styles.twistPointsBadge}>
                        <Ionicons name="flash" size={14} color="#D97706" />
                        <Text style={styles.twistPointsText}>+{twist.points} PTS</Text>
                      </View>
                    </View>

                    <TouchableOpacity
                      style={styles.submitTwistBtn}
                      onPress={() => setSelectedTwist(twist)}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="paper-plane-outline" size={16} color="#FFFFFF" />
                      <Text style={styles.submitTwistBtnText}>Submit Proof Entry</Text>
                    </TouchableOpacity>
                  </Card>
                ))
            )}

            {/* User's Twist Submissions */}
            {userTwistEntries.length > 0 && (
              <View style={{ marginTop: spacing.xl }}>
                <Text style={styles.sectionHeading}>My Twist Submissions</Text>
                {userTwistEntries.map((entry) => (
                  <Card key={entry.id} style={styles.submissionCard}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={styles.submissionTitle}>{entry.twistTitle}</Text>
                      <View
                        style={[
                          styles.subStatusBadge,
                          entry.status === 'approved'
                            ? styles.statusSuccess
                            : entry.status === 'rejected'
                            ? styles.statusError
                            : styles.statusWarning,
                        ]}
                      >
                        <Text
                          style={[
                            styles.subStatusText,
                            entry.status === 'approved'
                              ? { color: colors.success }
                              : entry.status === 'rejected'
                              ? { color: colors.error }
                              : { color: colors.warning },
                          ]}
                        >
                          {entry.status.toUpperCase()}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.submissionProof}>{entry.proofText}</Text>
                    {entry.reviewNotes ? (
                      <Text style={styles.reviewNoteText}>Admin feedback: {entry.reviewNotes}</Text>
                    ) : null}
                  </Card>
                ))}
              </View>
            )}
          </View>
        )}

        {/* TAB 3: MY POINTS & JAY THAKAR MISC POINTS (Items 38, 39) */}
        {activeTab === 'my_points' && (
          <View>
            <View style={styles.myPointsCard}>
              <Text style={styles.myPointsCardLabel}>Total Personal Game Points</Text>
              <Text style={styles.myPointsCardNumber}>{currentUser?.gamePoints || 0}</Text>
              <Text style={styles.myPointsCardTeam}>
                {userTeam ? `Contributing to ${userTeam.name}` : 'Not assigned to a team yet'}
              </Text>
              <View style={{ marginTop: spacing.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, flexWrap: 'wrap' }}>
                <View style={{ backgroundColor: '#FEF3C7', paddingHorizontal: 10, paddingVertical: 4, borderRadius: borderRadius.full, borderWidth: 1, borderColor: '#FDE68A' }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#92400E' }}>
                    {currentUser?.gameRole === 'title_sponsor'
                      ? '⭐ Title Sponsor (3.0X Points)'
                      : currentUser?.gameRole === 'team_sponsor'
                      ? '🛡️ Team Sponsor (2.0X Points)'
                      : currentUser?.gameRole === 'commissioner'
                      ? '👔 Commissioner (1.5X Points)'
                      : '⚡ Member / Player (1.0X Base)'}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setRulesModalVisible(true)}
                  style={{ backgroundColor: '#F1F5F9', paddingHorizontal: 10, paddingVertical: 4, borderRadius: borderRadius.full, borderWidth: 1, borderColor: '#CBD5E1' }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>
                    View Point Rules 📖
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={{ marginTop: spacing.lg }}>
              <Text style={styles.sectionHeading}>Special Points Granted by {JAY_THAKAR_NAME}</Text>
              <Text style={styles.sectionSubtitle}>
                Authorized miscellaneous event points ({JAY_THAKAR_EMAIL}) reflected in both tournament & profile scores.
              </Text>

              {userMiscPoints.length === 0 ? (
                <Text style={styles.emptyText}>No miscellaneous event points granted yet.</Text>
              ) : (
                userMiscPoints.map((misc) => (
                  <Card key={misc.id} style={styles.miscCard}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.miscReason}>{misc.reason}</Text>
                        <Text style={styles.miscGrantedBy}>
                          Granted by: {misc.grantedBy} ({misc.grantedByEmail})
                        </Text>
                        <Text style={styles.miscDate}>
                          {new Date(misc.createdAt).toLocaleDateString('en-IN')}
                        </Text>
                      </View>
                      <View style={styles.miscPointsTag}>
                        <Text style={styles.miscPointsTagText}>+{misc.points}</Text>
                      </View>
                    </View>
                  </Card>
                ))
              )}
            </View>
          </View>
        )}
      </View>

      {/* Submit Twist Entry Modal (Items 41, 45, 46) */}
      <Modal
        visible={!!selectedTwist}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedTwist(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{selectedTwist?.title}</Text>
              <TouchableOpacity onPress={() => setSelectedTwist(null)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalDesc}>{selectedTwist?.description}</Text>
            <Text style={styles.modalPointsBadge}>Award: +{selectedTwist?.points} Tournament Points</Text>

            <Text style={styles.modalInputLabel}>Proof / Action Completed *</Text>
            <TextInput
              style={styles.modalTextInput}
              value={proofText}
              onChangeText={setProofText}
              placeholder="Describe what you did to complete this twist..."
              placeholderTextColor={colors.textTertiary}
              multiline
              numberOfLines={4}
            />

            <Text style={styles.modalInputLabel}>Proof Photo / Document Link (Optional)</Text>
            <TextInput
              style={styles.modalInputSingle}
              value={proofImageUrl}
              onChangeText={setProofImageUrl}
              placeholder="https://drive.google.com/... or image link"
              placeholderTextColor={colors.textTertiary}
            />

            <View style={styles.modalActionsRow}>
              <TouchableOpacity
                style={styles.draftBtn}
                onPress={() => handleSubmitTwistEntry('draft')}
                disabled={submittingEntry}
              >
                <Text style={styles.draftBtnText}>Save as Draft</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.submitBtn}
                onPress={() => handleSubmitTwistEntry('pending')}
                disabled={submittingEntry}
              >
                {submittingEntry ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.submitBtnText}>Submit Entry</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      {/* Point Structure Rules Reference Modal */}
      <Modal
        visible={rulesModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setRulesModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '85%' }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Official BBL Point Structure &amp; Multipliers</Text>
              <TouchableOpacity onPress={() => setRulesModalVisible(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ marginTop: spacing.sm }} showsVerticalScrollIndicator={true}>
              {/* Multiplier Banner */}
              <View style={{ backgroundColor: '#FEF3C7', padding: spacing.md, borderRadius: borderRadius.md, marginBottom: spacing.md, borderWidth: 1, borderColor: '#FDE68A' }}>
                <Text style={{ fontSize: 15, fontWeight: '800', color: '#92400E', marginBottom: 4 }}>
                  🏆 Tournament Role Multipliers Matrix
                </Text>
                <Text style={{ ...typography.caption, color: '#78350F', lineHeight: 20 }}>
                  • <Text style={{ fontWeight: '800' }}>Title Sponsor: 3.0X</Text> Points on R2R, Deals, Referrals, Visitors, Attendance &amp; Misc{'\n'}
                  • <Text style={{ fontWeight: '800' }}>Team Sponsor: 2.0X</Text> Points on R2R, Deals, Referrals, Visitors, Attendance &amp; Misc{'\n'}
                  • <Text style={{ fontWeight: '800' }}>Commissioner: 1.5X</Text> Points on R2R, Deals, Referrals, Visitors, Attendance &amp; Misc{'\n'}
                  • <Text style={{ fontWeight: '800' }}>Regular Player / Member: 1.0X</Text> Base Points
                </Text>
              </View>

              {/* Section 1: B-2-B */}
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.primary, marginBottom: 6 }}>
                1. B-2-B (1-on-1 Meetings)
              </Text>
              <View style={{ backgroundColor: '#F8FAFC', padding: spacing.sm, borderRadius: borderRadius.sm, marginBottom: spacing.md, gap: 4 }}>
                <Text style={{ fontSize: 13 }}>• Standard B-2-B: <Text style={{ fontWeight: '700' }}>100 PTS</Text> (3X: 300, 2X: 200, 1.5X: 150)</Text>
                <Text style={{ fontSize: 13 }}>• Cross Team B-2-B: <Text style={{ fontWeight: '700' }}>200 PTS</Text> (3X: 600, 2X: 400, 1.5X: 300)</Text>
                <Text style={{ fontSize: 13 }}>• Cross Chapter B-2-B: <Text style={{ fontWeight: '700' }}>500 PTS</Text> (3X: 1,500, 2X: 1,000, 1.5X: 750)</Text>
                <Text style={{ fontSize: 13 }}>• Intercities Members B-2-B: <Text style={{ fontWeight: '700' }}>1,000 PTS</Text> (3X: 3,000, 2X: 2,000, 1.5X: 1,500)</Text>
                <Text style={{ fontSize: 13, color: colors.error }}>• "0" B-2-B in a week penalty: <Text style={{ fontWeight: '700' }}>-200 PTS</Text> (3X: -600, 2X: -400, 1.5X: -300)</Text>
              </View>

              {/* Section 2: Visitors & Inductions */}
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.primary, marginBottom: 6 }}>
                2. Visitors &amp; Inductions
              </Text>
              <View style={{ backgroundColor: '#F8FAFC', padding: spacing.sm, borderRadius: borderRadius.sm, marginBottom: spacing.md, gap: 4 }}>
                <Text style={{ fontSize: 13 }}>• Visitors: <Text style={{ fontWeight: '700' }}>2,000 PTS</Text> (3X: 6,000, 2X: 4,000, 1.5X: 3,000)</Text>
                <Text style={{ fontSize: 13 }}>• Visitors with Induction after 72 Hours: <Text style={{ fontWeight: '700' }}>5,000 PTS</Text> (3X: 15,000, 2X: 10,000, 1.5X: 7,500)</Text>
                <Text style={{ fontSize: 13 }}>• Induction in 72 Hours from Meeting: <Text style={{ fontWeight: '700' }}>10,000 PTS</Text> (3X: 30,000, 2X: 20,000, 1.5X: 15,000)</Text>
              </View>

              {/* Section 3: Inside Business Deals */}
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.primary, marginBottom: 6 }}>
                3. Business Deals (By B-2-B, Leads, Ask)
              </Text>
              <View style={{ backgroundColor: '#F8FAFC', padding: spacing.sm, borderRadius: borderRadius.sm, marginBottom: spacing.md, gap: 4 }}>
                <Text style={{ fontSize: 13 }}>• Up-to ₹5,000: <Text style={{ fontWeight: '700' }}>500 PTS</Text> (3X: 1,500, 2X: 1,000, 1.5X: 750)</Text>
                <Text style={{ fontSize: 13 }}>• ₹5,001 to ₹50,000: <Text style={{ fontWeight: '700' }}>1,000 PTS</Text> (3X: 3,000, 2X: 2,000, 1.5X: 1,500)</Text>
                <Text style={{ fontSize: 13 }}>• ₹50,001 to ₹1,00,000: <Text style={{ fontWeight: '700' }}>2,000 PTS</Text> (3X: 6,000, 2X: 4,000, 1.5X: 3,000)</Text>
                <Text style={{ fontSize: 13 }}>• ₹1,00,001 to ₹10,00,000: <Text style={{ fontWeight: '700' }}>5,000 PTS</Text> (3X: 15,000, 2X: 10,000, 1.5X: 7,500)</Text>
                <Text style={{ fontSize: 13 }}>• Above ₹10,00,001: <Text style={{ fontWeight: '700' }}>10,000 PTS</Text> (3X: 30,000, 2X: 20,000, 1.5X: 15,000)</Text>
              </View>

              {/* Section 4: Referrals */}
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.primary, marginBottom: 6 }}>
                4. Referrals Given
              </Text>
              <View style={{ backgroundColor: '#F8FAFC', padding: spacing.sm, borderRadius: borderRadius.sm, marginBottom: spacing.md, gap: 4 }}>
                <Text style={{ fontSize: 13 }}>• Referral Given: <Text style={{ fontWeight: '700' }}>100 PTS</Text> (3X: 300, 2X: 200, 1.5X: 150)</Text>
                <Text style={{ fontSize: 13 }}>• Referral with Deal Done: <Text style={{ fontWeight: '700' }}>1,000 PTS</Text> (3X: 3,000, 2X: 2,000, 1.5X: 1,500)</Text>
                <Text style={{ fontSize: 13, color: colors.error }}>• No referral given in a week penalty: <Text style={{ fontWeight: '700' }}>-500 PTS</Text> (3X: -1,500, 2X: -1,000, 1.5X: -750)</Text>
              </View>

              {/* Section 5: Referral Business Points */}
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.primary, marginBottom: 6 }}>
                5. Referral Business Points
              </Text>
              <View style={{ backgroundColor: '#F8FAFC', padding: spacing.sm, borderRadius: borderRadius.sm, marginBottom: spacing.md, gap: 4 }}>
                <Text style={{ fontSize: 13 }}>• Up-to ₹5,000: <Text style={{ fontWeight: '700' }}>1,000 PTS</Text> (3X: 3,000, 2X: 2,000, 1.5X: 1,500)</Text>
                <Text style={{ fontSize: 13 }}>• ₹5,001 to ₹50,000: <Text style={{ fontWeight: '700' }}>2,000 PTS</Text> (3X: 6,000, 2X: 4,000, 1.5X: 3,000)</Text>
                <Text style={{ fontSize: 13 }}>• ₹50,001 to ₹1,00,000: <Text style={{ fontWeight: '700' }}>5,000 PTS</Text> (3X: 15,000, 2X: 10,000, 1.5X: 7,500)</Text>
                <Text style={{ fontSize: 13 }}>• ₹1,00,001 to ₹10,00,000: <Text style={{ fontWeight: '700' }}>10,000 PTS</Text> (3X: 30,000, 2X: 20,000, 1.5X: 15,000)</Text>
                <Text style={{ fontSize: 13 }}>• Above ₹10,00,001: <Text style={{ fontWeight: '700' }}>20,000 PTS</Text> (3X: 60,000, 2X: 40,000, 1.5X: 30,000)</Text>
              </View>

              {/* Section 6: Chapter Meeting Attendance & Penalties */}
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.primary, marginBottom: 6 }}>
                6. Chapter Meeting Attendance &amp; Penalties
              </Text>
              <View style={{ backgroundColor: '#F8FAFC', padding: spacing.sm, borderRadius: borderRadius.sm, marginBottom: spacing.md, gap: 4 }}>
                <Text style={{ fontSize: 13 }}>• Meeting Attendance: <Text style={{ fontWeight: '700', color: colors.success }}>+1,000 PTS</Text> (3X: 3,000, 2X: 2,000, 1.5X: 1,500)</Text>
                <Text style={{ fontSize: 13 }}>• Substitute Present: <Text style={{ fontWeight: '700', color: colors.info }}>+500 PTS</Text> (3X: 1,500, 2X: 1,000, 1.5X: 750)</Text>
                <Text style={{ fontSize: 13, color: colors.error }}>• Meeting Absent: <Text style={{ fontWeight: '700' }}>-2,000 PTS</Text> (3X: -6,000, 2X: -4,000, 1.5X: -3,000)</Text>
                <Text style={{ fontSize: 13, color: colors.error }}>• Attending after 7:30 AM: <Text style={{ fontWeight: '700' }}>-300 PTS</Text> (3X: -900, 2X: -600, 1.5X: -450)</Text>
                <Text style={{ fontSize: 13, color: colors.error }}>• Attending after 7:45 AM: <Text style={{ fontWeight: '700' }}>-700 PTS</Text> (3X: -2,100, 2X: -1,400, 1.5X: -1,050)</Text>
                <Text style={{ fontSize: 13, color: colors.error }}>• Attending without Badge: <Text style={{ fontWeight: '700' }}>-500 PTS</Text> (3X: -1,500, 2X: -1,000, 1.5X: -750)</Text>
                <Text style={{ fontSize: 13, color: colors.error }}>• Attending without Dress Code: <Text style={{ fontWeight: '700' }}>-500 PTS</Text> (3X: -1,500, 2X: -1,000, 1.5X: -750)</Text>
                <Text style={{ fontSize: 13, color: colors.error }}>• Without Badge &amp; Dress Code: <Text style={{ fontWeight: '700' }}>-1,000 PTS</Text> (3X: -3,000, 2X: -2,000, 1.5X: -1,500)</Text>
              </View>

              {/* Section 7: Cross Team Meeting */}
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.primary, marginBottom: 6 }}>
                7. Cross Team Meeting (Once in a Fortnight)
              </Text>
              <View style={{ backgroundColor: '#F8FAFC', padding: spacing.sm, borderRadius: borderRadius.sm, marginBottom: spacing.md, gap: 4 }}>
                <Text style={{ fontSize: 13 }}>• 100% Attendance: <Text style={{ fontWeight: '700', color: colors.success }}>+6,000 PTS</Text></Text>
                <Text style={{ fontSize: 13 }}>• 70% to 99% Attendance: <Text style={{ fontWeight: '700', color: colors.success }}>+3,000 PTS</Text></Text>
                <Text style={{ fontSize: 13 }}>• 50% to 70% Attendance: <Text style={{ fontWeight: '700' }}>+1,500 PTS</Text></Text>
                <Text style={{ fontSize: 13, color: colors.error }}>• Less than 50% Attendance: <Text style={{ fontWeight: '700' }}>-3,000 PTS</Text></Text>
              </View>

              {/* Section 8: Misc Activities */}
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.primary, marginBottom: 6 }}>
                8. Miscellaneous Activities
              </Text>
              <View style={{ backgroundColor: '#F8FAFC', padding: spacing.sm, borderRadius: borderRadius.sm, marginBottom: spacing.md, gap: 4 }}>
                <Text style={{ fontSize: 13 }}>• Picnic Presence: <Text style={{ fontWeight: '700' }}>5,000 PTS</Text> (3X: 15,000, 2X: 10,000, 1.5X: 7,500)</Text>
                <Text style={{ fontSize: 13 }}>• Social Event: <Text style={{ fontWeight: '700' }}>2,500 PTS</Text> (3X: 7,500, 2X: 5,000, 1.5X: 3,750)</Text>
                <Text style={{ fontSize: 13 }}>• Sports Event: <Text style={{ fontWeight: '700' }}>2,000 PTS</Text> (3X: 6,000, 2X: 4,000, 1.5X: 3,000)</Text>
                <Text style={{ fontSize: 13 }}>• Know My Business: <Text style={{ fontWeight: '700' }}>1,000 PTS</Text> (3X: 3,000, 2X: 2,000, 1.5X: 1,500)</Text>
                <Text style={{ fontSize: 13 }}>• Foodie Friday: <Text style={{ fontWeight: '700' }}>500 PTS</Text> (3X: 1,500, 2X: 1,000, 1.5X: 750)</Text>
                <Text style={{ fontSize: 13 }}>• Chai Pe Charcha: <Text style={{ fontWeight: '700' }}>500 PTS</Text> (3X: 1,500, 2X: 1,000, 1.5X: 750)</Text>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScreenWrapper>
  );
};

export default GameScreen;

const styles = StyleSheet.create({
  sponsorBanner: {
    backgroundColor: '#FEF3C7',
    borderBottomWidth: 1,
    borderBottomColor: '#FDE68A',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  sponsorBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  sponsorBadgeText: {
    ...typography.captionSmall,
    color: '#92400E',
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  sponsorContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  sponsorLogo: {
    width: 44,
    height: 44,
    borderRadius: borderRadius.sm,
  },
  sponsorTitle: {
    ...typography.bodySmallMedium,
    color: colors.text,
    fontWeight: '700',
  },
  sponsorBusiness: {
    ...typography.caption,
    color: '#92400E',
  },
  eliminationCard: {
    backgroundColor: '#1E1B4B',
    margin: spacing.lg,
    borderRadius: borderRadius.lg,
    padding: spacing.lg,
    alignItems: 'center',
    ...shadows.md,
  },
  eliminationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: spacing.sm,
  },
  eliminationTitle: {
    ...typography.captionMedium,
    color: '#FCA5A5',
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  timerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginVertical: spacing.xs,
  },
  timerBlock: {
    backgroundColor: '#312E81',
    borderRadius: borderRadius.md,
    paddingHorizontal: 12,
    paddingVertical: 6,
    alignItems: 'center',
    minWidth: 54,
  },
  timerNumber: {
    ...typography.h2,
    color: '#FDE68A',
    fontWeight: '800',
  },
  timerLabel: {
    ...typography.captionSmall,
    color: '#C7D2FE',
  },
  timerColon: {
    ...typography.h3,
    color: '#FDE68A',
    fontWeight: '700',
  },
  eliminationHint: {
    ...typography.captionSmall,
    color: '#E0E7FF',
    textAlign: 'center',
    marginTop: spacing.sm,
    lineHeight: 16,
  },
  tabBar: {
    flexDirection: 'row',
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    backgroundColor: colors.surfaceVariant,
    borderRadius: borderRadius.md,
    padding: 4,
    gap: 4,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: borderRadius.sm,
  },
  tabActive: {
    backgroundColor: colors.primary,
    ...shadows.sm,
  },
  tabText: {
    ...typography.captionMedium,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  tabTextActive: {
    color: '#FFFFFF',
  },
  contentWrap: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing['4xl'],
  },
  standingsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  sectionHeading: {
    ...typography.h3,
    color: colors.text,
  },
  sectionSubtitle: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: spacing.md,
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.success,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: borderRadius.md,
  },
  exportBtnText: {
    ...typography.captionSmall,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  teamCard: {
    marginBottom: spacing.md,
    padding: spacing.md,
  },
  eliminatedTeamCard: {
    opacity: 0.6,
    backgroundColor: '#F1F5F9',
  },
  myTeamCard: {
    borderWidth: 2,
    borderColor: colors.primary,
  },
  teamCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rankBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
  },
  rankGold: { backgroundColor: '#FDE68A' },
  rankSilver: { backgroundColor: '#E2E8F0' },
  rankBronze: { backgroundColor: '#FED7AA' },
  rankDefault: { backgroundColor: '#F1F5F9' },
  rankText: {
    ...typography.bodySmallMedium,
    fontWeight: '800',
    color: colors.text,
  },
  teamName: {
    ...typography.bodySemiBold,
    color: colors.text,
  },
  myTeamBadge: {
    backgroundColor: colors.primaryFaded,
    color: colors.primary,
    fontSize: 10,
    fontWeight: '800',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: borderRadius.sm,
  },
  eliminatedBadge: {
    backgroundColor: '#FEE2E2',
    color: '#DC2626',
    fontSize: 10,
    fontWeight: '800',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: borderRadius.sm,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  metaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: borderRadius.full,
  },
  metaPillText: {
    ...typography.captionSmall,
    color: colors.textSecondary,
    fontSize: 11,
  },
  pointsBlock: {
    alignItems: 'flex-end',
    marginLeft: 8,
  },
  pointsNumber: {
    ...typography.h3,
    color: colors.primary,
    fontWeight: '800',
  },
  pointsLabel: {
    ...typography.captionSmall,
    color: colors.textTertiary,
  },
  emptyText: {
    ...typography.bodySmall,
    color: colors.textTertiary,
    fontStyle: 'italic',
    textAlign: 'center',
    marginTop: 20,
  },
  twistCard: {
    marginBottom: spacing.md,
    padding: spacing.md,
    borderLeftWidth: 4,
    borderLeftColor: '#F59E0B',
  },
  twistHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  twistTitle: {
    ...typography.bodySemiBold,
    color: colors.text,
  },
  twistDesc: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 4,
  },
  twistPointsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: borderRadius.sm,
  },
  twistPointsText: {
    ...typography.captionSmall,
    color: '#92400E',
    fontWeight: '800',
  },
  submitTwistBtn: {
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: borderRadius.md,
    marginTop: spacing.md,
  },
  submitTwistBtnText: {
    ...typography.captionMedium,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  submissionCard: {
    marginBottom: spacing.sm,
    padding: spacing.md,
  },
  submissionTitle: {
    ...typography.bodySmallMedium,
    color: colors.text,
    fontWeight: '700',
  },
  subStatusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: borderRadius.sm,
  },
  statusSuccess: { backgroundColor: '#DCFCE7' },
  statusError: { backgroundColor: '#FEE2E2' },
  statusWarning: { backgroundColor: '#FEF3C7' },
  subStatusText: {
    ...typography.captionSmall,
    fontWeight: '800',
    fontSize: 10,
  },
  submissionProof: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 4,
  },
  reviewNoteText: {
    ...typography.captionSmall,
    color: colors.primary,
    fontStyle: 'italic',
    marginTop: 4,
  },
  myPointsCard: {
    backgroundColor: colors.primary,
    borderRadius: borderRadius.lg,
    padding: spacing.xl,
    alignItems: 'center',
    ...shadows.md,
  },
  myPointsCardLabel: {
    ...typography.captionMedium,
    color: '#FDE68A',
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  myPointsCardNumber: {
    fontSize: 48,
    fontWeight: '900',
    color: '#FFFFFF',
    marginVertical: 4,
  },
  myPointsCardTeam: {
    ...typography.caption,
    color: '#FFFFFF',
    opacity: 0.9,
  },
  miscCard: {
    marginBottom: spacing.sm,
    padding: spacing.md,
  },
  miscReason: {
    ...typography.bodySmallMedium,
    color: colors.text,
    fontWeight: '600',
  },
  miscGrantedBy: {
    ...typography.captionSmall,
    color: colors.primary,
    marginTop: 2,
  },
  miscDate: {
    ...typography.captionSmall,
    color: colors.textTertiary,
  },
  miscPointsTag: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: borderRadius.full,
  },
  miscPointsTagText: {
    ...typography.bodySmallMedium,
    color: colors.success,
    fontWeight: '800',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: borderRadius.xl,
    padding: spacing.xl,
    width: '100%',
    maxWidth: 500,
    ...shadows.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  modalTitle: {
    ...typography.h3,
    color: colors.text,
  },
  modalDesc: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  modalPointsBadge: {
    ...typography.captionMedium,
    color: '#B45309',
    fontWeight: '700',
    marginBottom: spacing.md,
  },
  modalInputLabel: {
    ...typography.captionMedium,
    color: colors.text,
    fontWeight: '700',
    marginBottom: 4,
    marginTop: spacing.sm,
  },
  modalTextInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: borderRadius.md,
    padding: spacing.md,
    ...typography.bodySmall,
    color: colors.text,
    textAlignVertical: 'top',
    height: 90,
  },
  modalInputSingle: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    ...typography.bodySmall,
    color: colors.text,
  },
  modalActionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.md,
    marginTop: spacing.xl,
  },
  draftBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    justifyContent: 'center',
  },
  draftBtnText: {
    ...typography.bodySmallMedium,
    color: colors.textSecondary,
  },
  submitBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: borderRadius.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitBtnText: {
    ...typography.bodySmallMedium,
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
