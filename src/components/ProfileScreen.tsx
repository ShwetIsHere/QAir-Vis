import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { TriggerRecord } from './MapScreen';
import { getAqiCategory } from '../lib/environment';
import SettingsScreen from './SettingsScreen';
import BluetoothModal from './BluetoothModal';
import { bluetoothService, type BluetoothDevice } from '../lib/bluetooth';

type ProfileScreenProps = {
  client: SupabaseClient;
  user: User;
  onSignOut: () => Promise<void>;
  onSwitchToMap: () => void;
  onSelectTrigger: (trigger: TriggerRecord) => void;
  onTriggersUpdated?: () => void;
};

type EmergencyContact = {
  id: string;
  user_id: string;
  name: string;
  phone_number: string;
  relationship: string | null;
  is_primary: boolean;
};

type InhalerCount = {
  remaining_doses: number;
  total_doses: number;
};

type UserSettings = {
  notifications_enabled: boolean;
  location_tracking_enabled: boolean;
  dark_mode_enabled: boolean;
  aqi_alert_threshold: number;
};

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function ProfileScreen({
  client,
  user,
  onSignOut,
  onSwitchToMap,
  onSelectTrigger,
  onTriggersUpdated,
}: ProfileScreenProps) {
  const insets = useSafeAreaInsets();

  // Data states
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [triggers, setTriggers] = useState<TriggerRecord[]>([]);
  const [inhalerCount, setInhalerCount] = useState<InhalerCount | null>(null);
  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  const [settings, setSettings] = useState<UserSettings>({
    notifications_enabled: true,
    location_tracking_enabled: true,
    dark_mode_enabled: false,
    aqi_alert_threshold: 100,
  });

  // Calendar navigation state
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  const [selectedCalendarDay, setSelectedCalendarDay] = useState<number | null>(null);

  // Modals & form state
  const [settingsScreenOpen, setSettingsScreenOpen] = useState(false);
  const [activeSubView, setActiveSubView] = useState<
    'none' | 'all-marked-places' | 'top-visited-places' | 'emergency-contacts'
  >('none');
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<EmergencyContact | null>(null);
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactRelationship, setContactRelationship] = useState('');
  const [contactIsPrimary, setContactIsPrimary] = useState(false);
  const [savingContact, setSavingContact] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  // Bluetooth state
  const [bluetoothModalOpen, setBluetoothModalOpen] = useState(false);
  const [connectedDevice, setConnectedDevice] = useState<BluetoothDevice | null>(() =>
    bluetoothService.getConnectedDevice(),
  );

  useEffect(() => {
    const unsub = bluetoothService.subscribeConnection(setConnectedDevice);
    return () => unsub();
  }, []);

  // Load all user data from Supabase
  const loadData = useCallback(async () => {
    try {
      // 1. Inhaler count
      const countPromise = client
        .from('inhaler_count')
        .select('remaining_doses, total_doses')
        .eq('user_id', user.id)
        .maybeSingle();

      // 2. Triggers
      const triggersPromise = client
        .from('inhaler_triggers')
        .select('id, user_id, latitude, longitude, aqi, category, pm25, pm10, temperature, humidity, notes, timestamp')
        .eq('user_id', user.id)
        .order('timestamp', { ascending: false });

      // 3. Emergency contacts
      const contactsPromise = client
        .from('emergency_contacts')
        .select('*')
        .eq('user_id', user.id)
        .order('is_primary', { ascending: false })
        .order('created_at', { ascending: true });

      // 4. User settings
      const settingsPromise = client
        .from('user_settings')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

      const [countRes, triggersRes, contactsRes, settingsRes] = await Promise.all([
        countPromise,
        triggersPromise,
        contactsPromise,
        settingsPromise,
      ]);

      if (countRes.data) {
        setInhalerCount(countRes.data);
      } else {
        setInhalerCount({ remaining_doses: 30, total_doses: 30 });
      }

      if (triggersRes.data) {
        setTriggers(triggersRes.data as TriggerRecord[]);
      }

      if (contactsRes.data) {
        setContacts(contactsRes.data as EmergencyContact[]);
      }

      if (settingsRes.data) {
        setSettings({
          notifications_enabled: settingsRes.data.notifications_enabled ?? true,
          location_tracking_enabled: settingsRes.data.location_tracking_enabled ?? true,
          dark_mode_enabled: settingsRes.data.dark_mode_enabled ?? false,
          aqi_alert_threshold: settingsRes.data.aqi_alert_threshold ?? 100,
        });
      }
    } catch (error) {
      console.warn('Failed to load profile data:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [client, user.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Derived statistics
  const totalTriggers = triggers.length;
  const averageAqi = useMemo(() => {
    const validAqi = triggers
      .map(t => t.aqi)
      .filter((aqi): aqi is number => typeof aqi === 'number' && Number.isFinite(aqi));
    if (validAqi.length === 0) return 0;
    return Math.round(validAqi.reduce((sum, val) => sum + val, 0) / validAqi.length);
  }, [triggers]);

  const aqiCategory = useMemo(() => {
    if (totalTriggers === 0 || averageAqi === 0) return 'Good';
    return getAqiCategory(averageAqi);
  }, [averageAqi, totalTriggers]);

  // Weekly Activity calculation (Sunday to Saturday for current week)
  const weeklyActivity = useMemo(() => {
    const days = [0, 0, 0, 0, 0, 0, 0]; // Sun..Sat
    const now = new Date();
    // Get start of current week (Sunday)
    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() - now.getDay());
    startOfWeek.setHours(0, 0, 0, 0);

    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(startOfWeek.getDate() + 7);

    triggers.forEach(t => {
      const date = new Date(t.timestamp);
      if (date >= startOfWeek && date < endOfWeek) {
        const dayIndex = date.getDay();
        days[dayIndex] += 1;
      }
    });

    const maxCount = Math.max(...days, 6);
    return { days, maxCount };
  }, [triggers]);

  // Top Visited Places (grouped by coordinates rounded to 2 decimals)
  const topVisitedPlaces = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        lat: number;
        lng: number;
        count: number;
        aqiSum: number;
        aqiCount: number;
      }
    >();

    triggers.forEach(t => {
      const roundedLat = Number(t.latitude.toFixed(2));
      const roundedLng = Number(t.longitude.toFixed(2));
      const key = `${roundedLat.toFixed(2)}, ${roundedLng.toFixed(2)}`;

      const existing = map.get(key) || {
        key,
        lat: roundedLat,
        lng: roundedLng,
        count: 0,
        aqiSum: 0,
        aqiCount: 0,
      };

      existing.count += 1;
      if (t.aqi !== null && Number.isFinite(t.aqi)) {
        existing.aqiSum += t.aqi;
        existing.aqiCount += 1;
      }
      map.set(key, existing);
    });

    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)
      .map(item => ({
        location: item.key,
        visits: item.count,
        avgAqi: item.aqiCount > 0 ? Math.round(item.aqiSum / item.aqiCount) : null,
      }));
  }, [triggers]);

  // Calendar Day Map
  const calendarDays = useMemo(() => {
    const year = calendarDate.getFullYear();
    const month = calendarDate.getMonth();

    const firstDayIndex = new Date(year, month, 1).getDay();
    const totalDaysInMonth = new Date(year, month + 1, 0).getDate();

    // Map triggers in this month by day number
    const triggersByDay = new Map<number, TriggerRecord[]>();
    triggers.forEach(t => {
      const d = new Date(t.timestamp);
      if (d.getFullYear() === year && d.getMonth() === month) {
        const dayNum = d.getDate();
        const list = triggersByDay.get(dayNum) || [];
        list.push(t);
        triggersByDay.set(dayNum, list);
      }
    });

    return {
      firstDayIndex,
      totalDaysInMonth,
      triggersByDay,
      year,
      month,
    };
  }, [calendarDate, triggers]);

  // Contact actions
  function openAddContact() {
    setEditingContact(null);
    setContactName('');
    setContactPhone('');
    setContactRelationship('');
    setContactIsPrimary(contacts.length === 0);
    setContactModalOpen(true);
  }

  function openEditContact(contact: EmergencyContact) {
    setEditingContact(contact);
    setContactName(contact.name);
    setContactPhone(contact.phone_number);
    setContactRelationship(contact.relationship || '');
    setContactIsPrimary(contact.is_primary);
    setContactModalOpen(true);
  }

  async function saveContact() {
    if (!contactName.trim() || !contactPhone.trim()) {
      Alert.alert('Required Fields', 'Please provide both contact name and phone number.');
      return;
    }

    setSavingContact(true);
    try {
      if (contactIsPrimary) {
        // Demote previous primary contact
        await client
          .from('emergency_contacts')
          .update({ is_primary: false })
          .eq('user_id', user.id);
      }

      if (editingContact) {
        const { error } = await client
          .from('emergency_contacts')
          .update({
            name: contactName.trim(),
            phone_number: contactPhone.trim(),
            relationship: contactRelationship.trim() || null,
            is_primary: contactIsPrimary,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingContact.id);

        if (error) throw error;
      } else {
        const { error } = await client.from('emergency_contacts').insert({
          user_id: user.id,
          name: contactName.trim(),
          phone_number: contactPhone.trim(),
          relationship: contactRelationship.trim() || null,
          is_primary: contactIsPrimary,
        });

        if (error) throw error;
      }

      setContactModalOpen(false);
      await loadData();
    } catch (error) {
      Alert.alert(
        'Save Contact Error',
        error instanceof Error ? error.message : 'Could not save emergency contact.',
      );
    } finally {
      setSavingContact(false);
    }
  }

  async function deleteContact(contact: EmergencyContact) {
    Alert.alert(
      'Delete Contact',
      `Are you sure you want to delete ${contact.name}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const { error } = await client
                .from('emergency_contacts')
                .delete()
                .eq('id', contact.id);
              if (error) throw error;
              await loadData();
            } catch (err) {
              Alert.alert(
                'Delete Failed',
                err instanceof Error ? err.message : 'Could not delete contact.',
              );
            }
          },
        },
      ],
    );
  }

  // Reset Inhaler Count
  async function handleResetInhaler() {
    const total = inhalerCount?.total_doses ?? 30;
    Alert.alert(
      'Reset Inhaler Counter',
      `Are you sure you want to reset remaining doses to ${total}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          onPress: async () => {
            setActionBusy(true);
            try {
              const now = new Date().toISOString();
              const { error } = await client
                .from('inhaler_count')
                .upsert(
                  {
                    user_id: user.id,
                    remaining_doses: total,
                    total_doses: total,
                    last_reset_at: now,
                    updated_at: now,
                  },
                  { onConflict: 'user_id' },
                );

              if (error) throw error;
              setInhalerCount({ remaining_doses: total, total_doses: total });
              onTriggersUpdated?.();
              Alert.alert('Success', `Inhaler dose counter reset to ${total}.`);
            } catch (error) {
              Alert.alert(
                'Reset Failed',
                error instanceof Error ? error.message : 'Could not reset inhaler counter.',
              );
            } finally {
              setActionBusy(false);
            }
          },
        },
      ],
    );
  }

  // Delete All Recorded Triggers
  async function handleDeleteAllTriggers() {
    Alert.alert(
      'Delete All Triggers',
      'Are you sure you want to delete all recorded triggers? This action is permanent and cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete All',
          style: 'destructive',
          onPress: async () => {
            setActionBusy(true);
            try {
              const { error } = await client
                .from('inhaler_triggers')
                .delete()
                .eq('user_id', user.id);

              if (error) throw error;
              setTriggers([]);
              onTriggersUpdated?.();
              Alert.alert('Triggers Deleted', 'All recorded triggers have been removed.');
            } catch (error) {
              Alert.alert(
                'Delete Failed',
                error instanceof Error ? error.message : 'Could not delete triggers.',
              );
            } finally {
              setActionBusy(false);
            }
          },
        },
      ],
    );
  }

  // Export Report
  async function handleExportReport() {
    const userName = user.user_metadata?.full_name || 'Patient';
    const reportText = `ASTHMA HEALTH REPORT
----------------------------------
Patient Name: ${userName}
Email: ${user.email}
Generated: ${new Date().toLocaleString()}

SUMMARY STATS:
• Total Recorded Triggers: ${totalTriggers}
• Average AQI Exposure: ${averageAqi} (${aqiCategory})
• Inhaler Remaining: ${inhalerCount?.remaining_doses ?? 30}/${inhalerCount?.total_doses ?? 30} doses

EMERGENCY CONTACTS:
${
  contacts.length > 0
    ? contacts
        .map(
          c =>
            `• ${c.name} (${c.relationship || 'Contact'}${c.is_primary ? ' - Primary' : ''}): ${
              c.phone_number
            }`,
        )
        .join('\n')
    : 'No emergency contacts registered.'
}

RECENT TRIGGER LOCATIONS:
${
  triggers.slice(0, 5).map(
    (t, idx) =>
      `${idx + 1}. ${new Date(t.timestamp).toLocaleDateString()} at (${t.latitude.toFixed(
        4,
      )}, ${t.longitude.toFixed(4)}) - AQI: ${t.aqi ?? 'N/A'}, Temp: ${t.temperature ?? 'N/A'}°C`,
  ).join('\n') || 'No recent triggers recorded.'
}
----------------------------------
Generated by QAir-Vis Asthma Health Monitoring`;

    try {
      await Share.share({
        title: `Asthma Report - ${userName}`,
        message: reportText,
      });
    } catch {
      Alert.alert('Report Ready', reportText);
    }
  }

  async function handleSyncDosesFromDevice(dosesToDeduct: number) {
    if (!inhalerCount) return;
    const nextRemaining = Math.max(0, inhalerCount.remaining_doses - dosesToDeduct);
    try {
      const now = new Date().toISOString();
      const { error } = await client.from('inhaler_count').upsert(
        {
          user_id: user.id,
          remaining_doses: nextRemaining,
          total_doses: inhalerCount.total_doses,
          updated_at: now,
        },
        { onConflict: 'user_id' },
      );
      if (error) throw error;
      setInhalerCount({ ...inhalerCount, remaining_doses: nextRemaining });
      onTriggersUpdated?.();
    } catch (err) {
      console.warn('Sync inhaler doses error:', err);
    }
  }

  // Save Settings
  async function saveUserSettings(updated: UserSettings) {
    setSettings(updated);
    try {
      await client.from('user_settings').upsert(
        {
          user_id: user.id,
          ...updated,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      );
    } catch (e) {
      console.warn('Failed to save settings:', e);
    }
  }

  const displayName = user.user_metadata?.full_name || user.email?.split('@')[0] || 'User';

  const renderContactModal = () => (
    <Modal
      visible={contactModalOpen}
      transparent
      animationType="slide"
      onRequestClose={() => setContactModalOpen(false)}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>
            {editingContact ? 'Edit Emergency Contact' : 'Add Emergency Contact'}
          </Text>

          <Text style={styles.inputLabel}>Contact Name</Text>
          <TextInput
            style={styles.textInput}
            placeholder="e.g. Dr. Patel / Jane Doe"
            placeholderTextColor="#64748b"
            value={contactName}
            onChangeText={setContactName}
          />

          <Text style={styles.inputLabel}>Phone Number</Text>
          <TextInput
            style={styles.textInput}
            placeholder="e.g. +91 9876543210"
            placeholderTextColor="#64748b"
            keyboardType="phone-pad"
            value={contactPhone}
            onChangeText={setContactPhone}
          />

          <Text style={styles.inputLabel}>Relationship</Text>
          <TextInput
            style={styles.textInput}
            placeholder="e.g. Friend / Doctor / Spouse"
            placeholderTextColor="#64748b"
            value={contactRelationship}
            onChangeText={setContactRelationship}
          />

          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Set as Primary Contact</Text>
            <Switch
              value={contactIsPrimary}
              onValueChange={setContactIsPrimary}
              trackColor={{ false: '#334155', true: '#38bdf8' }}
              thumbColor={contactIsPrimary ? '#fff' : '#94a3b8'}
            />
          </View>

          <View style={styles.modalActionsRow}>
            <Pressable
              onPress={() => setContactModalOpen(false)}
              style={styles.modalCancelButton}
            >
              <Text style={styles.modalCancelText}>Cancel</Text>
            </Pressable>

            <Pressable
              onPress={saveContact}
              disabled={savingContact}
              style={styles.modalSaveButton}
            >
              {savingContact ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Text style={styles.modalSaveText}>Save</Text>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );

  if (settingsScreenOpen) {
    return (
      <SettingsScreen
        client={client}
        user={user}
        onBack={() => setSettingsScreenOpen(false)}
        onClearCacheAndSignOut={onSignOut}
      />
    );
  }

  if (activeSubView === 'all-marked-places') {
    return (
      <View style={styles.screen}>
        <StatusBar barStyle="light-content" />
        <View style={[styles.subPageHeader, { paddingTop: insets.top + 8 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to Profile"
            onPress={() => setActiveSubView('none')}
            hitSlop={12}
            style={styles.subPageBackButton}
          >
            <Ionicons name="arrow-back" size={24} color="#ffffff" />
            <Text style={styles.subPageTitle}>All Marked Places</Text>
          </Pressable>
          <View style={styles.countBadge}>
            <Text style={styles.countBadgeText}>{totalTriggers}</Text>
          </View>
        </View>

        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: insets.bottom + 24 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.cardContainer}>
            <View style={styles.cardHeaderRow}>
              <View>
                <Text style={styles.cardTitle}>Complete Trigger History</Text>
                <Text style={styles.cardSubtitle}>
                  {totalTriggers} recorded trigger events
                </Text>
              </View>
            </View>

            {triggers.length === 0 ? (
              <Text style={styles.emptyNotice}>No triggers marked yet.</Text>
            ) : (
              triggers.map((trigger) => (
                <Pressable
                  key={trigger.id}
                  onPress={() => onSelectTrigger(trigger)}
                  style={({ pressed }) => [
                    styles.markedPlaceItem,
                    pressed && styles.itemPressed,
                  ]}
                >
                  <View style={styles.markedIconBox}>
                    <Ionicons name="location" size={20} color="#38bdf8" />
                  </View>
                  <View style={styles.markedInfo}>
                    <Text style={styles.markedCoords}>
                      {trigger.latitude.toFixed(4)}, {trigger.longitude.toFixed(4)}
                    </Text>
                    <Text style={styles.markedDate}>
                      {new Date(trigger.timestamp).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}{' '}
                      •{' '}
                      {new Date(trigger.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </Text>
                    <Text style={styles.markedWeather}>
                      {trigger.temperature !== null ? `${trigger.temperature.toFixed(1)}°C` : '—'}
                      {' • '}
                      Humidity: {trigger.humidity !== null ? `${Math.round(trigger.humidity)}%` : '—'}
                    </Text>
                  </View>
                  {trigger.aqi !== null && (
                    <View style={styles.aqiPillSquare}>
                      <Text style={styles.aqiPillSquareText}>{trigger.aqi}</Text>
                    </View>
                  )}
                </Pressable>
              ))
            )}
          </View>
        </ScrollView>
      </View>
    );
  }

  if (activeSubView === 'top-visited-places') {
    return (
      <View style={styles.screen}>
        <StatusBar barStyle="light-content" />
        <View style={[styles.subPageHeader, { paddingTop: insets.top + 8 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to Profile"
            onPress={() => setActiveSubView('none')}
            hitSlop={12}
            style={styles.subPageBackButton}
          >
            <Ionicons name="arrow-back" size={24} color="#ffffff" />
            <Text style={styles.subPageTitle}>Top Visited Places</Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: insets.bottom + 24 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.cardContainer}>
            <View style={styles.cardHeaderRow}>
              <View>
                <Text style={styles.cardTitle}>Frequent Locations</Text>
                <Text style={styles.cardSubtitle}>
                  Ranked by number of visits
                </Text>
              </View>
              <Ionicons name="location-sharp" size={24} color="#38bdf8" />
            </View>

            {topVisitedPlaces.length === 0 ? (
              <Text style={styles.emptyNotice}>No recorded locations yet.</Text>
            ) : (
              topVisitedPlaces.map((place, index) => (
                <View key={place.location}>
                  <View style={styles.visitedPlaceItem}>
                    <View style={styles.rankBadge}>
                      <Text style={styles.rankBadgeText}>{index + 1}</Text>
                    </View>
                    <View style={styles.visitedPlaceInfo}>
                      <Text style={styles.visitedPlaceCoords}>{place.location}</Text>
                      <Text style={styles.visitedPlaceCount}>
                        {place.visits} {place.visits === 1 ? 'visit' : 'visits'}
                      </Text>
                    </View>
                    {place.avgAqi !== null && (
                      <View style={styles.aqiPill}>
                        <Text style={styles.aqiPillText}>AQI {place.avgAqi}</Text>
                      </View>
                    )}
                  </View>
                  {index < topVisitedPlaces.length - 1 && <View style={styles.itemDivider} />}
                </View>
              ))
            )}
          </View>
        </ScrollView>
      </View>
    );
  }

  if (activeSubView === 'emergency-contacts') {
    return (
      <View style={styles.screen}>
        <StatusBar barStyle="light-content" />
        <View style={[styles.subPageHeader, { paddingTop: insets.top + 8 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to Profile"
            onPress={() => setActiveSubView('none')}
            hitSlop={12}
            style={styles.subPageBackButton}
          >
            <Ionicons name="arrow-back" size={24} color="#ffffff" />
            <Text style={styles.subPageTitle}>Emergency Contacts</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add Emergency Contact"
            onPress={openAddContact}
            style={styles.addContactButton}
          >
            <Ionicons name="add" size={17} color="#fff" />
            <Text style={styles.addContactButtonText}>Add</Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: insets.bottom + 24 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.cardContainer}>
            <View style={styles.cardHeaderRow}>
              <View>
                <Text style={styles.cardTitle}>All Contacts</Text>
                <Text style={styles.cardSubtitle}>
                  Contacts for SOS alerts ({contacts.length} total)
                </Text>
              </View>
            </View>

            {contacts.length === 0 ? (
              <Text style={styles.emptyNotice}>No emergency contacts added yet.</Text>
            ) : (
              contacts.map((contact, index) => (
                <View key={contact.id}>
                  <View style={styles.contactItem}>
                    <View style={styles.contactAvatar}>
                      <Ionicons name="person" size={20} color="#cbd5e1" />
                    </View>
                    <View style={styles.contactInfo}>
                      <View style={styles.contactNameRow}>
                        <Text style={styles.contactName}>{contact.name}</Text>
                        {contact.is_primary && (
                          <View style={styles.primaryBadge}>
                            <Text style={styles.primaryBadgeText}>Primary</Text>
                          </View>
                        )}
                      </View>
                      <Text style={styles.contactPhone}>{contact.phone_number}</Text>
                      {!!contact.relationship && (
                        <Text style={styles.contactRelation}>{contact.relationship}</Text>
                      )}
                    </View>

                    {/* Actions */}
                    <View style={styles.contactActions}>
                      <Pressable
                        hitSlop={8}
                        onPress={() => openEditContact(contact)}
                        style={[styles.contactActionButton, styles.editActionButton]}
                      >
                        <Ionicons name="pencil" size={16} color="#38bdf8" />
                      </Pressable>
                      <Pressable
                        hitSlop={8}
                        onPress={() => deleteContact(contact)}
                        style={[styles.contactActionButton, styles.deleteActionButton]}
                      >
                        <Ionicons name="trash" size={16} color="#ef4444" />
                      </Pressable>
                    </View>
                  </View>
                  {index < contacts.length - 1 && <View style={styles.itemDivider} />}
                </View>
              ))
            )}
          </View>
        </ScrollView>
        {renderContactModal()}
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" />

      {/* Top Header */}
      <View style={[styles.topHeader, { paddingTop: insets.top + 8 }]}>
        <Text style={styles.screenTitle}>Profile</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open settings"
          onPress={() => setSettingsScreenOpen(true)}
          style={styles.settingsIconButton}
        >
          <Ionicons name="settings-outline" size={22} color="#e2e8f0" />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 84 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color="#39c9a7" />
            <Text style={styles.loadingText}>Loading profile data…</Text>
          </View>
        ) : (
          <>
            {/* User Avatar & Name */}
            <View style={styles.heroSection}>
              <View style={styles.avatarCircle}>
                <Ionicons name="person" size={44} color="#ffffff" />
              </View>
              <Text style={styles.userName}>{displayName}</Text>
              <Text style={styles.userRole}>Asthma Patient</Text>
            </View>

            {/* Top 3 Stat Cards */}
            <View style={styles.statsRow}>
              {/* Card 1: Total Triggers */}
              <View style={[styles.statCard, styles.statCardHalf]}>
                <View style={styles.statIconBox}>
                  <Ionicons name="location-sharp" size={20} color="#e0e7ff" />
                </View>
                <Text style={styles.statValue}>{totalTriggers}</Text>
                <Text style={styles.statLabel}>Total Triggers</Text>
              </View>

              {/* Card 2: Average AQI */}
              <View style={[styles.statCard, styles.statCardHalf]}>
                <View style={styles.statIconBox}>
                  <MaterialCommunityIcons name="speedometer" size={20} color="#e0e7ff" />
                </View>
                <Text style={styles.statValue}>{averageAqi > 0 ? averageAqi : '—'}</Text>
                <Text style={styles.statLabel}>Average AQI</Text>
              </View>
            </View>

            {/* Card 3: Inhaler Doses Remaining */}
            <View style={[styles.statCard, styles.statCardFull]}>
              <View style={styles.statIconBox}>
                <MaterialCommunityIcons name="medical-bag" size={22} color="#e0e7ff" />
              </View>
              <Text style={styles.statValue}>
                {inhalerCount ? `${inhalerCount.remaining_doses}/${inhalerCount.total_doses}` : '30/30'}
              </Text>
              <Text style={styles.statLabel}>Inhaler Doses Remaining</Text>
            </View>

            {/* IoT Device Status Card */}
            <View style={styles.cardContainer}>
              <View style={styles.iotHeader}>
                <MaterialCommunityIcons name="bluetooth" size={22} color="#cbd5e1" />
                <Text style={styles.cardTitle}>IoT Device Status</Text>
              </View>

              <View style={styles.iotInnerBox}>
                <View style={styles.iotRow}>
                  <Text style={styles.iotLabel}>Bluetooth:</Text>
                  <View style={styles.iotStatusRow}>
                    <View style={[styles.statusDot, styles.dotGreen]} />
                    <Text style={styles.statusTextGreen}>Enabled</Text>
                  </View>
                </View>
                <View style={styles.iotRowDivider} />
                <View style={styles.iotRow}>
                  <Text style={styles.iotLabel}>Status:</Text>
                  <View style={styles.iotStatusRow}>
                    <View
                      style={[
                        styles.statusDot,
                        connectedDevice ? styles.dotGreen : styles.dotRed,
                      ]}
                    />
                    <Text
                      style={
                        connectedDevice ? styles.statusTextGreen : styles.statusTextRed
                      }
                      numberOfLines={1}
                    >
                      {connectedDevice ? `Connected (${connectedDevice.name})` : 'Not-Connected'}
                    </Text>
                  </View>
                </View>

                {connectedDevice && (
                  <>
                    <View style={styles.iotRowDivider} />
                    <View style={styles.iotRow}>
                      <Text style={styles.iotLabel}>Battery:</Text>
                      <View style={styles.iotStatusRow}>
                        <MaterialCommunityIcons name="battery-high" size={16} color="#10b981" />
                        <Text style={styles.statusTextGreen}>{connectedDevice.battery}%</Text>
                      </View>
                    </View>
                  </>
                )}
              </View>

              <Pressable
                testID="find-nearby-devices-button"
                accessibilityRole="button"
                accessibilityLabel="Find Nearby Devices"
                onPress={() => setBluetoothModalOpen(true)}
                style={({ pressed }) => [
                  styles.findDevicesButton,
                  pressed && styles.buttonPressed,
                ]}
              >
                <Ionicons name="search" size={17} color="#ffffff" style={styles.buttonIcon} />
                <Text style={styles.findDevicesButtonText}>
                  {connectedDevice ? 'Manage Bluetooth Device' : 'Find Nearby Devices'}
                </Text>
              </Pressable>
            </View>

            {/* Weekly Activity Card */}
            <View style={styles.cardContainer}>
              <View style={styles.cardHeaderRow}>
                <View>
                  <Text style={styles.cardTitle}>Weekly Activity</Text>
                  <Text style={styles.cardSubtitle}>Last 7 days</Text>
                </View>
                <MaterialCommunityIcons name="trending-up" size={24} color="#38bdf8" />
              </View>

              <View style={styles.chartWrapper}>
                <View style={styles.chartInner}>
                  {/* Grid lines */}
                  <View style={styles.chartGridLine}>
                    <Text style={styles.chartAxisLabel}>6</Text>
                    <View style={styles.gridLineDash} />
                  </View>
                  <View style={styles.chartGridLine}>
                    <Text style={styles.chartAxisLabel}>4</Text>
                    <View style={styles.gridLineDash} />
                  </View>
                  <View style={styles.chartGridLine}>
                    <Text style={styles.chartAxisLabel}>2</Text>
                    <View style={styles.gridLineDash} />
                  </View>
                  <View style={styles.chartGridLine}>
                    <Text style={styles.chartAxisLabel}>0</Text>
                    <View style={styles.gridLineDash} />
                  </View>

                  {/* Bars */}
                  <View style={styles.chartBarsContainer}>
                    {WEEKDAY_NAMES.map((dayName, idx) => {
                      const count = weeklyActivity.days[idx];
                      const heightPercent =
                        weeklyActivity.maxCount > 0
                          ? Math.min(100, Math.max(0, (count / weeklyActivity.maxCount) * 100))
                          : 0;

                      return (
                        <View key={dayName} style={styles.barColumn}>
                          <Text style={styles.barValueText}>{count}</Text>
                          <View style={styles.barTrack}>
                            {heightPercent > 0 && (
                              <LinearGradient
                                colors={['#38bdf8', '#2563eb']}
                                style={[
                                  styles.barFill,
                                  { height: `${heightPercent}%` },
                                ]}
                              />
                            )}
                          </View>
                          <Text style={styles.barDayText}>{dayName}</Text>
                        </View>
                      );
                    })}
                  </View>
                </View>
              </View>
            </View>

            {/* Trigger Calendar Card */}
            <View style={styles.cardContainer}>
              <View style={styles.cardHeaderRow}>
                <View>
                  <Text style={styles.cardTitle}>Trigger Calendar</Text>
                  <Text style={styles.cardSubtitle}>Tap a date to see details</Text>
                </View>
                <MaterialCommunityIcons name="calendar-month" size={24} color="#38bdf8" />
              </View>

              {/* Month Navigation */}
              <View style={styles.calendarNavRow}>
                <Pressable
                  hitSlop={12}
                  onPress={() => {
                    const prev = new Date(calendarDate);
                    prev.setMonth(prev.getMonth() - 1);
                    setCalendarDate(prev);
                    setSelectedCalendarDay(null);
                  }}
                >
                  <Ionicons name="chevron-back" size={20} color="#38bdf8" />
                </Pressable>
                <Text style={styles.calendarMonthText}>
                  {MONTH_NAMES[calendarDays.month]} {calendarDays.year}
                </Text>
                <Pressable
                  hitSlop={12}
                  onPress={() => {
                    const next = new Date(calendarDate);
                    next.setMonth(next.getMonth() + 1);
                    setCalendarDate(next);
                    setSelectedCalendarDay(null);
                  }}
                >
                  <Ionicons name="chevron-forward" size={20} color="#38bdf8" />
                </Pressable>
              </View>

              {/* Weekday headers */}
              <View style={styles.calendarWeekdaysRow}>
                {WEEKDAY_NAMES.map(day => (
                  <Text key={day} style={styles.calendarWeekdayLabel}>
                    {day}
                  </Text>
                ))}
              </View>

              {/* Days Grid */}
              <View style={styles.calendarDaysGrid}>
                {Array.from({ length: calendarDays.firstDayIndex }).map((_, i) => (
                  <View key={`empty-${i}`} style={styles.calendarDayCell} />
                ))}

                {Array.from({ length: calendarDays.totalDaysInMonth }).map((_, i) => {
                  const dayNum = i + 1;
                  const dayTriggers = calendarDays.triggersByDay.get(dayNum);
                  const hasTriggers = dayTriggers && dayTriggers.length > 0;
                  const worstAqi = hasTriggers
                    ? Math.max(...dayTriggers.map(t => t.aqi ?? 0))
                    : 0;

                  const dotColor =
                    worstAqi > 100 ? '#ef4444' : worstAqi > 50 ? '#f59e0b' : '#10b981';

                  const isSelected = selectedCalendarDay === dayNum;

                  return (
                    <Pressable
                      key={`day-${dayNum}`}
                      onPress={() => setSelectedCalendarDay(isSelected ? null : dayNum)}
                      style={[
                        styles.calendarDayCell,
                        isSelected && styles.calendarDaySelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.calendarDayText,
                          isSelected && styles.calendarDayTextSelected,
                        ]}
                      >
                        {dayNum}
                      </Text>
                      {hasTriggers && (
                        <View style={[styles.calendarDot, { backgroundColor: dotColor }]} />
                      )}
                    </Pressable>
                  );
                })}
              </View>

              {/* Selected Day Details (if any) */}
              {selectedCalendarDay !== null && (
                <View style={styles.calendarSelectedDayCard}>
                  <Text style={styles.calendarSelectedTitle}>
                    {MONTH_NAMES[calendarDays.month]} {selectedCalendarDay}:
                  </Text>
                  {calendarDays.triggersByDay.get(selectedCalendarDay)?.length ? (
                    calendarDays.triggersByDay.get(selectedCalendarDay)!.map((trig, idx) => (
                      <Pressable
                        key={trig.id}
                        onPress={() => onSelectTrigger(trig)}
                        style={styles.calendarTriggerRow}
                      >
                        <Text style={styles.calendarTriggerTime}>
                          {new Date(trig.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </Text>
                        <Text style={styles.calendarTriggerInfo}>
                          AQI: {trig.aqi ?? 'N/A'} · {trig.temperature ?? '—'}°C
                        </Text>
                        <Ionicons name="chevron-forward" size={16} color="#94a3b8" />
                      </Pressable>
                    ))
                  ) : (
                    <Text style={styles.calendarNoTriggersText}>No triggers on this date.</Text>
                  )}
                </View>
              )}

              {/* Calendar Legend */}
              <View style={styles.calendarLegendRow}>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: '#10b981' }]} />
                  <Text style={styles.legendLabel}>Good</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: '#f59e0b' }]} />
                  <Text style={styles.legendLabel}>Moderate</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: '#ef4444' }]} />
                  <Text style={styles.legendLabel}>Unhealthy</Text>
                </View>
              </View>
            </View>

            {/* Top Visited Places Card */}
            <View style={styles.cardContainer}>
              <View style={styles.cardHeaderRow}>
                <View>
                  <Text style={styles.cardTitle}>Top Visited Places</Text>
                  <Text style={styles.cardSubtitle}>Your frequent locations</Text>
                </View>
                <Ionicons name="location-sharp" size={24} color="#38bdf8" />
              </View>

              {topVisitedPlaces.length === 0 ? (
                <Text style={styles.emptyNotice}>No recorded locations yet.</Text>
              ) : (
                <>
                  {topVisitedPlaces.slice(0, 3).map((place, index) => (
                    <View key={place.location}>
                      <View style={styles.visitedPlaceItem}>
                        <View style={styles.rankBadge}>
                          <Text style={styles.rankBadgeText}>{index + 1}</Text>
                        </View>
                        <View style={styles.visitedPlaceInfo}>
                          <Text style={styles.visitedPlaceCoords}>{place.location}</Text>
                          <Text style={styles.visitedPlaceCount}>
                            {place.visits} {place.visits === 1 ? 'visit' : 'visits'}
                          </Text>
                        </View>
                        {place.avgAqi !== null && (
                          <View style={styles.aqiPill}>
                            <Text style={styles.aqiPillText}>AQI {place.avgAqi}</Text>
                          </View>
                        )}
                      </View>
                      {index < Math.min(topVisitedPlaces.length, 3) - 1 && (
                        <View style={styles.itemDivider} />
                      )}
                    </View>
                  ))}

                  {topVisitedPlaces.length > 3 && (
                    <Pressable
                      testID="show-more-visited-places"
                      accessibilityRole="button"
                      accessibilityLabel="Show all visited places"
                      onPress={() => setActiveSubView('top-visited-places')}
                      style={styles.showMoreButton}
                    >
                      <Text style={styles.showMoreText}>
                        Show More ({topVisitedPlaces.length})
                      </Text>
                      <Ionicons name="chevron-forward" size={16} color="#38bdf8" />
                    </Pressable>
                  )}
                </>
              )}
            </View>

            {/* All Marked Places Card */}
            <View style={styles.cardContainer}>
              <View style={styles.cardHeaderRow}>
                <View>
                  <Text style={styles.cardTitle}>All Marked Places</Text>
                  <Text style={styles.cardSubtitle}>Complete trigger history</Text>
                </View>
                <View style={styles.countBadge}>
                  <Text style={styles.countBadgeText}>{totalTriggers}</Text>
                </View>
              </View>

              {triggers.length === 0 ? (
                <Text style={styles.emptyNotice}>No triggers marked yet.</Text>
              ) : (
                <>
                  {triggers.slice(0, 3).map((trigger, index) => (
                    <Pressable
                      key={trigger.id}
                      onPress={() => onSelectTrigger(trigger)}
                      style={({ pressed }) => [
                        styles.markedPlaceItem,
                        pressed && styles.itemPressed,
                      ]}
                    >
                      <View style={styles.markedIconBox}>
                        <Ionicons name="location" size={20} color="#38bdf8" />
                      </View>
                      <View style={styles.markedInfo}>
                        <Text style={styles.markedCoords}>
                          {trigger.latitude.toFixed(4)}, {trigger.longitude.toFixed(4)}
                        </Text>
                        <Text style={styles.markedDate}>
                          {new Date(trigger.timestamp).toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })}{' '}
                          •{' '}
                          {new Date(trigger.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </Text>
                        <Text style={styles.markedWeather}>
                          {trigger.temperature !== null ? `${trigger.temperature.toFixed(1)}°C` : '—'}
                          {' • '}
                          Humidity: {trigger.humidity !== null ? `${Math.round(trigger.humidity)}%` : '—'}
                        </Text>
                      </View>
                      {trigger.aqi !== null && (
                        <View style={styles.aqiPillSquare}>
                          <Text style={styles.aqiPillSquareText}>{trigger.aqi}</Text>
                        </View>
                      )}
                    </Pressable>
                  ))}

                  {triggers.length > 3 && (
                    <Pressable
                      testID="show-more-marked-places"
                      accessibilityRole="button"
                      accessibilityLabel="Show all marked places"
                      onPress={() => setActiveSubView('all-marked-places')}
                      style={styles.showMoreButton}
                    >
                      <Text style={styles.showMoreText}>
                        Show More ({totalTriggers})
                      </Text>
                      <Ionicons name="chevron-forward" size={16} color="#38bdf8" />
                    </Pressable>
                  )}
                </>
              )}
            </View>

            {/* Air Quality Summary Card */}
            <View style={styles.cardContainer}>
              <View style={styles.cardHeaderRow}>
                <View>
                  <Text style={styles.cardTitle}>Air Quality Summary</Text>
                  <Text style={styles.cardSubtitle}>Overall exposure</Text>
                </View>
                <Ionicons name="cloud" size={24} color="#38bdf8" />
              </View>

              <View style={styles.summaryInnerBox}>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Average AQI</Text>
                  <View style={styles.aqiPillSquare}>
                    <Text style={styles.aqiPillSquareText}>{averageAqi > 0 ? averageAqi : '—'}</Text>
                  </View>
                </View>
                <View style={styles.summaryDivider} />
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Category</Text>
                  <Text
                    style={[
                      styles.summaryCategoryValue,
                      aqiCategory === 'Good' && styles.textGreen,
                      aqiCategory === 'Moderate' && styles.textYellow,
                      aqiCategory.includes('Unhealthy') && styles.textRed,
                    ]}
                  >
                    {aqiCategory}
                  </Text>
                </View>
                <View style={styles.summaryDivider} />
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Total Recordings</Text>
                  <Text style={styles.summaryValueText}>{totalTriggers}</Text>
                </View>
              </View>
            </View>

            {/* Emergency Setup Alert Banner (if no primary contact exists) */}
            {contacts.filter(c => c.is_primary).length === 0 && (
              <View style={styles.emergencySetupAlert}>
                <View style={styles.emergencyAlertIconCircle}>
                  <MaterialCommunityIcons name="alert" size={20} color="#b91c1c" />
                </View>
                <View style={styles.emergencyAlertContent}>
                  <Text style={styles.emergencyAlertTitle}>Emergency Setup</Text>
                  <Text style={styles.emergencyAlertSubtitle}>
                    Configure emergency contacts for the SOS button
                  </Text>
                </View>
              </View>
            )}

            {/* Emergency Contacts Card */}
            <View style={styles.cardContainer}>
              <View style={styles.cardHeaderRow}>
                <View>
                  <Text style={styles.cardTitle}>Emergency Contacts</Text>
                  <Text style={styles.cardSubtitle}>Contacts for SOS alerts</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Add Emergency Contact"
                  onPress={openAddContact}
                  style={styles.addContactButton}
                >
                  <Ionicons name="add" size={17} color="#fff" />
                  <Text style={styles.addContactButtonText}>Add</Text>
                </Pressable>
              </View>

              {contacts.length === 0 ? (
                <Text style={styles.emptyNotice}>No emergency contacts added yet.</Text>
              ) : (
                <>
                  {contacts.slice(0, 3).map((contact, index) => (
                    <View key={contact.id}>
                      <View style={styles.contactItem}>
                        <View style={styles.contactAvatar}>
                          <Ionicons name="person" size={20} color="#cbd5e1" />
                        </View>
                        <View style={styles.contactInfo}>
                          <View style={styles.contactNameRow}>
                            <Text style={styles.contactName}>{contact.name}</Text>
                            {contact.is_primary && (
                              <View style={styles.primaryBadge}>
                                <Text style={styles.primaryBadgeText}>Primary</Text>
                              </View>
                            )}
                          </View>
                          <Text style={styles.contactPhone}>{contact.phone_number}</Text>
                          {!!contact.relationship && (
                            <Text style={styles.contactRelation}>{contact.relationship}</Text>
                          )}
                        </View>

                        {/* Actions */}
                        <View style={styles.contactActions}>
                          <Pressable
                            hitSlop={8}
                            onPress={() => openEditContact(contact)}
                            style={[styles.contactActionButton, styles.editActionButton]}
                          >
                            <Ionicons name="pencil" size={16} color="#38bdf8" />
                          </Pressable>
                          <Pressable
                            hitSlop={8}
                            onPress={() => deleteContact(contact)}
                            style={[styles.contactActionButton, styles.deleteActionButton]}
                          >
                            <Ionicons name="trash" size={16} color="#ef4444" />
                          </Pressable>
                        </View>
                      </View>
                      {index < Math.min(contacts.length, 3) - 1 && (
                        <View style={styles.itemDivider} />
                      )}
                    </View>
                  ))}

                  {contacts.length > 3 && (
                    <Pressable
                      testID="show-more-contacts"
                      accessibilityRole="button"
                      accessibilityLabel="Show all emergency contacts"
                      onPress={() => setActiveSubView('emergency-contacts')}
                      style={styles.showMoreButton}
                    >
                      <Text style={styles.showMoreText}>
                        Show More ({contacts.length})
                      </Text>
                      <Ionicons name="chevron-forward" size={16} color="#38bdf8" />
                    </Pressable>
                  )}
                </>
              )}
            </View>

            {/* Action Buttons */}
            <View style={styles.actionButtonsContainer}>
              {/* Export Report (PDF) */}
              <Pressable
                accessibilityRole="button"
                onPress={handleExportReport}
                style={({ pressed }) => [
                  styles.primaryActionButton,
                  pressed && styles.buttonPressed,
                ]}
              >
                <Ionicons name="document-text" size={20} color="#fff" style={styles.buttonIcon} />
                <Text style={styles.primaryActionButtonText}>Export Report (PDF)</Text>
              </Pressable>

              {/* Reset Inhaler Counter */}
              <Pressable
                accessibilityRole="button"
                disabled={actionBusy}
                onPress={handleResetInhaler}
                style={({ pressed }) => [
                  styles.darkActionButton,
                  pressed && styles.buttonPressed,
                ]}
              >
                <Text style={styles.darkActionButtonText}>
                  Reset Inhaler Counter ({inhalerCount?.total_doses ?? 30}/{inhalerCount?.total_doses ?? 30})
                </Text>
              </Pressable>

              {/* Delete All Recorded Triggers */}
              <Pressable
                accessibilityRole="button"
                disabled={actionBusy}
                onPress={handleDeleteAllTriggers}
                style={({ pressed }) => [
                  styles.dangerOutlineButton,
                  pressed && styles.buttonPressed,
                ]}
              >
                <Text style={styles.dangerOutlineButtonText}>Delete All Recorded Triggers</Text>
              </Pressable>

              {/* Logout Button */}
              <Pressable
                accessibilityRole="button"
                onPress={onSignOut}
                style={({ pressed }) => [
                  styles.logoutButton,
                  pressed && styles.buttonPressed,
                ]}
              >
                <Ionicons name="exit-outline" size={22} color="#fff" style={styles.buttonIcon} />
                <Text style={styles.logoutButtonText}>Logout</Text>
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>

      {/* Add / Edit Contact Modal */}
      {renderContactModal()}

      {/* Persistent Bottom Bar */}
      <View
        style={[
          styles.bottomBar,
          { height: insets.bottom + 64, paddingBottom: insets.bottom },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Switch to Map"
          onPress={onSwitchToMap}
          style={styles.tab}
        >
          <Ionicons name="map" size={21} style={styles.tabIcon} />
          <Text style={styles.tabLabel}>Map</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Profile screen active"
          style={styles.tab}
        >
          <Ionicons name="person" size={21} style={[styles.tabIcon, styles.activeTab]} />
          <Text style={[styles.tabLabel, styles.activeTab]}>Profile</Text>
        </Pressable>
      </View>

      {/* Bluetooth Discovery & Pairing Modal */}
      <BluetoothModal
        visible={bluetoothModalOpen}
        onClose={() => setBluetoothModalOpen(false)}
        onDeviceConnected={device => setConnectedDevice(device)}
        onDeviceDisconnected={() => setConnectedDevice(null)}
        onSyncDoses={handleSyncDosesFromDevice}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#0b1020',
  },
  topHeader: {
    paddingHorizontal: 20,
    paddingBottom: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#0b1020',
  },
  screenTitle: {
    color: '#ffffff',
    fontSize: 26,
    fontWeight: '700',
  },
  settingsIconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#1e293b',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#334155',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  loadingContainer: {
    paddingVertical: 80,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    color: '#94a3b8',
    fontSize: 14,
  },
  heroSection: {
    alignItems: 'center',
    marginVertical: 18,
  },
  avatarCircle: {
    width: 86,
    height: 86,
    borderRadius: 43,
    backgroundColor: '#334155',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#475569',
    marginBottom: 12,
  },
  userName: {
    color: '#ffffff',
    fontSize: 24,
    fontWeight: '700',
  },
  userRole: {
    color: '#94a3b8',
    fontSize: 14,
    marginTop: 4,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
  },
  statCard: {
    backgroundColor: '#1e293b',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#334155',
  },
  statCardHalf: {
    flex: 1,
  },
  statCardFull: {
    width: '100%',
    marginBottom: 16,
  },
  statIconBox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#33415588',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  statValue: {
    color: '#ffffff',
    fontSize: 26,
    fontWeight: '700',
    marginBottom: 4,
  },
  statLabel: {
    color: '#94a3b8',
    fontSize: 13,
  },
  cardContainer: {
    backgroundColor: '#151f32',
    borderRadius: 20,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#223049',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  cardTitle: {
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '700',
  },
  cardSubtitle: {
    color: '#8e9cb2',
    fontSize: 13,
    marginTop: 2,
  },
  iotHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  iotInnerBox: {
    backgroundColor: '#1c283e',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: '#2b3b55',
    marginBottom: 14,
  },
  iotRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  iotRowDivider: {
    height: 1,
    backgroundColor: '#2b3b55',
    marginVertical: 4,
  },
  iotLabel: {
    color: '#cbd5e1',
    fontSize: 14,
    fontWeight: '500',
  },
  iotStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  dotGreen: {
    backgroundColor: '#10b981',
  },
  dotRed: {
    backgroundColor: '#ef4444',
  },
  statusTextGreen: {
    color: '#10b981',
    fontSize: 14,
    fontWeight: '600',
  },
  statusTextRed: {
    color: '#ef4444',
    fontSize: 14,
    fontWeight: '600',
  },
  findDevicesButton: {
    backgroundColor: '#5b5dfa',
    borderRadius: 24,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  findDevicesButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  buttonIcon: {
    marginRight: 8,
  },
  buttonPressed: {
    opacity: 0.82,
  },
  chartWrapper: {
    backgroundColor: '#0c121e',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  chartInner: {
    height: 160,
    position: 'relative',
    justifyContent: 'space-between',
  },
  chartGridLine: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 20,
  },
  chartAxisLabel: {
    width: 20,
    color: '#64748b',
    fontSize: 11,
    textAlign: 'center',
  },
  gridLineDash: {
    flex: 1,
    height: 1,
    backgroundColor: '#1e293b',
    marginLeft: 8,
  },
  chartBarsContainer: {
    position: 'absolute',
    left: 28,
    right: 8,
    bottom: 0,
    top: 4,
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'flex-end',
  },
  barColumn: {
    alignItems: 'center',
    width: 32,
    height: '100%',
    justifyContent: 'flex-end',
  },
  barValueText: {
    color: '#38bdf8',
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 4,
  },
  barTrack: {
    width: 14,
    height: 100,
    borderRadius: 7,
    backgroundColor: '#1e293b',
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  barFill: {
    width: '100%',
    borderRadius: 7,
  },
  barDayText: {
    color: '#94a3b8',
    fontSize: 11,
    marginTop: 6,
  },
  calendarNavRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    marginBottom: 8,
  },
  calendarMonthText: {
    color: '#f1f5f9',
    fontSize: 15,
    fontWeight: '700',
  },
  calendarWeekdaysRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 8,
  },
  calendarWeekdayLabel: {
    width: 36,
    textAlign: 'center',
    color: '#8e9cb2',
    fontSize: 12,
    fontWeight: '600',
  },
  calendarDaysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
  },
  calendarDayCell: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 2,
    borderRadius: 19,
  },
  calendarDaySelected: {
    backgroundColor: '#2563eb',
  },
  calendarDayText: {
    color: '#e2e8f0',
    fontSize: 14,
  },
  calendarDayTextSelected: {
    color: '#ffffff',
    fontWeight: '700',
  },
  calendarDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    marginTop: 2,
  },
  calendarSelectedDayCard: {
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#1e293b',
    borderWidth: 1,
    borderColor: '#334155',
  },
  calendarSelectedTitle: {
    color: '#f1f5f9',
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 6,
  },
  calendarTriggerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#33415566',
  },
  calendarTriggerTime: {
    color: '#38bdf8',
    fontSize: 12,
    fontWeight: '600',
  },
  calendarTriggerInfo: {
    color: '#cbd5e1',
    fontSize: 12,
  },
  calendarNoTriggersText: {
    color: '#94a3b8',
    fontSize: 12,
    fontStyle: 'italic',
  },
  calendarLegendRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
    marginTop: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#2b3b55',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendLabel: {
    color: '#94a3b8',
    fontSize: 12,
  },
  visitedPlaceItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
  },
  rankBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#223249',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  rankBadgeText: {
    color: '#5b8bf7',
    fontSize: 15,
    fontWeight: '700',
  },
  visitedPlaceInfo: {
    flex: 1,
  },
  visitedPlaceCoords: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },
  visitedPlaceCount: {
    color: '#8e9cb2',
    fontSize: 13,
    marginTop: 2,
  },
  aqiPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: '#1f3554',
  },
  aqiPillText: {
    color: '#38bdf8',
    fontSize: 12,
    fontWeight: '700',
  },
  itemDivider: {
    height: 1,
    backgroundColor: '#202f45',
  },
  countBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#283552',
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: {
    color: '#7b95f7',
    fontSize: 13,
    fontWeight: '700',
  },
  markedPlaceItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#202f45',
  },
  itemPressed: {
    opacity: 0.75,
  },
  markedIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#1f2e46',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  markedInfo: {
    flex: 1,
  },
  markedCoords: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },
  markedDate: {
    color: '#8e9cb2',
    fontSize: 12,
    marginTop: 2,
  },
  markedWeather: {
    color: '#64748b',
    fontSize: 12,
    marginTop: 2,
  },
  aqiPillSquare: {
    minWidth: 38,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#2563eb',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  aqiPillSquareText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  summaryInnerBox: {
    backgroundColor: '#1c283e',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#2b3b55',
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  summaryDivider: {
    height: 1,
    backgroundColor: '#2b3b55',
    marginVertical: 4,
  },
  summaryLabel: {
    color: '#cbd5e1',
    fontSize: 14,
  },
  summaryCategoryValue: {
    fontSize: 14,
    fontWeight: '700',
  },
  summaryValueText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  textGreen: {
    color: '#10b981',
  },
  textYellow: {
    color: '#f59e0b',
  },
  textRed: {
    color: '#ef4444',
  },
  emergencySetupAlert: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fef2f2',
    borderRadius: 16,
    padding: 14,
    marginBottom: 16,
    gap: 12,
  },
  emergencyAlertIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#fee2e2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emergencyAlertContent: {
    flex: 1,
  },
  emergencyAlertTitle: {
    color: '#991b1b',
    fontSize: 15,
    fontWeight: '700',
  },
  emergencyAlertSubtitle: {
    color: '#b91c1c',
    fontSize: 12,
    marginTop: 2,
  },
  addContactButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#5b5dfa',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    gap: 4,
  },
  addContactButtonText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  contactItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
  },
  contactAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#223249',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  contactInfo: {
    flex: 1,
  },
  contactNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  contactName: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  primaryBadge: {
    backgroundColor: '#064e3b',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  primaryBadgeText: {
    color: '#34d399',
    fontSize: 11,
    fontWeight: '600',
  },
  contactPhone: {
    color: '#cbd5e1',
    fontSize: 13,
    marginTop: 2,
  },
  contactRelation: {
    color: '#8e9cb2',
    fontSize: 12,
    marginTop: 1,
  },
  contactActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  contactActionButton: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editActionButton: {
    backgroundColor: '#1e293b',
  },
  deleteActionButton: {
    backgroundColor: '#451a1a',
  },
  emptyNotice: {
    color: '#8e9cb2',
    fontSize: 13,
    fontStyle: 'italic',
    paddingVertical: 8,
  },
  actionButtonsContainer: {
    gap: 12,
    marginTop: 8,
    marginBottom: 20,
  },
  primaryActionButton: {
    backgroundColor: '#5b5dfa',
    borderRadius: 16,
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryActionButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  darkActionButton: {
    backgroundColor: '#172338',
    borderRadius: 16,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#263750',
  },
  darkActionButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
  dangerOutlineButton: {
    backgroundColor: '#fee2e2',
    borderRadius: 16,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerOutlineButtonText: {
    color: '#dc2626',
    fontSize: 14,
    fontWeight: '700',
  },
  logoutButton: {
    backgroundColor: '#ef4444',
    borderRadius: 16,
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: '#00000088',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    backgroundColor: '#151f32',
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: '#334155',
  },
  modalTitle: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 16,
  },
  inputLabel: {
    color: '#cbd5e1',
    fontSize: 13,
    marginBottom: 6,
  },
  textInput: {
    backgroundColor: '#1e293b',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 12,
    height: 44,
    paddingHorizontal: 12,
    color: '#ffffff',
    fontSize: 14,
    marginBottom: 14,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginVertical: 10,
  },
  switchInfo: {
    flex: 1,
    paddingRight: 10,
  },
  switchLabel: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
  switchSubLabel: {
    color: '#8e9cb2',
    fontSize: 12,
    marginTop: 2,
  },
  modalActionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    marginTop: 20,
  },
  modalCancelButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#1e293b',
  },
  modalCancelText: {
    color: '#cbd5e1',
    fontSize: 14,
    fontWeight: '600',
  },
  modalSaveButton: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#5b5dfa',
    alignItems: 'center',
  },
  modalSaveText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#0b1020',
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#172239',
  },
  tab: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '50%',
  },
  tabIcon: {
    color: '#8490a6',
    height: 25,
  },
  tabLabel: {
    color: '#8490a6',
    fontSize: 12,
  },
  activeTab: {
    color: '#39c9a7',
  },
  subPageHeader: {
    paddingHorizontal: 16,
    paddingBottom: 14,
    backgroundColor: '#0b1020',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  subPageBackButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 1,
  },
  subPageTitle: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '700',
  },
  showMoreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 14,
    marginTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#223049',
  },
  showMoreText: {
    color: '#38bdf8',
    fontSize: 14,
    fontWeight: '700',
  },
});
