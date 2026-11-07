import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Text } from 'react-native';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import ProfileScreen from '../src/components/ProfileScreen';

const mockTriggers = Array.from({ length: 5 }, (_, i) => ({
  id: `t-${i + 1}`,
  user_id: 'user-123',
  latitude: 22.25 + i * 0.05,
  longitude: 73.08 + i * 0.05,
  aqi: 80 + i,
  category: 'Moderate',
  pm25: 25,
  pm10: 50,
  temperature: 24.2,
  humidity: 42,
  notes: `Trigger ${i + 1}`,
  timestamp: `2026-11-0${7 - i}T00:20:00.000Z`,
}));

const mockContacts = Array.from({ length: 4 }, (_, i) => ({
  id: `c-${i + 1}`,
  user_id: 'user-123',
  name: `Contact ${i + 1}`,
  phone_number: `635547840${i}`,
  relationship: i === 0 ? 'Friend' : 'Doctor',
  is_primary: i === 0,
}));

const client = {
  from: jest.fn((table: string) => {
    if (table === 'inhaler_count') {
      const q = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        maybeSingle: jest.fn().mockResolvedValue({
          data: { remaining_doses: 22, total_doses: 30 },
          error: null,
        }),
        upsert: jest.fn().mockResolvedValue({ error: null }),
      };
      return q;
    }
    if (table === 'inhaler_triggers') {
      const q = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        order: jest.fn().mockResolvedValue({
          data: mockTriggers,
          error: null,
        }),
        delete: jest.fn().mockReturnThis(),
      };
      return q;
    }
    if (table === 'emergency_contacts') {
      const q = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        order: jest.fn().mockImplementation(() => ({
          order: jest.fn().mockResolvedValue({
            data: mockContacts,
            error: null,
          }),
        })),
        insert: jest.fn().mockResolvedValue({ error: null }),
        update: jest.fn().mockReturnThis(),
        delete: jest.fn().mockReturnThis(),
      };
      return q;
    }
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
        upsert: jest.fn().mockResolvedValue({ error: null }),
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

test('renders user profile details and shows maximum 3 entries with Show More buttons', async () => {
  let app!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    app = ReactTestRenderer.create(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 400, height: 800 },
          insets: { top: 24, left: 0, right: 0, bottom: 24 },
        }}
      >
        <ProfileScreen
          client={client}
          user={user}
          onSignOut={async () => {}}
          onSwitchToMap={() => {}}
          onSelectTrigger={() => {}}
        />
      </SafeAreaProvider>,
    );
    await new Promise<void>(resolve => setTimeout(resolve, 10));
  });

  expect(containsText(app, 'Shwet')).toBe(true);
  expect(containsText(app, 'Total Triggers')).toBe(true);
  expect(containsText(app, '5')).toBe(true);

  // Check that Show More buttons exist for items with > 3 entries
  const showMoreMarked = app.root.findByProps({ testID: 'show-more-marked-places' });
  expect(showMoreMarked).toBeTruthy();
  expect(containsText(app, 'Show More (5)')).toBe(true);

  const showMoreContacts = app.root.findByProps({ testID: 'show-more-contacts' });
  expect(showMoreContacts).toBeTruthy();
  expect(containsText(app, 'Show More (4)')).toBe(true);

  const showMoreVisited = app.root.findByProps({ testID: 'show-more-visited-places' });
  expect(showMoreVisited).toBeTruthy();

  // Click Show More on marked places -> opens All Marked Places sub-page
  await ReactTestRenderer.act(async () => {
    showMoreMarked.props.onPress();
  });

  expect(containsText(app, 'Complete Trigger History')).toBe(true);
  expect(containsText(app, '5 recorded trigger events')).toBe(true);

  // Click Back -> returns to Profile page
  const backBtn = app.root.findByProps({ accessibilityLabel: 'Back to Profile' });
  expect(backBtn).toBeTruthy();
  await ReactTestRenderer.act(async () => {
    backBtn.props.onPress();
  });

  expect(containsText(app, 'Weekly Activity')).toBe(true);
  expect(containsText(app, 'Inhaler Doses Remaining')).toBe(true);
});
