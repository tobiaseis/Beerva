import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Swords } from 'lucide-react-native';

import { CachedImage } from '../CachedImage';
import { showAlert } from '../../lib/dialogs';
import type { MateChallengeMemberStatus } from '../../lib/mateChallenges';
import { buildMateChallengeCopy, MateChallengeMetadata } from '../../../supabase/functions/_shared/mateChallengeCopy';
import { colors } from '../../theme/colors';
import { radius } from '../../theme/layout';
import { fontFamily, typography } from '../../theme/typography';

export type MateChallengeNotification = {
  id: string;
  type: string;
  actor_id: string | null;
  reference_id: string | null;
  metadata: unknown;
  read: boolean;
  profiles: { username: string | null; avatar_url: string | null } | null;
};

type MateChallengeNotificationCardProps = {
  item: MateChallengeNotification;
  // Your answer so far to this challenge, for invites.
  status: MateChallengeMemberStatus | null;
  timeAgo: string;
  onOpen: (challengeId: string) => void;
  onRespond: (challengeId: string, response: 'in' | 'declined') => Promise<void>;
};

// A challenge in the notifications list, worded exactly like its push.
// Invites can be answered right here.
export const MateChallengeNotificationCard = ({ item, status, timeAgo, onOpen, onRespond }: MateChallengeNotificationCardProps) => {
  const [busy, setBusy] = useState<'in' | 'declined' | null>(null);
  const actorName = item.profiles?.username || 'A mate';
  const metadata = item.metadata as MateChallengeMetadata | null;
  const copy = buildMateChallengeCopy(item.type, actorName, metadata);
  const challengeId = item.reference_id;
  const isInvite = item.type === 'mate_challenge_invite';
  const canRespond = isInvite && status === 'invited' && Boolean(challengeId);
  const answered = isInvite && (status === 'in' || status === 'declined') ? status : null;

  const respond = async (response: 'in' | 'declined') => {
    if (!challengeId) return;
    setBusy(response);
    try {
      await onRespond(challengeId, response);
    } catch (error) {
      showAlert('Could not answer the challenge', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={[styles.card, !item.read ? styles.unread : null]}>
      <CachedImage
        uri={item.profiles?.avatar_url}
        fallbackUri={`https://i.pravatar.cc/150?u=${item.actor_id || item.id}`}
        style={styles.avatar}
        recyclingKey={`mate-note-${item.actor_id || item.id}-${item.profiles?.avatar_url || 'fallback'}`}
        accessibilityLabel={`${actorName}'s avatar`}
      />
      <View style={styles.content}>
        <Text style={styles.title}>{copy.title}</Text>
        <Text style={styles.body}>{copy.body}</Text>
        <Text style={styles.time}>{timeAgo}</Text>
        {canRespond ? (
          <View style={styles.actions}>
            <Pressable
              style={[styles.button, styles.primary]}
              onPress={() => respond('in')}
              disabled={busy !== null}
              accessibilityRole="button"
              accessibilityLabel={`Game on: join ${metadata?.challenge_title || 'the challenge'}`}
              accessibilityState={{ disabled: busy !== null }}
            >
              {busy === 'in' ? <ActivityIndicator color={colors.onPrimary} size="small" /> : <Text style={styles.primaryText}>Game on</Text>}
            </Pressable>
            <Pressable
              style={[styles.button, styles.quiet]}
              onPress={() => respond('declined')}
              disabled={busy !== null}
              accessibilityRole="button"
              accessibilityLabel="Not tonight"
              accessibilityState={{ disabled: busy !== null }}
            >
              {busy === 'declined' ? <ActivityIndicator color={colors.text} size="small" /> : <Text style={styles.quietText}>Not tonight</Text>}
            </Pressable>
          </View>
        ) : null}
        {answered ? <Text style={styles.answered}>{answered === 'in' ? "You're in." : 'You passed on this one.'}</Text> : null}
        {challengeId ? (
          <Pressable
            style={styles.openButton}
            onPress={() => onOpen(challengeId)}
            accessibilityRole="button"
            accessibilityLabel="Open the challenge"
          >
            <Swords color={colors.primary} size={16} />
            <Text style={styles.openText}>Open challenge</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: radius.xl,
    backgroundColor: colors.card,
  },
  unread: {
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  content: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  title: {
    ...typography.body,
    fontFamily: fontFamily.bodyBold,
  },
  body: {
    ...typography.body,
  },
  time: {
    ...typography.caption,
    fontSize: 13,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  button: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: {
    backgroundColor: colors.primary,
  },
  primaryText: {
    ...typography.body,
    fontFamily: fontFamily.bodyBold,
    color: colors.onPrimary,
  },
  quiet: {
    borderWidth: 1,
    borderColor: colors.border,
  },
  quietText: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
  },
  answered: {
    ...typography.caption,
    color: colors.text,
  },
  openButton: {
    minHeight: 44,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  openText: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.text,
  },
});
