import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Text } from 'react-native';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import ProfileScreen from '../src/components/ProfileScreen';

const mockTriggers = [
  {
    id: 't-1',
    user_id: 'user-123',
    latitude: 22.25,
    longitude: 73.08,
    aqi: 83,
    category: 'Moderate',
    pm25: 25,
    pm10: 50,
    temperature: 24.2,
    humidity: 42,
    notes: 'Trigger 1',
    timestamp: '2026-11-07T00:20:00.000Z',
  },
  {
    id: 't-2',
    user_id: 'user-123',
    latitude: 22.25,
    longitude: 73.08,
    aqi: 83,
    category: 'Moderate',
    pm25: 24,
    pm10: 48,
    temperature: 24.4,
    humidity: 42,
    notes: 'Trigger 2',
    timestamp: '2026-11-07T00:12:00.000Z',
  },
];

const mockContacts = [
  {
    id: 'c-1',
    user_id: 'user-123',
    name: 'Jay',
    phone_number: '6355478404',
    relationship: 'Friend',
    is_primary: true,
  },
];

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
    return Array.isArray(children)
      ? children.join('') === expected
      : String(children) === expected;
  });
}

test('renders user profile details and retrieved stats correctly', async () => {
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
  expect(containsText(app, 'Asthma Patient')).toBe(true);
  expect(containsText(app, 'Total Triggers')).toBe(true);
  expect(containsText(app, '2')).toBe(true); // 2 triggers
  expect(containsText(app, 'Average AQI')).toBe(true);
  expect(containsText(app, '83')).toBe(true);
  expect(containsText(app, '22/30')).toBe(true);
  expect(containsText(app, 'Inhaler Doses Remaining')).toBe(true);
  expect(containsText(app, 'IoT Device Status')).toBe(true);
  expect(containsText(app, 'Weekly Activity')).toBe(true);
  expect(containsText(app, 'Trigger Calendar')).toBe(true);
  expect(containsText(app, 'Top Visited Places')).toBe(true);
  expect(containsText(app, 'All Marked Places')).toBe(true);
  expect(containsText(app, 'Air Quality Summary')).toBe(true);
  expect(containsText(app, 'Jay')).toBe(true);
  expect(containsText(app, '6355478404')).toBe(true);
  expect(containsText(app, 'Primary')).toBe(true);
});
