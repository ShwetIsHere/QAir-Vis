import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as SecureStore from 'expo-secure-store';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SupabaseClient, User } from '@supabase/supabase-js';

type SettingsScreenProps = {
  client: SupabaseClient;
  user: User;
  onBack: () => void;
  onClearCacheAndSignOut: () => Promise<void>;
};

type UserSettings = {
  notifications_enabled: boolean;
  location_tracking_enabled: boolean;
  dark_mode_enabled: boolean;
  aqi_alert_threshold: number;
};

export default function SettingsScreen({
  client,
  user,
  onBack,
  onClearCacheAndSignOut,
}: SettingsScreenProps) {
  const insets = useSafeAreaInsets();

  // Settings state from database
  const [settings, setSettings] = useState<UserSettings>({
    notifications_enabled: true,
    location_tracking_enabled: true,
    dark_mode_enabled: false,
    aqi_alert_threshold: 100,
  });
  const [loading, setLoading] = useState(true);

  // Modal dialog states
  const [privacyModalVisible, setPrivacyModalVisible] = useState(false);
  const [clearCacheModalVisible, setClearCacheModalVisible] = useState(false);
  const [helpCenterModalVisible, setHelpCenterModalVisible] = useState(false);
  const [contactUsModalVisible, setContactUsModalVisible] = useState(false);
  const [aboutModalVisible, setAboutModalVisible] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);

  // Load existing settings from user_settings table
  useEffect(() => {
    let active = true;
    async function loadSettings() {
      try {
        const { data, error } = await client
          .from('user_settings')
          .select('*')
          .eq('user_id', user.id)
          .maybeSingle();

        if (error) {
          console.warn('Error fetching user_settings:', error.message);
          return;
        }

        if (active && data) {
          setSettings({
            notifications_enabled: data.notifications_enabled ?? true,
            location_tracking_enabled: data.location_tracking_enabled ?? true,
            dark_mode_enabled: data.dark_mode_enabled ?? false,
            aqi_alert_threshold: data.aqi_alert_threshold ?? 100,
          });
        }
      } catch (err) {
        console.warn('Failed to load settings:', err);
      } finally {
        if (active) setLoading(false);
      }
    }

    loadSettings();
    return () => {
      active = false;
    };
  }, [client, user.id]);

  // Persist updated settings to user_settings table
  async function updateSetting<K extends keyof UserSettings>(key: K, value: UserSettings[K]) {
    const updated = { ...settings, [key]: value };
    setSettings(updated);

    try {
      await client.from('user_settings').upsert(
        {
          user_id: user.id,
          notifications_enabled: updated.notifications_enabled,
          location_tracking_enabled: updated.location_tracking_enabled,
          dark_mode_enabled: updated.dark_mode_enabled,
          aqi_alert_threshold: updated.aqi_alert_threshold,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      );
    } catch (err) {
      console.warn('Failed to update setting in database:', err);
    }
  }

  // Handle Clear Cache & Restart
  async function executeClearCache() {
    setClearingCache(true);
    try {
      // 1. Clear Expo SecureStore tokens/keys
      try {
        await SecureStore.deleteItemAsync('supabase.auth.token');
      } catch {}

      // 2. Clear Supabase auth session and log out
      await onClearCacheAndSignOut();
    } catch (err) {
      console.warn('Error during clear cache:', err);
    } finally {
      setClearingCache(false);
      setClearCacheModalVisible(false);
    }
  }

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" />

      {/* Top App Bar */}
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to Profile"
          onPress={onBack}
          hitSlop={12}
          style={styles.backButton}
        >
          <Ionicons name="arrow-back" size={24} color="#ffffff" />
          <Text style={styles.headerTitle}>Settings</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 36 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Settings Hero Block */}
        <View style={styles.heroBlock}>
          <View style={styles.heroIconCircle}>
            <Ionicons name="settings" size={32} color="#ffffff" />
          </View>
          <View style={styles.heroTextContainer}>
            <Text style={styles.heroTitle}>Settings</Text>
            <Text style={styles.heroSubtitle}>Customize your experience</Text>
          </View>
        </View>

        {loading ? (
          <ActivityIndicator color="#39c9a7" style={styles.loader} />
        ) : (
          <>
            {/* PRIVACY & SECURITY Section */}
            <View style={styles.sectionContainer}>
              <Text style={styles.sectionHeader}>PRIVACY & SECURITY</Text>
              <Pressable
                testID="privacy-item"
                accessibilityRole="button"
                onPress={() => setPrivacyModalVisible(true)}
                style={({ pressed }) => [
                  styles.cardItem,
                  pressed && styles.cardItemPressed,
                ]}
              >
                <View style={styles.itemIconContainer}>
                  <Ionicons name="shield-checkmark" size={20} color="#38bdf8" />
                </View>
                <View style={styles.itemTextContainer}>
                  <Text style={styles.itemTitle}>Privacy & Security</Text>
                  <Text style={styles.itemSubtitle}>View our privacy policy</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#64748b" />
              </Pressable>
            </View>

            {/* PREFERENCES Section */}
            <View style={styles.sectionContainer}>
              <Text style={styles.sectionHeader}>PREFERENCES</Text>

              {/* Push Notifications */}
              <View style={styles.cardItem}>
                <View style={styles.itemIconContainer}>
                  <Ionicons name="notifications" size={20} color="#38bdf8" />
                </View>
                <View style={styles.itemTextContainer}>
                  <Text style={styles.itemTitle}>Push Notifications</Text>
                  <Text style={styles.itemSubtitle}>Receive air quality alerts</Text>
                </View>
                <Switch
                  value={settings.notifications_enabled}
                  onValueChange={val => updateSetting('notifications_enabled', val)}
                  trackColor={{ false: '#334155', true: '#38bdf8' }}
                  thumbColor={settings.notifications_enabled ? '#ffffff' : '#94a3b8'}
                />
              </View>

              {/* Location Tracking */}
              <View style={[styles.cardItem, styles.cardItemSpaced]}>
                <View style={styles.itemIconContainer}>
                  <Ionicons name="location" size={20} color="#38bdf8" />
                </View>
                <View style={styles.itemTextContainer}>
                  <Text style={styles.itemTitle}>Location Tracking</Text>
                  <Text style={styles.itemSubtitle}>Track your location for triggers</Text>
                </View>
                <Switch
                  value={settings.location_tracking_enabled}
                  onValueChange={val => updateSetting('location_tracking_enabled', val)}
                  trackColor={{ false: '#334155', true: '#38bdf8' }}
                  thumbColor={settings.location_tracking_enabled ? '#ffffff' : '#94a3b8'}
                />
              </View>

              {/* Dark Mode */}
              <View style={[styles.cardItem, styles.cardItemSpaced]}>
                <View style={styles.itemIconContainer}>
                  <Ionicons name="moon" size={20} color="#38bdf8" />
                </View>
                <View style={styles.itemTextContainer}>
                  <Text style={styles.itemTitle}>Dark Mode</Text>
                  <Text style={styles.itemSubtitle}>Coming soon in next update</Text>
                </View>
                <Switch
                  value={settings.dark_mode_enabled}
                  onValueChange={val => updateSetting('dark_mode_enabled', val)}
                  trackColor={{ false: '#334155', true: '#38bdf8' }}
                  thumbColor="#ffffff"
                  disabled
                />
              </View>
            </View>

            {/* DATA MANAGEMENT Section */}
            <View style={styles.sectionContainer}>
              <Text style={styles.sectionHeader}>DATA MANAGEMENT</Text>
              <Pressable
                testID="clear-cache-item"
                accessibilityRole="button"
                onPress={() => setClearCacheModalVisible(true)}
                style={({ pressed }) => [
                  styles.cardItem,
                  pressed && styles.cardItemPressed,
                ]}
              >
                <View style={styles.itemIconContainer}>
                  <Ionicons name="trash" size={20} color="#38bdf8" />
                </View>
                <View style={styles.itemTextContainer}>
                  <Text style={styles.itemTitle}>Clear Cache</Text>
                  <Text style={styles.itemSubtitle}>Free up storage space</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#64748b" />
              </Pressable>
            </View>

            {/* SUPPORT Section */}
            <View style={styles.sectionContainer}>
              <Text style={styles.sectionHeader}>SUPPORT</Text>

              {/* Help Center */}
              <Pressable
                accessibilityRole="button"
                onPress={() => setHelpCenterModalVisible(true)}
                style={({ pressed }) => [
                  styles.cardItem,
                  pressed && styles.cardItemPressed,
                ]}
              >
                <View style={styles.itemIconContainer}>
                  <Ionicons name="help-circle" size={20} color="#38bdf8" />
                </View>
                <View style={styles.itemTextContainer}>
                  <Text style={styles.itemTitle}>Help Center</Text>
                  <Text style={styles.itemSubtitle}>FAQs and user guide</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#64748b" />
              </Pressable>

              {/* Contact Us */}
              <Pressable
                accessibilityRole="button"
                onPress={() => setContactUsModalVisible(true)}
                style={({ pressed }) => [
                  styles.cardItem,
                  styles.cardItemSpaced,
                  pressed && styles.cardItemPressed,
                ]}
              >
                <View style={styles.itemIconContainer}>
                  <Ionicons name="mail" size={20} color="#38bdf8" />
                </View>
                <View style={styles.itemTextContainer}>
                  <Text style={styles.itemTitle}>Contact Us</Text>
                  <Text style={styles.itemSubtitle}>Get in touch with support</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#64748b" />
              </Pressable>
            </View>

            {/* ABOUT Section */}
            <View style={styles.sectionContainer}>
              <Text style={styles.sectionHeader}>ABOUT</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setAboutModalVisible(true)}
                style={({ pressed }) => [
                  styles.cardItem,
                  pressed && styles.cardItemPressed,
                ]}
              >
                <View style={styles.itemIconContainer}>
                  <Ionicons name="information-circle" size={20} color="#38bdf8" />
                </View>
                <View style={styles.itemTextContainer}>
                  <Text style={styles.itemTitle}>About QAir</Text>
                  <Text style={styles.itemSubtitle}>Version 1.0.0</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#64748b" />
              </Pressable>
            </View>

            {/* Footer */}
            <View style={styles.footerContainer}>
              <Text style={styles.footerText}>Made with care for asthma patients</Text>
              <Text style={styles.footerCopyright}>© 2025 QAir App</Text>
            </View>
          </>
        )}
      </ScrollView>

      {/* 1. Privacy & Security Modal Dialog */}
      <Modal
        visible={privacyModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPrivacyModalVisible(false)}
      >
        <View style={styles.dialogOverlay}>
          <View style={styles.dialogCard}>
            <Text style={styles.dialogTitle}>Privacy & Security</Text>
            <Text style={styles.dialogDescription}>
              Your data is encrypted and stored securely. We never share your personal information
              with third parties.
            </Text>
            <View style={styles.bulletList}>
              <Text style={styles.bulletItem}>• End-to-end encryption</Text>
              <Text style={styles.bulletItem}>• Secure cloud storage</Text>
              <Text style={styles.bulletItem}>• GDPR compliant</Text>
              <Text style={styles.bulletItem}>• No data selling</Text>
            </View>
            <View style={styles.dialogButtonRowSingle}>
              <Pressable
                onPress={() => setPrivacyModalVisible(false)}
                style={styles.dialogActionPressable}
              >
                <Text style={styles.dialogActionTealText}>OK</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* 2. Clear Cache & Restart Modal Dialog */}
      <Modal
        visible={clearCacheModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => !clearingCache && setClearCacheModalVisible(false)}
      >
        <View style={styles.dialogOverlay}>
          <View style={styles.dialogCard}>
            <Text style={styles.dialogTitle}>Clear Cache & Restart</Text>
            <Text style={styles.dialogDescription}>
              This will clear all cached data and restart the app fresh. Your trigger data will be
              preserved in the database.
            </Text>
            <View style={styles.dialogButtonRow}>
              <Pressable
                disabled={clearingCache}
                onPress={() => setClearCacheModalVisible(false)}
                style={styles.dialogActionPressable}
              >
                <Text style={styles.dialogActionTealText}>CANCEL</Text>
              </Pressable>
              <Pressable
                testID="clear-restart-btn"
                disabled={clearingCache}
                onPress={executeClearCache}
                style={styles.dialogActionPressable}
              >
                {clearingCache ? (
                  <ActivityIndicator size="small" color="#10b981" />
                ) : (
                  <Text style={[styles.dialogActionTealText, styles.dialogActionBold]}>
                    CLEAR & RESTART
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* 3. Help Center Modal Dialog */}
      <Modal
        visible={helpCenterModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setHelpCenterModalVisible(false)}
      >
        <View style={styles.dialogOverlay}>
          <View style={styles.dialogCard}>
            <Text style={styles.dialogTitle}>Help Center</Text>
            <Text style={styles.dialogDescription}>Choose an option:</Text>
            <View style={styles.dialogButtonRowOptions}>
              <Pressable
                onPress={() => setHelpCenterModalVisible(false)}
                style={styles.dialogActionPressable}
              >
                <Text style={styles.dialogActionTealText}>FAQ</Text>
              </Pressable>
              <Pressable
                onPress={() => setHelpCenterModalVisible(false)}
                style={styles.dialogActionPressable}
              >
                <Text style={styles.dialogActionTealText}>USER GUIDE</Text>
              </Pressable>
              <View style={styles.tutorialButtonHighlight}>
                <Pressable
                  onPress={() => setHelpCenterModalVisible(false)}
                  style={styles.dialogActionPressable}
                >
                  <Text style={styles.dialogActionTealText}>VIDEO TUTORIALS</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* 4. Contact Us Modal Dialog */}
      <Modal
        visible={contactUsModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setContactUsModalVisible(false)}
      >
        <View style={styles.dialogOverlay}>
          <View style={styles.dialogCard}>
            <Text style={styles.dialogTitle}>Contact Us</Text>
            <Text style={styles.dialogDescription}>
              Have feedback, questions, or need help? You can reach our support team directly at:
            </Text>
            <Text style={[styles.dialogDescription, styles.dialogBoldEmail]}>
              support@qairapp.com
            </Text>
            <View style={styles.dialogButtonRowSingle}>
              <Pressable
                onPress={() => setContactUsModalVisible(false)}
                style={styles.dialogActionPressable}
              >
                <Text style={styles.dialogActionTealText}>OK</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* 5. About QAir Modal Dialog */}
      <Modal
        visible={aboutModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setAboutModalVisible(false)}
      >
        <View style={styles.dialogOverlay}>
          <View style={styles.dialogCard}>
            <Text style={styles.dialogTitle}>About QAir</Text>
            <Text style={styles.dialogDescription}>
              QAir-Vis (Version 1.0.0) is a comprehensive asthma trigger tracker and personal
              air-quality analytics companion.
            </Text>
            <Text style={[styles.dialogDescription, { marginTop: 6 }]}>
              Built with precision environmental sensors, localized Open-Meteo live feeds, and
              instant emergency SOS features.
            </Text>
            <View style={styles.dialogButtonRowSingle}>
              <Pressable
                onPress={() => setAboutModalVisible(false)}
                style={styles.dialogActionPressable}
              >
                <Text style={styles.dialogActionTealText}>OK</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#0b1020',
  },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: '#0b1020',
    flexDirection: 'row',
    alignItems: 'center',
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    color: '#ffffff',
    fontSize: 22,
    fontWeight: '700',
  },
  content: {
    paddingHorizontal: 18,
    paddingTop: 8,
  },
  heroBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#152136',
    borderRadius: 18,
    padding: 16,
    marginVertical: 12,
    borderWidth: 1,
    borderColor: '#22324b',
    gap: 14,
  },
  heroIconCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: '#223249',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#334766',
  },
  heroTextContainer: {
    flex: 1,
  },
  heroTitle: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '700',
  },
  heroSubtitle: {
    color: '#8e9cb2',
    fontSize: 13,
    marginTop: 2,
  },
  loader: {
    marginVertical: 40,
  },
  sectionContainer: {
    marginBottom: 20,
  },
  sectionHeader: {
    color: '#8e9cb2',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginBottom: 10,
    marginLeft: 4,
  },
  cardItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#152136',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#22324b',
  },
  cardItemSpaced: {
    marginTop: 10,
  },
  cardItemPressed: {
    opacity: 0.8,
    backgroundColor: '#1b2a44',
  },
  itemIconContainer: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#202f47',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  itemTextContainer: {
    flex: 1,
  },
  itemTitle: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },
  itemSubtitle: {
    color: '#8e9cb2',
    fontSize: 12,
    marginTop: 2,
  },
  footerContainer: {
    alignItems: 'center',
    marginTop: 24,
    marginBottom: 20,
  },
  footerText: {
    color: '#64748b',
    fontSize: 13,
  },
  footerCopyright: {
    color: '#64748b',
    fontSize: 12,
    marginTop: 4,
  },

  // Modal Dialog Styles (Matching Android Native Material Dialogs in Screenshots)
  dialogOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 28,
  },
  dialogCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#ffffff',
    borderRadius: 6,
    paddingHorizontal: 24,
    paddingTop: 22,
    paddingBottom: 16,
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  dialogTitle: {
    color: '#1e293b',
    fontSize: 19,
    fontWeight: '700',
    marginBottom: 12,
  },
  dialogDescription: {
    color: '#334155',
    fontSize: 14,
    lineHeight: 21,
  },
  dialogBoldEmail: {
    color: '#0f766e',
    fontWeight: '700',
    marginTop: 8,
  },
  bulletList: {
    marginTop: 12,
    marginBottom: 6,
    gap: 4,
  },
  bulletItem: {
    color: '#334155',
    fontSize: 14,
    lineHeight: 20,
  },
  dialogButtonRowSingle: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 18,
  },
  dialogButtonRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 16,
    marginTop: 22,
  },
  dialogButtonRowOptions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 12,
    marginTop: 22,
    flexWrap: 'wrap',
  },
  dialogActionPressable: {
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  dialogActionTealText: {
    color: '#0d9488',
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  dialogActionBold: {
    fontWeight: '800',
  },
  tutorialButtonHighlight: {
    backgroundColor: '#f0fdfa',
    borderRadius: 4,
  },
});
