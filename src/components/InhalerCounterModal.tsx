import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  Pressable,
  TextInput,
  Alert,
  ActivityIndicator,
  ScrollView,
  Switch,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';

export type InhalerCounterModalProps = {
  visible: boolean;
  onClose: () => void;
  count: {
    remaining_doses: number;
    total_doses: number;
  } | null;
  onResetCounter: () => Promise<void>;
  onSetCustomTotal: (newTotal: number, resetToFull: boolean) => Promise<void>;
  onAdjustDoses?: (amount: number) => Promise<void>;
};

const COMMON_CAPACITIES = [30, 40, 50, 60, 100, 200];

export default function InhalerCounterModal({
  visible,
  onClose,
  count,
  onResetCounter,
  onSetCustomTotal,
  onAdjustDoses,
}: InhalerCounterModalProps) {
  const remaining = count?.remaining_doses ?? 30;
  const total = count?.total_doses ?? 30;

  const [customTotalInput, setCustomTotalInput] = useState(total.toString());
  const [resetToFull, setResetToFull] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (visible && count) {
      setCustomTotalInput(count.total_doses.toString());
    }
  }, [visible, count]);

  const percentage = Math.min(100, Math.max(0, Math.round((remaining / (total || 1)) * 100)));

  // Status indicators based on user's notification thresholds
  const isCritical = remaining < 5;
  const isWarning = remaining < 10 && remaining >= 5;

  const statusColor = isCritical ? '#ef4444' : isWarning ? '#f59e0b' : '#10b981';
  const statusIcon = isCritical ? 'alert-octagon' : isWarning ? 'alert' : 'check-circle';
  const statusText = isCritical
    ? `Strict Warning: Only ${remaining} triggers left! Refill pills immediately.`
    : isWarning
    ? `Low Supply: Only ${remaining} triggers left. Refill inhaler again soon.`
    : `Supply Healthy: ${remaining} triggers available.`;

  async function handleResetPress() {
    Alert.alert(
      'Reset Inhaler Counter',
      `Reset remaining triggers back to full capacity (${total}/${total})?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset to Full',
          onPress: async () => {
            setBusy(true);
            try {
              await onResetCounter();
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  }

  async function handleApplyCustomTotal() {
    const parsed = parseInt(customTotalInput.trim(), 10);
    if (isNaN(parsed) || parsed <= 0 || parsed > 1000) {
      Alert.alert('Invalid Number', 'Please enter a valid total between 1 and 1000.');
      return;
    }

    setBusy(true);
    try {
      await onSetCustomTotal(parsed, resetToFull);
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickAdjust(amount: number) {
    if (!onAdjustDoses) return;
    setBusy(true);
    try {
      await onAdjustDoses(amount);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}
      >
        <View style={styles.sheetContainer}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.headerIconBox}>
                <MaterialCommunityIcons name="medical-bag" size={22} color="#38bdf8" />
              </View>
              <View>
                <Text style={styles.title}>Inhaler Dose Manager</Text>
                <Text style={styles.subtitle}>Medicine triggers & canister tracking</Text>
              </View>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close inhaler manager"
              onPress={onClose}
              style={styles.closeButton}
            >
              <Ionicons name="close" size={20} color="#94a3b8" />
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Status Card */}
            <View style={[styles.statusCard, { borderColor: statusColor }]}>
              <View style={styles.countRow}>
                <View>
                  <Text style={styles.countLabel}>REMAINING TRIGGERS</Text>
                  <View style={styles.countNumberRow}>
                    <Text style={[styles.remainingText, { color: statusColor }]}>
                      {remaining}
                    </Text>
                    <Text style={styles.totalText}> / {total}</Text>
                  </View>
                </View>

                <View style={[styles.badge, { backgroundColor: `${statusColor}22` }]}>
                  <MaterialCommunityIcons name={statusIcon} size={16} color={statusColor} />
                  <Text style={[styles.badgeText, { color: statusColor }]}>
                    {isCritical ? 'CRITICAL' : isWarning ? 'LOW' : 'NORMAL'}
                  </Text>
                </View>
              </View>

              {/* Progress Bar */}
              <View style={styles.progressBarTrack}>
                <View
                  style={[
                    styles.progressBarFill,
                    {
                      width: `${percentage}%`,
                      backgroundColor: statusColor,
                    },
                  ]}
                />
              </View>

              <View style={styles.progressMetaRow}>
                <Text style={styles.progressPercent}>{percentage}% capacity remaining</Text>
                {onAdjustDoses && (
                  <View style={styles.quickAdjustRow}>
                    <Pressable
                      disabled={busy || remaining <= 0}
                      onPress={() => handleQuickAdjust(-1)}
                      style={styles.adjustBtn}
                    >
                      <Text style={styles.adjustBtnText}>-1 Dose</Text>
                    </Pressable>
                    <Pressable
                      disabled={busy}
                      onPress={() => handleQuickAdjust(1)}
                      style={styles.adjustBtn}
                    >
                      <Text style={styles.adjustBtnText}>+1 Dose</Text>
                    </Pressable>
                  </View>
                )}
              </View>

              <Text style={[styles.statusNotice, { color: statusColor }]}>
                {statusText}
              </Text>
            </View>

            {/* Action 1: Reset Counter Button */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeader}>
                <MaterialCommunityIcons name="backup-restore" size={18} color="#38bdf8" />
                <Text style={styles.sectionTitle}>1. Reset Inhaler Counter</Text>
              </View>
              <Text style={styles.sectionDesc}>
                Refill remaining triggers back to full capacity ({total}/{total}). Use this when you replace or refill your inhaler canister.
              </Text>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Reset counter"
                disabled={busy}
                onPress={handleResetPress}
                style={[styles.actionButton, styles.resetButton]}
              >
                {busy ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <>
                    <MaterialCommunityIcons name="restore" size={18} color="#ffffff" />
                    <Text style={styles.buttonText}>Reset Counter to Full ({total}/{total})</Text>
                  </>
                )}
              </Pressable>
            </View>

            {/* Action 2: Set Custom Total Counter */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeader}>
                <MaterialCommunityIcons name="cog-outline" size={18} color="#38bdf8" />
                <Text style={styles.sectionTitle}>2. Set Custom Total Counter</Text>
              </View>
              <Text style={styles.sectionDesc}>
                Customize your inhaler canister capacity (e.g. 40, 50, 60, 100, or 200 doses) to display out of that number.
              </Text>

              {/* Preset Chips */}
              <Text style={styles.inputLabel}>Quick Presets:</Text>
              <View style={styles.presetsRow}>
                {COMMON_CAPACITIES.map(cap => {
                  const isSelected = customTotalInput === cap.toString();
                  return (
                    <Pressable
                      key={cap}
                      onPress={() => setCustomTotalInput(cap.toString())}
                      style={[styles.presetChip, isSelected && styles.presetChipSelected]}
                    >
                      <Text
                        style={[
                          styles.presetChipText,
                          isSelected && styles.presetChipTextSelected,
                        ]}
                      >
                        {cap}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Custom Number Input */}
              <Text style={styles.inputLabel}>Or Enter Custom Total Doses:</Text>
              <View style={styles.inputWrapper}>
                <TextInput
                  style={styles.textInput}
                  value={customTotalInput}
                  onChangeText={setCustomTotalInput}
                  keyboardType="number-pad"
                  placeholder="e.g. 50"
                  placeholderTextColor="#64748b"
                  maxLength={4}
                />
                <Text style={styles.inputUnit}>doses</Text>
              </View>

              {/* Reset to Full Switch */}
              <View style={styles.switchRow}>
                <View style={styles.switchTextCol}>
                  <Text style={styles.switchLabel}>Refill to Full with New Total</Text>
                  <Text style={styles.switchSubLabel}>
                    Sets remaining triggers to {customTotalInput || total} (e.g. {customTotalInput || total}/{customTotalInput || total})
                  </Text>
                </View>
                <Switch
                  value={resetToFull}
                  onValueChange={setResetToFull}
                  thumbColor={resetToFull ? '#38bdf8' : '#64748b'}
                  trackColor={{ false: '#334155', true: '#0284c7' }}
                />
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Set custom total"
                disabled={busy}
                onPress={handleApplyCustomTotal}
                style={[styles.actionButton, styles.customButton]}
              >
                {busy ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <>
                    <MaterialCommunityIcons name="check" size={18} color="#ffffff" />
                    <Text style={styles.buttonText}>
                      Set Total to {customTotalInput || total} Triggers
                    </Text>
                  </>
                )}
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    backgroundColor: '#0f172a',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '90%',
    paddingBottom: Platform.OS === 'ios' ? 34 : 20,
    borderWidth: 1,
    borderColor: '#334155',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerIconBox: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: 'rgba(56, 189, 248, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: '#f8fafc',
  },
  subtitle: {
    fontSize: 12,
    color: '#94a3b8',
    marginTop: 2,
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#1e293b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: 20,
    gap: 16,
  },
  statusCard: {
    backgroundColor: '#1e293b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1.5,
  },
  countRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  countLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#94a3b8',
    letterSpacing: 0.8,
  },
  countNumberRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginTop: 4,
  },
  remainingText: {
    fontSize: 34,
    fontWeight: '800',
  },
  totalText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#94a3b8',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  progressBarTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: '#334155',
    marginTop: 14,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 4,
  },
  progressMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  progressPercent: {
    fontSize: 12,
    color: '#94a3b8',
    fontWeight: '500',
  },
  quickAdjustRow: {
    flexDirection: 'row',
    gap: 6,
  },
  adjustBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: '#334155',
    borderRadius: 6,
  },
  adjustBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#e2e8f0',
  },
  statusNotice: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 10,
    lineHeight: 16,
  },
  sectionCard: {
    backgroundColor: '#1e293b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#334155',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#f8fafc',
  },
  sectionDesc: {
    fontSize: 12,
    color: '#94a3b8',
    lineHeight: 18,
    marginBottom: 14,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 10,
  },
  resetButton: {
    backgroundColor: '#2563eb',
  },
  customButton: {
    backgroundColor: '#0284c7',
    marginTop: 12,
  },
  buttonText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#cbd5e1',
    marginBottom: 8,
  },
  presetsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#334155',
  },
  presetChipSelected: {
    borderColor: '#38bdf8',
    backgroundColor: 'rgba(56, 189, 248, 0.15)',
  },
  presetChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#94a3b8',
  },
  presetChipTextSelected: {
    color: '#38bdf8',
    fontWeight: '700',
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0f172a',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#334155',
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  textInput: {
    flex: 1,
    height: 42,
    fontSize: 15,
    fontWeight: '600',
    color: '#f8fafc',
  },
  inputUnit: {
    fontSize: 13,
    color: '#64748b',
    fontWeight: '600',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0f172a',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#334155',
  },
  switchTextCol: {
    flex: 1,
    paddingRight: 10,
  },
  switchLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#e2e8f0',
  },
  switchSubLabel: {
    fontSize: 11,
    color: '#94a3b8',
    marginTop: 2,
  },
});
