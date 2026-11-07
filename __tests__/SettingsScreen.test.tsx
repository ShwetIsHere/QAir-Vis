import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Text, Pressable } from 'react-native';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import SettingsScreen from '../src/components/SettingsScreen';

jest.mock('expo-secure-store', () => ({
  deleteItemAsync: jest.fn().mockResolvedValue(null),
  getItemAsync: jest.fn().mockResolvedValue(null),
  setItemAsync: jest.fn().mockResolvedValue(null),
}));

const mockUpsert = jest.fn().mockResolvedValue({ error: null });

const client = {
  from: jest.fn((table: string) => {
    if (table === 'user_settings') {
      const q = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        maybeSingle: jest.fn().mockResolvedValue({
          data: {
            notifications_enabled: true,
            location_tracking_enabled: true,
            dark_mode_enabled: false,
            aqi_alert_threshold: 100,
          },
          error: null,
        }),
        upsert: mockUpsert,
      };
      return q;
    }
    return {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }),
    };
  }),
} as unknown as SupabaseClient;

const user = {
  id: 'user-123',
  email: 'shwet@example.com',
  user_metadata: { full_name: 'Shwet' },
} as unknown as User;

function containsText(
  app: ReactTestRenderer.ReactTestRenderer,
  expected: string,
) {
  return app.root.findAllByType(Text).some(node => {
    const children = node.props.children;
    const text = Array.isArray(children) ? children.join('') : String(children);
    return text.includes(expected);
  });
}

test('renders settings screen with all sections and manages cache clearing', async () => {
  const onBack = jest.fn();
  const onClearCache = jest.fn().mockResolvedValue(undefined);

  let app!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    app = ReactTestRenderer.create(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 400, height: 800 },
          insets: { top: 24, left: 0, right: 0, bottom: 24 },
        }}
      >
        <SettingsScreen
          client={client}
          user={user}
          onBack={onBack}
          onClearCacheAndSignOut={onClearCache}
        />
      </SafeAreaProvider>,
    );
    await new Promise<void>(resolve => setTimeout(resolve, 10));
  });

  // Verify headers and sections
  expect(containsText(app, 'Settings')).toBe(true);
  expect(containsText(app, 'Customize your experience')).toBe(true);
  expect(containsText(app, 'PRIVACY & SECURITY')).toBe(true);
  expect(containsText(app, 'PREFERENCES')).toBe(true);
  expect(containsText(app, 'Push Notifications')).toBe(true);
  expect(containsText(app, 'Location Tracking')).toBe(true);
  expect(containsText(app, 'Dark Mode')).toBe(true);
  expect(containsText(app, 'DATA MANAGEMENT')).toBe(true);
  expect(containsText(app, 'Clear Cache')).toBe(true);
  expect(containsText(app, 'SUPPORT')).toBe(true);
  expect(containsText(app, 'Help Center')).toBe(true);
  expect(containsText(app, 'Contact Us')).toBe(true);
  expect(containsText(app, 'ABOUT')).toBe(true);
  expect(containsText(app, 'About QAir')).toBe(true);
  expect(containsText(app, 'Made with care for asthma patients')).toBe(true);
  expect(containsText(app, '© 2025 QAir App')).toBe(true);

  // Open Privacy & Security dialog
  const privacyItem = app.root.findByProps({ testID: 'privacy-item' });
  expect(privacyItem).toBeTruthy();
  await ReactTestRenderer.act(async () => {
    privacyItem.props.onPress();
  });
  expect(containsText(app, 'End-to-end encryption')).toBe(true);
  expect(containsText(app, 'GDPR compliant')).toBe(true);

  // Open Clear Cache dialog
  const clearCacheItem = app.root.findByProps({ testID: 'clear-cache-item' });
  expect(clearCacheItem).toBeTruthy();
  await ReactTestRenderer.act(async () => {
    clearCacheItem.props.onPress();
  });
  expect(containsText(app, 'Clear Cache & Restart')).toBe(true);
  expect(
    containsText(
      app,
      'This will clear all cached data and restart the app fresh. Your trigger data will be preserved in the database.',
    ),
  ).toBe(true);

  // Press CLEAR & RESTART
  const clearRestartBtn = app.root.findByProps({ testID: 'clear-restart-btn' });
  expect(clearRestartBtn).toBeTruthy();
  await ReactTestRenderer.act(async () => {
    await clearRestartBtn.props.onPress();
  });

  expect(onClearCache).toHaveBeenCalled();
});
