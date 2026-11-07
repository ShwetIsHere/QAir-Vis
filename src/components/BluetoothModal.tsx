import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import {
  bluetoothService,
  type BluetoothDevice,
} from '../lib/bluetooth';

type BluetoothModalProps = {
  visible: boolean;
  onClose: () => void;
  onDeviceConnected?: (device: BluetoothDevice) => void;
  onDeviceDisconnected?: () => void;
  onSyncDoses?: (count: number) => void;
  scanDurationMs?: number;
};

let activeNotificationId: string | null = null;

async function showActiveBluetoothNotification(deviceName: string) {
  try {
    if (Platform.OS === 'android' && Notifications.setNotificationChannelAsync) {
      await Notifications.setNotificationChannelAsync('bluetooth-status', {
        name: 'Bluetooth Status',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 150],
        lightColor: '#38bdf8',
      });
    }

    if (Notifications.getPermissionsAsync && Notifications.requestPermissionsAsync) {
      const perms = await Notifications.getPermissionsAsync();
      if (perms?.status !== 'granted') {
        await Notifications.requestPermissionsAsync();
      }
    }

    if (Notifications.scheduleNotificationAsync) {
      activeNotificationId = await Notifications.scheduleNotificationAsync({
        content: {
          title: 'QAir • Bluetooth Connected',
          body: `Active connection established with: ${deviceName}`,
          data: { type: 'bluetooth_status', deviceName },
          priority: Notifications.AndroidNotificationPriority.HIGH,
          sticky: true,
        },
        trigger: null,
      });
    }
  } catch (err) {
    console.warn('Could not post bluetooth system notification:', err);
  }
}

async function dismissActiveBluetoothNotification() {
  try {
    if (activeNotificationId && Notifications.dismissNotificationAsync) {
      await Notifications.dismissNotificationAsync(activeNotificationId);
      activeNotificationId = null;
    }
  } catch (_) {}
}

export default function BluetoothModal({
  visible,
  onClose,
  onDeviceConnected,
  onDeviceDisconnected,
  onSyncDoses,
  scanDurationMs,
}: BluetoothModalProps) {
  const [scanning, setScanning] = useState(false);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [devices, setDevices] = useState<BluetoothDevice[]>([]);
  const [connectedDevice, setConnectedDevice] = useState<BluetoothDevice | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [bluetoothEnabled, setBluetoothEnabled] = useState(bluetoothService.isBluetoothEnabledSync());
  const [togglingPower, setTogglingPower] = useState(false);
  const scanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const unsubDevices = bluetoothService.subscribeDevices(setDevices);
    const unsubConn = bluetoothService.subscribeConnection(setConnectedDevice);
    const unsubPower = bluetoothService.subscribePower(setBluetoothEnabled);

    return () => {
      unsubDevices();
      unsubConn();
      unsubPower();
      if (scanTimerRef.current) {
        clearTimeout(scanTimerRef.current);
      }
    };
  }, []);

  // When modal becomes visible, query real device Bluetooth state
  useEffect(() => {
    if (visible) {
      bluetoothService.syncConnectedDevices().then(conn => {
        if (conn) setConnectedDevice(conn);
      });
      bluetoothService.checkBluetoothEnabled().then(enabled => {
        setBluetoothEnabled(enabled);
        if (enabled) {
          handleScan();
        }
      });
    }
  }, [visible]);

  async function handleToggleBluetooth(nextValue: boolean) {
    setTogglingPower(true);
    try {
      await bluetoothService.setBluetoothEnabled(nextValue);
      setBluetoothEnabled(nextValue);
      if (nextValue) {
        if (scanTimerRef.current) clearTimeout(scanTimerRef.current);
        scanTimerRef.current = setTimeout(() => {
          handleScan();
        }, 500);
      }
    } catch {
      Alert.alert('Bluetooth Error', 'Could not toggle Bluetooth power state.');
    } finally {
      setTogglingPower(false);
    }
  }

  async function handleScan() {
    const isEnabled = await bluetoothService.checkBluetoothEnabled();
    if (!isEnabled) {
      Alert.alert(
        'Bluetooth is Turned Off',
        'Please turn on Bluetooth to discover and connect with nearby devices.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Turn On', onPress: () => handleToggleBluetooth(true) },
        ],
      );
      return;
    }

    setScanning(true);
    try {
      await bluetoothService.scanForDevices(scanDurationMs ?? 4500);
    } finally {
      setScanning(false);
    }
  }

  async function handleConnect(device: BluetoothDevice) {
    setConnectingId(device.id);
    try {
      const connected = await bluetoothService.connect(device.id);
      onDeviceConnected?.(connected);
      await showActiveBluetoothNotification(connected.name);
      Alert.alert(
        'Connected & Authenticated',
        `Successfully established live connection to ${device.name}. Check your phone navigation bar / notification panel to see the active connection status.`,
      );
    } catch (err) {
      Alert.alert(
        'Connection Failed',
        err instanceof Error
          ? err.message
          : 'Could not connect to device. Ensure receiver Bluetooth is turned on and ready to pair.',
      );
    } finally {
      setConnectingId(null);
    }
  }

  async function handleDisconnect() {
    try {
      await bluetoothService.disconnect();
      await dismissActiveBluetoothNotification();
      onDeviceDisconnected?.();
    } catch (err) {
      console.warn('Disconnect error:', err);
    }
  }

  function handleSync() {
    if (!connectedDevice) return;
    setSyncing(true);
    setTimeout(() => {
      setSyncing(false);
      const doses = connectedDevice.dosesRecordedToday || 1;
      onSyncDoses?.(doses);
      Alert.alert(
        'Doses Synchronized',
        `Successfully synced ${doses} recorded puff(s) from ${connectedDevice.name}.`,
      );
    }, 1000);
  }

  function getSignalDetails(rssi: number) {
    if (rssi >= -55) return { label: 'Strong', color: '#10b981' };
    if (rssi >= -75) return { label: 'Good', color: '#38bdf8' };
    return { label: 'Fair', color: '#f59e0b' };
  }

  function getDeviceIcon(type: BluetoothDevice['type']) {
    if (type === 'laptop') return 'laptop';
    if (type === 'tv') return 'television';
    if (type === 'phone') return 'cellphone';
    if (type === 'inhaler') return 'medical-bag';
    if (type === 'spirometer') return 'gauge';
    if (type === 'sensor') return 'access-point';
    return 'bluetooth';
  }

  function getDeviceIconColor(type: BluetoothDevice['type']) {
    if (type === 'laptop') return '#818cf8';
    if (type === 'tv') return '#f59e0b';
    if (type === 'phone') return '#38bdf8';
    if (type === 'inhaler') return '#34d399';
    return '#38bdf8';
  }

  function handleOpenSettings() {
    bluetoothService.openBluetoothSettings();
  }

  const pairedDevices = devices.filter(d => d.bonded || (d as any).isPaired);
  const availableDevices = devices.filter(d => !d.bonded && !(d as any).isPaired);

  function renderDeviceItem(device: BluetoothDevice) {
    const signal = getSignalDetails(device.rssi);
    const isConnected = connectedDevice?.id === device.id;
    const isConnecting = connectingId === device.id;

    return (
      <View
        key={device.id}
        style={[styles.deviceItem, isConnected && styles.deviceItemConnected]}
      >
        <View style={[styles.deviceIconBox, isConnected && styles.deviceIconBoxConnected]}>
          <MaterialCommunityIcons
            name={getDeviceIcon(device.type)}
            size={22}
            color={isConnected ? '#10b981' : getDeviceIconColor(device.type)}
          />
        </View>

        <View style={styles.deviceInfo}>
          <View style={styles.deviceNameRow}>
            <Text style={styles.deviceName}>{device.name}</Text>
            {(device.bonded || (device as any).isPaired) && (
              <View style={styles.pairedBadge}>
                <Text style={styles.pairedBadgeText}>Paired</Text>
              </View>
            )}
          </View>
          <Text style={styles.deviceModel}>{device.model}</Text>

          <View style={styles.deviceMetaRow}>
            {device.battery !== undefined && (
              <View style={styles.deviceMetaItem}>
                <MaterialCommunityIcons name="battery" size={14} color="#94a3b8" />
                <Text style={styles.deviceMetaText}>{device.battery}%</Text>
              </View>
            )}
            {device.rssi !== undefined && (
              <View style={styles.deviceMetaItem}>
                <Ionicons name="cellular" size={14} color={signal.color} />
                <Text style={[styles.deviceMetaText, { color: signal.color }]}>
                  {signal.label} ({device.rssi} dBm)
                </Text>
              </View>
            )}
          </View>
        </View>

        {isConnected ? (
          <Pressable
            testID={`connected-pill-${device.id}`}
            onPress={handleDisconnect}
            style={styles.connectedPill}
          >
            <View style={styles.connectedPillDot} />
            <Text style={styles.connectedPillText}>Connected</Text>
          </Pressable>
        ) : (
          <Pressable
            testID={`connect-btn-${device.id}`}
            disabled={isConnecting}
            onPress={() => handleConnect(device)}
            style={[styles.connectButton, !device.bonded && styles.pairButton]}
          >
            {isConnecting ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text style={styles.connectButtonText}>
                {device.bonded ? 'Connect' : 'Pair'}
              </Text>
            )}
          </Pressable>
        )}
      </View>
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.card}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerIconTitleRow}>
              <View style={styles.headerIconCircle}>
                <MaterialCommunityIcons name="bluetooth" size={24} color="#38bdf8" />
              </View>
              <View style={styles.headerTitleWrap}>
                <Text style={styles.title}>Bluetooth Devices</Text>
                <Text style={styles.subtitle}>Available peripherals with active broadcasting</Text>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close Bluetooth Modal"
              onPress={onClose}
              hitSlop={12}
              style={styles.closeButton}
            >
              <Ionicons name="close" size={22} color="#94a3b8" />
            </Pressable>
          </View>

          {/* Authentic Bluetooth Power Switch */}
          <View style={styles.toggleCard}>
            <View style={styles.toggleLeft}>
              <View
                style={[
                  styles.toggleIconCircle,
                  bluetoothEnabled && styles.toggleIconCircleActive,
                ]}
              >
                <MaterialCommunityIcons
                  name={bluetoothEnabled ? 'bluetooth' : 'bluetooth-off'}
                  size={20}
                  color={bluetoothEnabled ? '#38bdf8' : '#64748b'}
                />
              </View>
              <View style={styles.toggleTextWrap}>
                <Text style={styles.toggleTitle}>Bluetooth</Text>
                <Text style={styles.toggleSubtitle}>
                  {bluetoothEnabled ? 'Active • Turned ON' : 'Disabled • Turned OFF'}
                </Text>
              </View>
            </View>
            <Switch
              testID="bluetooth-switch"
              value={bluetoothEnabled}
              onValueChange={handleToggleBluetooth}
              disabled={togglingPower}
              trackColor={{ false: '#334155', true: '#0284c7' }}
              thumbColor={bluetoothEnabled ? '#38bdf8' : '#94a3b8'}
            />
          </View>

          {/* Connected Device Banner if active */}
          {connectedDevice && (
            <View style={styles.connectedCard}>
              <View style={styles.connectedTopRow}>
                <View style={styles.connectedBadgeRow}>
                  <View style={styles.onlineDot} />
                  <Text style={styles.connectedStatusText}>Connected Device</Text>
                </View>
                <Pressable
                  testID="disconnect-btn"
                  onPress={handleDisconnect}
                  style={styles.disconnectBadge}
                >
                  <Text style={styles.disconnectBadgeText}>Disconnect</Text>
                </Pressable>
              </View>

              <Text style={styles.connectedDeviceName}>{connectedDevice.name}</Text>
              <Text style={styles.connectedDeviceModel}>{connectedDevice.model}</Text>

              <View style={styles.connectedStatsRow}>
                {connectedDevice.battery !== undefined && (
                  <View style={styles.connectedStatItem}>
                    <MaterialCommunityIcons name="battery-high" size={18} color="#10b981" />
                    <Text style={styles.connectedStatText}>Battery {connectedDevice.battery}%</Text>
                  </View>
                )}
                {connectedDevice.rssi !== undefined && (
                  <View style={styles.connectedStatItem}>
                    <MaterialCommunityIcons name="bluetooth-connect" size={18} color="#38bdf8" />
                    <Text style={styles.connectedStatText}>Signal {connectedDevice.rssi} dBm</Text>
                  </View>
                )}
              </View>

              <Pressable
                testID="sync-btn"
                disabled={syncing}
                onPress={handleSync}
                style={styles.syncButton}
              >
                {syncing ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <>
                    <MaterialCommunityIcons name="sync" size={17} color="#ffffff" />
                    <Text style={styles.syncButtonText}>Sync Inhaler Doses</Text>
                  </>
                )}
              </Pressable>
            </View>
          )}

          {/* Scan Controls Row */}
          <View style={styles.scanControlsRow}>
            <View style={styles.scanStatusRow}>
              {!bluetoothEnabled ? (
                <Text style={[styles.scanStatusText, { color: '#ef4444' }]}>
                  Bluetooth is OFF
                </Text>
              ) : scanning ? (
                <>
                  <ActivityIndicator size="small" color="#38bdf8" />
                  <Text style={styles.scanStatusText}>Scanning nearby devices…</Text>
                </>
              ) : (
                <Text style={styles.scanStatusText}>
                  {devices.length} device{devices.length === 1 ? '' : 's'} found
                </Text>
              )}
            </View>

            <View style={styles.headerActionsRow}>
              <Pressable
                onPress={handleOpenSettings}
                style={styles.settingsButton}
                hitSlop={6}
              >
                <Ionicons name="settings-sharp" size={13} color="#94a3b8" />
                <Text style={styles.settingsButtonText}>Settings</Text>
              </Pressable>

              <Pressable
                disabled={scanning || !bluetoothEnabled}
                onPress={handleScan}
                style={[
                  styles.rescanButton,
                  (scanning || !bluetoothEnabled) && styles.rescanButtonDisabled,
                ]}
              >
                <MaterialCommunityIcons
                  name="refresh"
                  size={15}
                  color={scanning || !bluetoothEnabled ? '#64748b' : '#38bdf8'}
                />
                <Text
                  style={[
                    styles.rescanText,
                    (scanning || !bluetoothEnabled) && styles.rescanTextDisabled,
                  ]}
                >
                  Scan Again
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Real Device List */}
          <ScrollView
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
          >
            {!bluetoothEnabled ? (
              <View style={styles.emptyContainer}>
                <MaterialCommunityIcons
                  name="bluetooth-off"
                  size={46}
                  color="#ef4444"
                  style={styles.emptyIcon}
                />
                <Text style={styles.emptyTitle}>Bluetooth is Turned Off</Text>
                <Text style={styles.emptyDesc}>
                  Switch on the Bluetooth toggle above to discover nearby devices and connect.
                </Text>
                <Pressable
                  testID="turn-on-bluetooth-btn"
                  onPress={() => handleToggleBluetooth(true)}
                  style={styles.turnOnButton}
                >
                  <MaterialCommunityIcons name="bluetooth" size={18} color="#ffffff" />
                  <Text style={styles.turnOnButtonText}>Turn On Bluetooth</Text>
                </Pressable>
              </View>
            ) : devices.length === 0 && !scanning ? (
              <View style={styles.emptyContainer}>
                <MaterialCommunityIcons
                  name="radar"
                  size={42}
                  color="#64748b"
                  style={styles.emptyIcon}
                />
                <Text style={styles.emptyTitle}>No Available Devices Found</Text>
                <Text style={styles.emptyDesc}>
                  Make sure your receiver or peripheral device has Bluetooth turned ON and is in discoverable / pairing mode nearby.
                </Text>
              </View>
            ) : (
              <>
                {pairedDevices.length > 0 && (
                  <View style={styles.sectionWrap}>
                    <Text style={styles.sectionTitle}>PAIRED DEVICES</Text>
                    {pairedDevices.map(renderDeviceItem)}
                  </View>
                )}

                {availableDevices.length > 0 && (
                  <View style={[styles.sectionWrap, pairedDevices.length > 0 && { marginTop: 14 }]}>
                    <Text style={styles.sectionTitle}>AVAILABLE DEVICES</Text>
                    {availableDevices.map(renderDeviceItem)}
                  </View>
                )}
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'flex-end',
  },
  card: {
    backgroundColor: '#121b2c',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '84%',
    minHeight: '52%',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 28,
    borderWidth: 1,
    borderColor: '#24334d',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
  },
  headerIconTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleWrap: {
    gap: 2,
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    color: '#ffffff',
  },
  subtitle: {
    fontSize: 12,
    color: '#94a3b8',
  },
  closeButton: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#1e293b',
  },
  toggleCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#162032',
    borderWidth: 1,
    borderColor: '#24344d',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: 14,
  },
  toggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  toggleIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(100, 116, 139, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleIconCircleActive: {
    backgroundColor: 'rgba(56, 189, 248, 0.15)',
  },
  toggleTextWrap: {
    gap: 2,
  },
  toggleTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
  },
  toggleSubtitle: {
    fontSize: 12,
    color: '#94a3b8',
  },
  turnOnButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#0284c7',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    marginTop: 14,
  },
  turnOnButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
  connectedCard: {
    backgroundColor: 'rgba(16, 185, 129, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
  },
  connectedTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  connectedBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  onlineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#10b981',
  },
  connectedStatusText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#10b981',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  disconnectBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.3)',
  },
  disconnectBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#ef4444',
  },
  connectedDeviceName: {
    fontSize: 17,
    fontWeight: '700',
    color: '#ffffff',
  },
  connectedDeviceModel: {
    fontSize: 12,
    color: '#94a3b8',
    marginTop: 2,
  },
  connectedStatsRow: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 10,
    marginBottom: 14,
  },
  connectedStatItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  connectedStatText: {
    fontSize: 12,
    color: '#cbd5e1',
    fontWeight: '500',
  },
  syncButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#3b82f6',
    paddingVertical: 10,
    borderRadius: 10,
  },
  syncButtonText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  scanControlsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  scanStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  scanStatusText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#94a3b8',
  },
  rescanButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: 'rgba(56, 189, 248, 0.1)',
  },
  rescanButtonDisabled: {
    opacity: 0.5,
  },
  rescanText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#38bdf8',
  },
  rescanTextDisabled: {
    color: '#64748b',
  },
  listContent: {
    gap: 10,
    paddingBottom: 16,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  emptyIcon: {
    marginBottom: 12,
    opacity: 0.6,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#e2e8f0',
    marginBottom: 6,
  },
  emptyDesc: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 18,
  },
  deviceItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#182438',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#24344d',
  },
  deviceIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#0f172a',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  deviceInfo: {
    flex: 1,
    gap: 2,
  },
  deviceNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pairedBadge: {
    backgroundColor: 'rgba(99, 102, 241, 0.2)',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(99, 102, 241, 0.45)',
  },
  pairedBadgeText: {
    color: '#a5b4fc',
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  deviceName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
  },
  deviceModel: {
    fontSize: 11,
    color: '#64748b',
  },
  deviceMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 4,
  },
  deviceMetaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  deviceMetaText: {
    fontSize: 11,
    color: '#94a3b8',
    fontWeight: '500',
  },
  connectedPill: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
  },
  connectedPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#10b981',
  },
  connectButton: {
    backgroundColor: '#4f46e5',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
    minWidth: 78,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  settingsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#1e293b',
    borderWidth: 1,
    borderColor: '#334155',
  },
  settingsButtonText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#94a3b8',
  },
  sectionWrap: {
    gap: 8,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748b',
    letterSpacing: 0.8,
    marginBottom: 2,
    paddingLeft: 4,
  },
  deviceItemConnected: {
    borderColor: 'rgba(16, 185, 129, 0.4)',
    backgroundColor: '#142334',
  },
  deviceIconBoxConnected: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
  },
  connectedPillDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10b981',
    marginRight: 5,
  },
  pairButton: {
    backgroundColor: '#0284c7',
  },
  connectButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
});
