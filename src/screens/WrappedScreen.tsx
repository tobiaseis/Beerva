import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StatusBar, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';

import { CardShell } from '../components/wrapped/CardShell';
import { WrappedCardProvider } from '../components/wrapped/WrappedCardContext';
import { PlayerButton, WrappedPlayer } from '../components/wrapped/WrappedPlayer';
import { Body, Head } from '../components/wrapped/WrappedText';
import { getWrappedCardSize, wrappedColors } from '../components/wrapped/wrappedTheme';
import { getCurrentUserId } from '../lib/authSession';
import { useReducedMotion } from '../lib/useReducedMotion';
import { loadWrapped, WrappedLoad } from '../lib/wrappedApi';
import { fontFamily } from '../theme/typography';

type ScreenState = { status: 'loading' } | WrappedLoad;

const MessageCard = ({ title, body, onClose, action }: {
  title: string;
  body: string;
  onClose: () => void;
  action?: { label: string; onPress: () => void };
}) => (
  <CardShell kind="share">
    <View style={styles.messageClose}>
      <PlayerButton label="Close Wrapped" color={wrappedColors.foam} onPress={onClose}>
        <X color={wrappedColors.foam} size={20} strokeWidth={2.5} />
      </PlayerButton>
    </View>
    <View style={styles.message}>
      <Head accessibilityRole="header">{title}</Head>
      <Body>{body}</Body>
      {action ? (
        <Pressable
          accessibilityRole="button"
          onPress={action.onPress}
          style={({ pressed }) => [styles.action, { opacity: pressed ? 0.75 : 1 }]}
        >
          <Head style={styles.actionLabel}>{action.label}</Head>
        </Pressable>
      ) : null}
    </View>
  </CardShell>
);

export const WrappedScreen = () => {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const [state, setState] = useState<ScreenState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    getCurrentUserId()
      .then((userId) => (userId ? loadWrapped(userId) : { status: 'closed' as const }))
      .then((next) => {
        if (!cancelled) setState(next);
      })
      .catch((error) => {
        if (!cancelled) setState({ status: 'error', error });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const close = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('MainTabs');
  }, [navigation]);

  const card = getWrappedCardSize(
    window.width - insets.left - insets.right,
    window.height - insets.top - insets.bottom
  );

  let content: React.ReactNode;
  if (state.status === 'loading' || (state.status === 'ready' && state.wrapped.eligible)) {
    content = (
      <WrappedPlayer
        wrapped={state.status === 'ready' ? state.wrapped : null}
        width={card.width}
        height={card.height}
        reduceMotion={reduceMotion}
        onClose={close}
      />
    );
  } else {
    const message = state.status === 'ready'
      ? { title: 'Not enough nights for a Wrapped yet.', body: 'Three nights out in 2026 unlocks it. It updates every Monday.' }
      : state.status === 'closed'
        ? { title: 'Beerva Wrapped opens on Monday 14 December.', body: 'Your year in pints, ready to share.' }
        : { title: 'Your Wrapped didn’t load.', body: 'Check your connection and try again.' };
    content = (
      <WrappedCardProvider width={card.width} reduceMotion={reduceMotion}>
        <View style={[styles.messageFrame, { width: card.width, height: card.height }]}>
          <MessageCard
            title={message.title}
            body={message.body}
            onClose={close}
            action={state.status === 'error' ? { label: 'Try again', onPress: () => setAttempt((value) => value + 1) } : undefined}
          />
        </View>
      </WrappedCardProvider>
    );
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <StatusBar barStyle="light-content" />
      {content}
    </View>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: wrappedColors.stout,
    alignItems: 'center',
    justifyContent: 'center',
  },
  messageFrame: {
    overflow: 'hidden',
  },
  messageClose: {
    position: 'absolute',
    top: 10,
    right: 10,
  },
  message: {
    marginTop: 'auto',
    marginBottom: 'auto',
    gap: 16,
  },
  action: {
    alignSelf: 'flex-start',
    height: 48,
    paddingHorizontal: 24,
    borderRadius: 24,
    backgroundColor: wrappedColors.foam,
    justifyContent: 'center',
  },
  actionLabel: {
    color: wrappedColors.ink,
    fontFamily: fontFamily.display,
    fontSize: 20,
    lineHeight: 22,
  },
});
