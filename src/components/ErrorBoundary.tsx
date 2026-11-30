import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Beer } from 'lucide-react-native';

import { colors } from '../theme/colors';
import { typography } from '../theme/typography';
import { radius } from '../theme/layout';

type ErrorBoundaryProps = {
  children: ReactNode;
};

type ErrorBoundaryState = {
  hasError: boolean;
  error: Error | null;
  showDetails: boolean;
};

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null, showDetails: false };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary caught:', error, info);

    // Auto-recover from deployment mismatches (old JS requesting new chunks, or vice versa)
    const isChunkError =
      error.name === 'ChunkLoadError' ||
      error.message.includes('Loading chunk') ||
      error.message.includes('Unexpected token \'<\''); // HTML fallback from Vercel

    if (isChunkError && Platform.OS === 'web' && typeof window !== 'undefined') {
      // Prevent reload loops if the error persists across reloads
      const reloads = parseInt(sessionStorage.getItem('beerva_chunk_reload_count') || '0', 10);
      if (reloads < 3) {
        sessionStorage.setItem('beerva_chunk_reload_count', String(reloads + 1));
        window.location.reload();
      }
    }
  }

  handleReload = () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.location.reload();
    } else {
      this.setState({ hasError: false, error: null, showDetails: false });
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <View style={styles.container}>
          <Beer color={colors.primary} size={56} />
          <Text style={styles.title}>Something went wrong</Text>
          <Text style={styles.body}>
            The app ran into an unexpected error. Tap below to reload and try again.
          </Text>
          <TouchableOpacity style={styles.button} onPress={this.handleReload} activeOpacity={0.75} accessibilityRole="button">
            <Text style={styles.buttonText}>Reload App</Text>
          </TouchableOpacity>
          {/* The message, so a screenshot of this screen says what broke. */}
          {this.state.error ? (
            this.state.showDetails ? (
              <Text style={styles.details} selectable>
                {this.state.error.message || this.state.error.name || 'Unknown error'}
              </Text>
            ) : (
              <TouchableOpacity
                style={styles.detailsToggle}
                onPress={() => this.setState({ showDetails: true })}
                accessibilityRole="button"
              >
                <Text style={styles.detailsToggleText}>Show details</Text>
              </TouchableOpacity>
            )
          ) : null}
        </View>
      );
    }

    return this.props.children;
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 14,
  },
  title: {
    ...typography.h2,
    textAlign: 'center',
    marginTop: 8,
  },
  body: {
    ...typography.bodyMuted,
    textAlign: 'center',
    lineHeight: 22,
    maxWidth: 300,
  },
  button: {
    marginTop: 12,
    minHeight: 48,
    paddingHorizontal: 28,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    color: colors.background,
    fontWeight: '800',
    fontSize: 16,
  },
  detailsToggle: {
    minHeight: 44,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailsToggleText: {
    ...typography.bodyMuted,
    textDecorationLine: 'underline',
  },
  details: {
    ...typography.caption,
    textAlign: 'center',
    maxWidth: 320,
  },
});
