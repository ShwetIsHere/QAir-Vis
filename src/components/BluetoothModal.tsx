import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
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

  useEffect(() => {
    const unsubDevices = bluetoothService.subscribeDevices(setDevices);
    const unsubConn = bluetoothService.subscribeConnection(setConnectedDevice);

    return () => {
      unsubDevices();
      unsubConn();
    };
  }, []);

  // Auto scan when modal becomes visible
  useEffect(() => {
    if (visible) {
      handleScan();
    }
  }, [visible]);

  async function handleScan() {
    setScanning(true);
    try {
      await bluetoothService.scanForDevices(scanDurationMs ?? 1200);
    } finally {
      setScanning(false);
    }
  }

  async function handleConnect(device: BluetoothDevice) {
    setConnectingId(device.id);
    try {
      const connected = await bluetoothService.connect(device.id);
      onDeviceConnected?.(connected);
      Alert.alert(
        'Device Paired & Connected',
        `Successfully connected to ${device.name}. Inhaler dose tracking is now synchronized via Bluetooth.`,
      );
    } catch (err) {
      Alert.alert('Connection Failed', err instanceof Error ? err.message : 'Could not connect.');
    } finally {
      setConnectingId(null);
    }
  }

  async function handleDisconnect() {
    try {
      await bluetoothService.disconnect();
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

  // Get signal bars icon & label based on RSSI
  function getSignalDetails(rssi: number) {
    if (rssi >= -55) return { bars: 'wifi', label: 'Strong', color: '#10b981' };
    if (rssi >= -75) return { bars: 'wifi', label: 'Good', color: '#38bdf8' };
    return { bars: 'wifi', label: 'Fair', color: '#f59e0b' };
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
                <Text style={styles.subtitle}>Smart inhalers & IoT sensors</Text>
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

          {/* Connected Device Banner if any */}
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
                <View style={styles.connectedStatItem}>
                  <MaterialCommunityIcons name="battery-high" size={18} color="#10b981" />
                  <Text style={styles.connectedStatText}>Battery {connectedDevice.battery}%</Text>
                </View>
                <View style={styles.connectedStatItem}>
                  <MaterialCommunityIcons name="bluetooth-connect" size={18} color="#38bdf8" />
                  <Text style={styles.connectedStatText}>Signal {connectedDevice.rssi} dBm</Text>
                </View>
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
              {scanning ? (
                <>
                  <ActivityIndicator size="small" color="#38bdf8" />
                  <Text style={styles.scanStatusText}>Scanning for nearby devices…</Text>
                </>
              ) : (
                <Text style={styles.scanStatusText}>
                  {devices.length} device{devices.length === 1 ? '' : 's'} discovered
                </Text>
              )}
            </View>

            <Pressable
              disabled={scanning}
              onPress={handleScan}
              style={[styles.rescanButton, scanning && styles.rescanButtonDisabled]}
            >
              <MaterialCommunityIcons
                name="refresh"
                size={16}
                color={scanning ? '#64748b' : '#38bdf8'}
              />
              <Text style={[styles.rescanText, scanning && styles.rescanTextDisabled]}>
                Scan Again
              </Text>
            </Pressable>
          </View>

          {/* Device List */}
          <ScrollView
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
          >
            {devices.length === 0 && !scanning ? (
              <View style={styles.emptyContainer}>
                <MaterialCommunityIcons
                  name="bluetooth-off"
                  size={42}
                  color="#64748b"
                  style={styles.emptyIcon}
                />
                <Text style={styles.emptyTitle}>No Devices Found</Text>
                <Text style={styles.emptyDesc}>
                  Make sure your smart inhaler or Bluetooth sensor is powered on and in pairing range.
                </Text>
              </View>
            ) : (
              devices.map(device => {
                const signal = getSignalDetails(device.rssi);
                const isConnected = connectedDevice?.id === device.id;
                const isConnecting = connectingId === device.id;

                return (
                  <View key={device.id} style={styles.deviceItem}>
                    <View style={styles.deviceIconBox}>
                      <MaterialCommunityIcons
                        name={
                          device.type === 'inhaler'
                            ? 'medical-bag'
                            : device.type === 'spirometer'
                            ? 'gauge'
                            : 'access-point'
                        }
                        size={22}
                        color="#38bdf8"
                      />
                    </View>

                    <View style={styles.deviceInfo}>
                      <Text style={styles.deviceName}>{device.name}</Text>
                      <Text style={styles.deviceModel}>{device.model}</Text>

                      <View style={styles.deviceMetaRow}>
                        <View style={styles.deviceMetaItem}>
                          <MaterialCommunityIcons name="battery" size={14} color="#94a3b8" />
                          <Text style={styles.deviceMetaText}>{device.battery}%</Text>
                        </View>
                        <View style={styles.deviceMetaItem}>
                          <Ionicons name="cellular" size={14} color={signal.color} />
                          <Text style={[styles.deviceMetaText, { color: signal.color }]}>
                            {signal.label} ({device.rssi} dBm)
                          </Text>
                        </View>
                      </View>
                    </View>

                    {isConnected ? (
                      <View style={styles.connectedPill}>
                        <Text style={styles.connectedPillText}>Paired</Text>
                      </View>
                    ) : (
                      <Pressable
                        testID={`connect-btn-${device.id}`}
                        disabled={isConnecting}
                        onPress={() => handleConnect(device)}
                        style={styles.connectButton}
                      >
                        {isConnecting ? (
                          <ActivityIndicator size="small" color="#ffffff" />
                        ) : (
                          <Text style={styles.connectButtonText}>Connect</Text>
                        )}
                      </Pressable>
                    )}
                  </View>
                );
              })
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
  },
  headerIconTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#1e2c44',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#2f4366',
  },
  headerTitleWrap: {
    justifyContent: 'center',
  },
  title: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '700',
  },
  subtitle: {
    color: '#8e9cb2',
    fontSize: 12,
    marginTop: 2,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#1a263d',
    alignItems: 'center',
    justifyContent: 'center',
  },
  connectedCard: {
    backgroundColor: '#19263e',
    borderRadius: 16,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#2c4063',
  },
  connectedTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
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
    color: '#10b981',
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  disconnectBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#451a1a',
  },
  disconnectBadgeText: {
    color: '#ef4444',
    fontSize: 11,
    fontWeight: '700',
  },
  connectedDeviceName: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  connectedDeviceModel: {
    color: '#8e9cb2',
    fontSize: 12,
    marginTop: 2,
  },
  connectedStatsRow: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#2b3d5c',
  },
  connectedStatItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  connectedStatText: {
    color: '#cbd5e1',
    fontSize: 12,
    fontWeight: '600',
  },
  syncButton: {
    backgroundColor: '#2563eb',
    borderRadius: 10,
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 12,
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
    paddingVertical: 10,
    marginBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#21304a',
  },
  scanStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  scanStatusText: {
    color: '#94a3b8',
    fontSize: 13,
  },
  rescanButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#19253d',
  },
  rescanButtonDisabled: {
    opacity: 0.5,
  },
  rescanText: {
    color: '#38bdf8',
    fontSize: 12,
    fontWeight: '700',
  },
  rescanTextDisabled: {
    color: '#64748b',
  },
  listContent: {
    paddingBottom: 20,
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  emptyIcon: {
    marginBottom: 12,
  },
  emptyTitle: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  emptyDesc: {
    color: '#8e9cb2',
    fontSize: 13,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  deviceItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#172236',
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#263753',
  },
  deviceIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#1f2e48',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  deviceInfo: {
    flex: 1,
  },
  deviceName: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  deviceModel: {
    color: '#8e9cb2',
    fontSize: 12,
    marginTop: 1,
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
    color: '#94a3b8',
    fontSize: 11,
    fontWeight: '500',
  },
  connectButton: {
    backgroundColor: '#5b5dfa',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    minWidth: 72,
    alignItems: 'center',
  },
  connectButtonText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  connectedPill: {
    backgroundColor: '#064e3b',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  connectedPillText: {
    color: '#34d399',
    fontSize: 12,
    fontWeight: '700',
  },
});
