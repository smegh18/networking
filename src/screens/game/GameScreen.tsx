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
import { useMyRecords, useDirectory } from '../../hooks/useMemberData';
import { colors, typography, spacing, borderRadius, shadows } from '../../theme';
import {
  getActiveGameTournament,
  JAY_THAKAR_EMAIL,
  JAY_THAKAR_NAME,
} from '../../services/firebase/game';
import { setRecord, updateRecord } from '../../services/firebase/realtimeDb';
import { ROLE_MULTIPLIERS } from '../../services/firebase/tournamentScoring';
import type {
  GameTournament,
  GameTeam,
  GameTwist,
  GameTwistEntry,
  GameMiscPointsEvent,
  Ad,
} from '../../types';

const BBL_POINT_STRUCTURE_IMAGES = [
  {
    id: '1',
    title: 'Page 1 - Point Matrix',
    source: require('../../../assets/bbl_point_structure_1.jpeg'),
  },
  {
    id: '2',
    title: 'Page 2 - Meetings & Misc',
    source: require('../../../assets/bbl_point_structure_2.jpeg'),
  },
];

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
  const { items: twistEntries } = useMyRecords<GameTwistEntry>('gameTwistEntries');
  const { items: miscPoints } = useMyRecords<GameMiscPointsEvent>('gameMiscPoints');
  const { items: ads } = useRealtimeCollection<Ad>('ads');
  const { items: allUsers } = useDirectory();

  // Submit Twist Entry Modal (Items 41, 45)
  const [selectedTwist, setSelectedTwist] = useState<GameTwist | null>(null);
  const [proofText, setProofText] = useState('');
  const [proofImageUrl, setProofImageUrl] = useState('');
  const [submittingEntry, setSubmittingEntry] = useState(false);
  const [rulesModalVisible, setRulesModalVisible] = useState(false);
  const [pointStructureSlideIndex, setPointStructureSlideIndex] = useState(0);

  useEffect(() => {
    getActiveGameTournament().then(setTournament);
  }, []);

  // Elimination Countdown timer (Item 40)
  useEffect(() => {
    if (!tournament?.weeklyEliminationDeadline) {
      setTimeLeft({ d: 0, h: 0, m: 0, s: 0 });
      return;
    }

    // Eliminations run on the server (tournamentCycle); this screen only counts down.
    const interval = setInterval(() => {
      const now = Date.now();
      const target = new Date(tournament.weeklyEliminationDeadline).getTime();
      const diff = Math.max(0, target - now);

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
    const banners = ads.filter((a) => a.adType !== 'fullscreen');
    return banners.find((a) => a.active && a.placement === 'game_screen') || banners.find((a) => a.active);
  }, [ads, tournament?.titleSponsorAdId, tournament?.titleSponsorName]);

  // Current user's team
  const userTeam = useMemo(() => {
    if (!currentUser?.gameTeamId && !currentUser?.uid) return null;
    return (
      teams.find((t) => t.id === currentUser?.gameTeamId) ||
      teams.find((t) => t.memberUids?.includes(currentUser?.uid || ''))
    );
  }, [teams, currentUser]);

  // Set by the tournament admin: members see only their own team's score (and no ranks, which would give it away).
  const scoresHidden = !!tournament?.hideOtherTeamScores;

  // Ranked active teams; with scores hidden: own team first, then by name.
  const rankedTeams = useMemo(() => {
    const list = [...teams];
    return list.sort((a, b) => {
      if (a.isEliminated && !b.isEliminated) return 1;
      if (!a.isEliminated && b.isEliminated) return -1;
      if (scoresHidden) {
        if (a.id === userTeam?.id) return -1;
        if (b.id === userTeam?.id) return 1;
        return (a.name || '').localeCompare(b.name || '');
      }
      return (b.points || 0) - (a.points || 0);
    });
  }, [teams, scoresHidden, userTeam?.id]);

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
        title={tournament?.name || 'BBC Tournament Game'}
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

      {/* Elimination Countdown Timer / Tournament Status Card */}
      {tournament?.status === 'completed' ? (
        <View style={[styles.eliminationCard, { borderColor: '#CBD5E1', backgroundColor: '#F8FAFC' }]}>
          <View style={styles.eliminationHeader}>
            <Ionicons name="trophy" size={20} color="#D97706" />
            <Text style={[styles.eliminationTitle, { color: '#B45309' }]}>TOURNAMENT CONCLUDED</Text>
          </View>
          <Text style={[styles.eliminationHint, { marginTop: 4, color: colors.textSecondary }]}>
            🏆 This tournament has ended. Final standings and team rankings are locked.
          </Text>
        </View>
      ) : tournament?.weeklyEliminationDeadline ? (
        <View style={styles.eliminationCard}>
          <View style={styles.eliminationHeader}>
            <Ionicons name="time" size={18} color="#EF4444" />
            <Text style={styles.eliminationTitle}>NEXT ELIMINATION CUTOFF</Text>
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
            ⚡ The lowest scoring team of each chapter at this cutoff will be eliminated! Its members join the chapter's surviving teams and take their points with them.
          </Text>
        </View>
      ) : (
        <View style={[styles.eliminationCard, { borderColor: '#E2E8F0', backgroundColor: '#F8FAFC' }]}>
          <View style={styles.eliminationHeader}>
            <Ionicons name="hourglass-outline" size={18} color={colors.primary} />
            <Text style={[styles.eliminationTitle, { color: colors.primary }]}>ELIMINATION DEADLINE</Text>
          </View>
          <Text style={[styles.eliminationHint, { marginTop: 4, color: colors.textSecondary }]}>
            Next elimination cutoff will be scheduled by the tournament admin. Keep scoring points for your team!
          </Text>
        </View>
      )}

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
              <TouchableOpacity
                style={[styles.exportBtn, { backgroundColor: '#7C3AED' }]}
                onPress={() => setRulesModalVisible(true)}
                activeOpacity={0.8}
              >
                <Ionicons name="book-outline" size={14} color="#FFFFFF" />
                <Text style={styles.exportBtnText}>Point Rules</Text>
              </TouchableOpacity>
            </View>

            {scoresHidden ? (
              <Text style={styles.emptyText}>
                Other teams' scores are hidden by the tournament organisers. You can see your own team's score.
              </Text>
            ) : null}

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
                          scoresHidden
                            ? styles.rankDefault
                            : idx === 0
                            ? styles.rankGold
                            : idx === 1
                            ? styles.rankSilver
                            : idx === 2
                            ? styles.rankBronze
                            : styles.rankDefault,
                        ]}
                      >
                        <Text style={styles.rankText}>{scoresHidden ? '—' : `#${idx + 1}`}</Text>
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
                        <Text style={styles.pointsNumber}>{scoresHidden && !isUserTeam ? '—' : team.points || 0}</Text>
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
                // latest released first (older twists have no publishedAt: use createdAt)
                .sort((a, b) => (b.publishedAt || b.createdAt || '').localeCompare(a.publishedAt || a.createdAt || ''))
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
      {/* Point Structure Rules Reference Modal (Official BBL Point Structure Images) */}
      <Modal
        visible={rulesModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setRulesModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, styles.sliderModalCard]}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="book-outline" size={20} color="#7C3AED" />
                <Text style={styles.modalTitle}>Official BBL Point Structure</Text>
              </View>
              <TouchableOpacity
                onPress={() => setRulesModalVisible(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.sliderContainer}>
              {/* Slide Switcher Header / Tabs */}
              <View style={styles.sliderTabRow}>
                {BBL_POINT_STRUCTURE_IMAGES.map((item, idx) => {
                  const isActive = pointStructureSlideIndex === idx;
                  return (
                    <TouchableOpacity
                      key={item.id}
                      style={[styles.sliderTabBtn, isActive && styles.sliderTabBtnActive]}
                      onPress={() => setPointStructureSlideIndex(idx)}
                      activeOpacity={0.7}
                    >
                      <Ionicons
                        name={isActive ? 'document-text' : 'document-text-outline'}
                        size={16}
                        color={isActive ? '#FFFFFF' : colors.textSecondary}
                      />
                      <Text style={[styles.sliderTabBtnText, isActive && styles.sliderTabBtnTextActive]}>
                        {item.title}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Main Slide Display with Left/Right Arrows */}
              <View style={styles.sliderMainView}>
                {/* Previous Button */}
                <TouchableOpacity
                  style={[
                    styles.sliderNavBtn,
                    styles.sliderNavBtnLeft,
                    pointStructureSlideIndex === 0 && styles.sliderNavBtnDisabled,
                  ]}
                  disabled={pointStructureSlideIndex === 0}
                  onPress={() => setPointStructureSlideIndex((prev) => Math.max(0, prev - 1))}
                  activeOpacity={0.7}
                  accessibilityLabel="Previous image"
                >
                  <Ionicons
                    name="chevron-back"
                    size={24}
                    color={pointStructureSlideIndex === 0 ? '#94A3B8' : '#1E293B'}
                  />
                </TouchableOpacity>

                {/* Scrollable / Zoomable Image View */}
                <ScrollView
                  style={styles.sliderImageScroll}
                  contentContainerStyle={styles.sliderImageContent}
                  maximumZoomScale={3}
                  minimumZoomScale={1}
                  showsHorizontalScrollIndicator={false}
                  showsVerticalScrollIndicator={false}
                >
                  <Image
                    source={BBL_POINT_STRUCTURE_IMAGES[pointStructureSlideIndex].source}
                    style={styles.sliderImage}
                    resizeMode="contain"
                  />
                </ScrollView>

                {/* Next Button */}
                <TouchableOpacity
                  style={[
                    styles.sliderNavBtn,
                    styles.sliderNavBtnRight,
                    pointStructureSlideIndex === BBL_POINT_STRUCTURE_IMAGES.length - 1 && styles.sliderNavBtnDisabled,
                  ]}
                  disabled={pointStructureSlideIndex === BBL_POINT_STRUCTURE_IMAGES.length - 1}
                  onPress={() =>
                    setPointStructureSlideIndex((prev) =>
                      Math.min(BBL_POINT_STRUCTURE_IMAGES.length - 1, prev + 1)
                    )
                  }
                  activeOpacity={0.7}
                  accessibilityLabel="Next image"
                >
                  <Ionicons
                    name="chevron-forward"
                    size={24}
                    color={
                      pointStructureSlideIndex === BBL_POINT_STRUCTURE_IMAGES.length - 1
                        ? '#94A3B8'
                        : '#1E293B'
                    }
                  />
                </TouchableOpacity>
              </View>

              {/* Slide Indicator Dots, Counter & Close Button */}
              <View style={styles.sliderFooter}>
                <View style={styles.sliderDotsRow}>
                  {BBL_POINT_STRUCTURE_IMAGES.map((_, idx) => (
                    <TouchableOpacity
                      key={idx}
                      onPress={() => setPointStructureSlideIndex(idx)}
                      style={[
                        styles.sliderDot,
                        pointStructureSlideIndex === idx && styles.sliderDotActive,
                      ]}
                    />
                  ))}
                </View>
                <Text style={styles.sliderCounterText}>
                  Page {pointStructureSlideIndex + 1} of {BBL_POINT_STRUCTURE_IMAGES.length}
                </Text>
                <TouchableOpacity
                  style={styles.closeRulesBtn}
                  onPress={() => setRulesModalVisible(false)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.closeRulesBtnText}>Close</Text>
                </TouchableOpacity>
              </View>
            </View>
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
  sliderModalCard: {
    maxWidth: 760,
    width: '95%',
    maxHeight: '90%',
    padding: spacing.lg,
  },
  sliderContainer: {
    alignItems: 'center',
    width: '100%',
    marginTop: spacing.sm,
  },
  sliderTabRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
    width: '100%',
    justifyContent: 'center',
    flexWrap: 'wrap',
  },
  sliderTabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  sliderTabBtnActive: {
    backgroundColor: '#7C3AED',
    borderColor: '#6D28D9',
  },
  sliderTabBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  sliderTabBtnTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  sliderMainView: {
    width: '100%',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0F172A',
    borderRadius: 12,
    overflow: 'hidden',
    paddingVertical: 8,
  },
  sliderImageScroll: {
    width: '100%',
    maxHeight: 480,
  },
  sliderImageContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  sliderImage: {
    width: '100%',
    height: 440,
    maxWidth: 720,
  },
  sliderNavBtn: {
    position: 'absolute',
    top: '50%',
    marginTop: -20,
    zIndex: 10,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
  },
  sliderNavBtnLeft: {
    left: 10,
  },
  sliderNavBtnRight: {
    right: 10,
  },
  sliderNavBtnDisabled: {
    opacity: 0.25,
  },
  sliderFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    marginTop: 12,
    paddingHorizontal: 4,
  },
  sliderDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sliderDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#CBD5E1',
  },
  sliderDotActive: {
    backgroundColor: '#7C3AED',
    width: 20,
  },
  sliderCounterText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  closeRulesBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: borderRadius.md,
  },
  closeRulesBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 12,
  },
});
