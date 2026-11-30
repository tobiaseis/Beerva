import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { ArrowLeft, Bell, BellOff, CalendarCheck, LogOut, ShieldCheck, X } from 'lucide-react-native';
import { getCurrentUserId } from '../lib/authSession';
import { confirmDestructive, showAlert } from '../lib/dialogs';
import {
  disablePushNotifications,
  enablePushNotifications,
  getPushPermissionStatus,
  getPushSupportInfo,
  isCurrentlySubscribed,
} from '../lib/pushNotifications';
import { supabase } from '../lib/supabase';
import { colors } from '../theme/colors';
import { radius } from '../theme/layout';
import { typography } from '../theme/typography';
import { usePwaParityInsets } from '../theme/usePwaParityInsets';

type SettingsProfile = {
  id: string;
  is_admin?: boolean | null;
  engagement_pushes_enabled?: boolean | null;
};

// Notification switches, admin tools and log out. These used to sit at the
// bottom of the profile; they moved here so Me is about you, not settings.
export const SettingsScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { screenTopBarPaddingTop } = usePwaParityInsets();

  const [profile, setProfile] = useState<SettingsProfile | null>(null);
  const [pushSupported, setPushSupported] = useState(false);
  const [pushUnsupportedReason, setPushUnsupportedReason] = useState<string | null>(null);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [engagementBusy, setEngagementBusy] = useState(false);
  const [pushReminderHintVisible, setPushReminderHintVisible] = useState(false);
  const showPushReminderHint = Boolean(route?.params?.showPushReminderHint);

  useEffect(() => {
    if (!showPushReminderHint) return;

    setPushReminderHintVisible(true);
    navigation.setParams({ showPushReminderHint: undefined });
  }, [navigation, showPushReminderHint]);

  const refreshPushState = useCallback(async () => {
    const support = getPushSupportInfo();
    setPushSupported(support.supported);
    setPushUnsupportedReason(support.supported ? null : support.reason || null);
    if (!support.supported) {
      setPushSubscribed(false);
      return;
    }
    setPushSubscribed(await isCurrentlySubscribed());
  }, []);

  const loadProfile = useCallback(async () => {
    const userId = await getCurrentUserId();
    if (!userId) return;
    const { data, error } = await supabase
      .from('profiles')
      .select('id, is_admin, engagement_pushes_enabled')
      .eq('id', userId)
      .maybeSingle();
    if (error) {
      console.error('Settings profile load error:', error);
      return;
    }
    setProfile((data as SettingsProfile | null) || { id: userId });
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadProfile();
      refreshPushState();
    }, [loadProfile, refreshPushState])
  );

  const togglePush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      if (pushSubscribed) {
        await disablePushNotifications();
        setPushSubscribed(false);
        showAlert('Push notifications off', 'You will no longer get push alerts on this device.');
      } else {
        const result = await enablePushNotifications();
        if (result.ok) {
          setPushSubscribed(true);
          setPushReminderHintVisible(false);
          showAlert('Push notifications on', 'We\'ll buzz you when someone cheers or invites you.');
        } else {
          const status = getPushPermissionStatus();
          if (status === 'denied') {
            showAlert(
              'Notifications blocked',
              'Notifications are blocked for Beerva. Re-enable them in your device or browser settings, then try again.'
            );
          } else {
            showAlert('Could not enable push', result.reason || 'Please try again.');
          }
        }
      }
    } finally {
      setPushBusy(false);
    }
  };

  const engagementPushesEnabled = profile?.engagement_pushes_enabled !== false;

  const toggleEngagementPushes = async () => {
    if (!profile?.id || engagementBusy) return;
    const next = !engagementPushesEnabled;
    setEngagementBusy(true);
    setProfile((current) => (current ? { ...current, engagement_pushes_enabled: next } : current));
    const { error } = await supabase
      .from('profiles')
      .update({ engagement_pushes_enabled: next })
      .eq('id', profile.id);
    if (error) {
      console.error('Engagement push preference error:', error);
      setProfile((current) => (current ? { ...current, engagement_pushes_enabled: !next } : current));
      showAlert('Could not save', 'Try again in a moment.');
    }
    setEngagementBusy(false);
  };

  const handleLogout = () => {
    confirmDestructive('Log out', 'Are you sure you want to log out?', 'Log out', () => {
      supabase.auth.signOut();
    });
  };

  return (
    <View style={styles.container}>
      <View style={[styles.topBar, { paddingTop: screenTopBarPaddingTop }]}>
        <TouchableOpacity
          style={styles.iconButton}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ArrowLeft color={colors.text} size={21} />
        </TouchableOpacity>
        <Text style={styles.screenTitle}>Settings</Text>
        <View style={styles.iconButtonPlaceholder} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.sectionTitle}>Notifications</Text>

        {pushReminderHintVisible && pushSupported && !pushSubscribed ? (
          <View style={styles.pushReminderHint}>
            <Bell color={colors.primary} size={18} />
            <View style={styles.pushReminderHintTextWrap}>
              <Text style={styles.pushReminderHintTitle}>This is the button</Text>
              <Text style={styles.pushReminderHintText}>Tap it here whenever you want Beerva to buzz you about cheers, comments, invites, and updates.</Text>
            </View>
            <TouchableOpacity
              style={styles.pushReminderHintClose}
              onPress={() => setPushReminderHintVisible(false)}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Hide push notification hint"
            >
              <X color={colors.textMuted} size={16} />
            </TouchableOpacity>
          </View>
        ) : null}

        {pushSupported ? (
          <TouchableOpacity
            style={[styles.row, pushSubscribed ? styles.rowOn : null]}
            onPress={togglePush}
            disabled={pushBusy}
            activeOpacity={0.75}
            accessibilityRole="switch"
            accessibilityState={{ checked: pushSubscribed, disabled: pushBusy }}
            accessibilityLabel="Push notifications"
          >
            {pushSubscribed ? <Bell color={colors.primary} size={20} /> : <BellOff color={colors.textMuted} size={20} />}
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>
                {pushBusy ? 'Working…' : pushSubscribed ? 'Push notifications on' : 'Push notifications off'}
              </Text>
              <Text style={styles.rowHint}>Cheers, comments, invites and mates heading out.</Text>
            </View>
          </TouchableOpacity>
        ) : pushUnsupportedReason ? (
          <View style={styles.row}>
            <BellOff color={colors.textMuted} size={20} />
            <Text style={[styles.rowHint, styles.rowText]}>{pushUnsupportedReason}</Text>
          </View>
        ) : null}

        <TouchableOpacity
          style={[styles.row, engagementPushesEnabled ? styles.rowOn : null]}
          onPress={toggleEngagementPushes}
          disabled={engagementBusy || !profile}
          activeOpacity={0.75}
          accessibilityRole="switch"
          accessibilityState={{ checked: engagementPushesEnabled, disabled: engagementBusy }}
          accessibilityLabel="Weekend reminders & weekly recap"
        >
          <CalendarCheck color={engagementPushesEnabled ? colors.primary : colors.textMuted} size={20} />
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>
              {engagementPushesEnabled ? 'Weekend reminders & weekly recap on' : 'Weekend reminders & weekly recap off'}
            </Text>
            <Text style={styles.rowHint}>A Friday nudge if you haven't been out yet, and your week on Sunday evening.</Text>
          </View>
        </TouchableOpacity>

        <Text style={styles.sectionTitle}>Account</Text>

        {profile?.is_admin === true ? (
          <TouchableOpacity
            style={styles.row}
            onPress={() => navigation.navigate('AdminTools')}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Open admin tools"
          >
            <ShieldCheck color={colors.primary} size={20} />
            <Text style={[styles.rowTitle, styles.rowText]}>Admin tools</Text>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity
          style={styles.row}
          onPress={handleLogout}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel="Log out"
        >
          <LogOut color={colors.danger} size={20} />
          <Text style={[styles.rowTitle, styles.rowText, styles.logoutText]}>Log out</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topBar: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  screenTitle: {
    ...typography.h3,
    fontSize: 18,
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  iconButtonPlaceholder: {
    width: 38,
    height: 38,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
    gap: 10,
  },
  sectionTitle: {
    ...typography.h2,
    marginTop: 12,
    marginBottom: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
  },
  rowOn: {
    backgroundColor: colors.primarySoft,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    ...typography.body,
    color: colors.text,
    fontWeight: '700',
  },
  rowHint: {
    ...typography.caption,
    marginTop: 2,
  },
  logoutText: {
    color: colors.danger,
  },
  pushReminderHint: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
  },
  pushReminderHintTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  pushReminderHintTitle: {
    ...typography.body,
    color: colors.primary,
    fontWeight: '900',
  },
  pushReminderHintText: {
    ...typography.caption,
    color: colors.text,
    lineHeight: 18,
    marginTop: 3,
  },
  pushReminderHintClose: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
});
