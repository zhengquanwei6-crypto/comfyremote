import type {
  AssetUploadTicket,
  Asset,
  CreateJobDto,
  JobDetail,
  ParamField,
  WorkflowTemplateDetail,
} from '@comfyremote/shared';
import { useMutation } from '@tanstack/react-query';
// Legacy FileSystem entrypoint — we need `uploadAsync` (binary PUT) +
// `getInfoAsync` (true size). The new File/Directory API in SDK 54 lacks
// a direct PUT-upload helper.
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import * as React from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError, apiFetch } from '../lib/api-client';
import { haptics } from '../lib/haptics';
import { toast } from '../lib/stores/toast-store';
import { colors, radius, spacing, typography } from '../theme';
import { Button } from './Button';
import { Progress } from './Progress';

type Scalar = string | number | boolean | null;

interface AssetSlot {
  status: 'idle' | 'uploading' | 'ready' | 'error';
  assetId: string | null;
  previewUri: string | null;
  filename: string | null;
  error: string | null;
  /** 0..1 — only meaningful while status === 'uploading'. */
  progress: number;
}

export interface WorkflowFormProps {
  template: WorkflowTemplateDetail;
  initialValues?: Record<string, unknown>;
  /** Called with the created Job after a successful submit. */
  onSubmitted: (job: JobDetail) => void;
}

/**
 * Mobile parameter form. Mirrors the Web WorkflowForm: scalar fields
 * render as text/number/switch/enum, asset fields let the user pick an
 * image from the library which is uploaded through the API's two-phase
 * presigned flow. `initialValues` carries a previous job's params for
 * the Resubmit use case — asset fields are deliberately NOT prefilled.
 */
export function WorkflowForm({
  template,
  initialValues,
  onSubmitted,
}: WorkflowFormProps) {
  const schema = template.paramSchema;

  const [values, setValues] = React.useState<Record<string, Scalar>>(() => {
    const init: Record<string, Scalar> = {};
    for (const f of schema) {
      init[f.key] = pickInitial(f, initialValues?.[f.key]);
    }
    return init;
  });
  const [assets, setAssets] = React.useState<Record<string, AssetSlot>>(() => {
    const out: Record<string, AssetSlot> = {};
    for (const f of schema) {
      if (f.type === 'asset') {
        out[f.key] = {
          status: 'idle',
          assetId: null,
          previewUri: null,
          filename: null,
          error: null,
          progress: 0,
        };
      }
    }
    return out;
  });

  // Bottom-sheet state: which asset field (if any) is the user choosing
  // a source for (camera / library / cancel).
  const [pickerField, setPickerField] = React.useState<ParamField | null>(null);

  const hasAsset = React.useMemo(
    () => schema.some((f) => f.type === 'asset'),
    [schema],
  );
  const prefilled = Boolean(
    initialValues && Object.keys(initialValues).length > 0,
  );

  const submitMutation = useMutation({
    mutationFn: async (dto: CreateJobDto) =>
      apiFetch<JobDetail>('/jobs', { method: 'POST', body: dto }),
    onSuccess: (job) => onSubmitted(job),
    onError: (err: unknown) => {
      toast.error(
        '提交失败',
        err instanceof ApiError ? err.message : (err as Error).message,
      );
    },
  });

  async function onPickFromLibrary(field: ParamField) {
    setPickerField(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      toast.error('无法访问相册', '请在系统设置中授予权限');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      // SDK 54 / expo-image-picker@17 deprecated the `MediaTypeOptions`
      // enum in favour of a string-array form. The old value silently
      // resolves to `undefined`, which makes the picker throw on Android.
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 1,
      exif: false,
    });
    if (res.canceled || !res.assets?.[0]) return;
    await uploadPicked(field, res.assets[0]);
  }

  async function onPickFromCamera(field: ParamField) {
    setPickerField(null);
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      toast.error('无法访问相机', '请在系统设置中授予权限');
      return;
    }
    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 1,
      exif: false,
    });
    if (res.canceled || !res.assets?.[0]) return;
    await uploadPicked(field, res.assets[0]);
  }

  async function uploadPicked(
    field: ParamField,
    picked: ImagePicker.ImagePickerAsset,
  ) {
    const mimeType = picked.mimeType ?? 'image/jpeg';
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)) {
      toast.error('格式不支持', '仅支持 PNG / JPEG / WebP');
      haptics.warning();
      return;
    }
    const filename =
      picked.fileName ?? `upload-${Date.now()}.${mimeType.split('/')[1]}`;

    setAssets((prev) => ({
      ...prev,
      [field.key]: {
        status: 'uploading',
        assetId: null,
        previewUri: picked.uri,
        filename,
        error: null,
        progress: 0,
      },
    }));
    haptics.light();

    try {
      // Determine the true file size on disk. `picked.fileSize` is
      // frequently undefined on Android in SDK 54, and our presigned
      // URL signs Content-Length into the signature — a mismatch causes
      // MinIO to reject with `SignatureDoesNotMatch` (403).
      let sizeBytes = picked.fileSize ?? 0;
      if (!sizeBytes) {
        const info = await FileSystem.getInfoAsync(picked.uri);
        if (info.exists && 'size' in info && typeof info.size === 'number') {
          sizeBytes = info.size;
        }
      }
      if (!sizeBytes) throw new Error('Unable to determine file size');

      // Phase 1: obtain a presigned ticket from our API.
      const ticket = await apiFetch<AssetUploadTicket>('/assets', {
        method: 'POST',
        body: { type: 'INPUT', mimeType, sizeBytes, filename },
      });

      // Phase 2: Stream bytes to MinIO with a progress callback so the
      // user sees a live percentage fill the upload tile.
      const task = FileSystem.createUploadTask(
        ticket.uploadUrl,
        picked.uri,
        {
          httpMethod: 'PUT',
          uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
          headers: ticket.headers,
        },
        (p) => {
          const pct = p.totalBytesExpectedToSend
            ? p.totalBytesSent / p.totalBytesExpectedToSend
            : 0;
          setAssets((prev) => {
            const slot = prev[field.key];
            if (!slot || slot.status !== 'uploading') return prev;
            return {
              ...prev,
              [field.key]: { ...slot, progress: Math.min(pct, 0.99) },
            };
          });
        },
      );
      const upload = await task.uploadAsync();
      if (!upload || upload.status < 200 || upload.status >= 300) {
        throw new Error(
          `PUT failed (${upload?.status ?? '??'}): ${
            upload?.body?.slice(0, 200) ?? ''
          }`,
        );
      }

      // Phase 3: tell our API the upload is done.
      await apiFetch<Asset>(`/assets/${ticket.assetId}/complete`, {
        method: 'POST',
        body: { width: picked.width, height: picked.height },
      });

      setAssets((prev) => ({
        ...prev,
        [field.key]: {
          status: 'ready',
          assetId: ticket.assetId,
          previewUri: picked.uri,
          filename,
          error: null,
          progress: 1,
        },
      }));
      haptics.success();
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : (err as Error).message;
      setAssets((prev) => ({
        ...prev,
        [field.key]: {
          status: 'error',
          assetId: null,
          previewUri: picked.uri,
          filename,
          error: message,
          progress: 0,
        },
      }));
      toast.error('上传失败', message);
      haptics.error();
    }
  }

  function setValue(key: string, v: Scalar) {
    setValues((prev) => ({ ...prev, [key]: v }));
  }

  function canSubmit(): boolean {
    for (const f of schema) {
      if (f.type === 'asset') {
        const slot = assets[f.key];
        if (!slot) return false;
        if (slot.status !== 'ready') return false;
      } else if (f.required) {
        const v = values[f.key];
        if (v === null || v === undefined || v === '') return false;
      }
    }
    return !submitMutation.isPending;
  }

  function onSubmit() {
    const params: Record<string, Scalar> = {};
    for (const f of schema) {
      if (f.type === 'asset') {
        params[f.key] = assets[f.key]?.assetId ?? null;
      } else {
        params[f.key] = values[f.key];
      }
    }
    submitMutation.mutate({
      workflowTemplateId: template.id,
      params: params as CreateJobDto['params'],
    });
  }

  return (
    <View style={styles.form}>
      {prefilled && (
        <View style={styles.notice}>
          <Text style={styles.noticeText}>
            已根据先前任务预填参数。
            {hasAsset ? '输入图片需要重新上传。' : ''}
          </Text>
        </View>
      )}

      {schema.map((field) => (
        <FieldRow
          key={field.key}
          field={field}
          value={values[field.key] ?? null}
          asset={assets[field.key]}
          onChange={(v) => setValue(field.key, v)}
          onPickAsset={() => {
            haptics.selection();
            setPickerField(field);
          }}
        />
      ))}

      <Button
        title="提交任务"
        onPress={onSubmit}
        loading={submitMutation.isPending}
        disabled={!canSubmit()}
        haptic="medium"
      />

      <PickerSheet
        field={pickerField}
        onClose={() => setPickerField(null)}
        onLibrary={(f) => onPickFromLibrary(f)}
        onCamera={(f) => onPickFromCamera(f)}
      />
    </View>
  );
}

/* ---------------------- source picker bottom sheet ---------------------- */

function PickerSheet({
  field,
  onClose,
  onLibrary,
  onCamera,
}: {
  field: ParamField | null;
  onClose: () => void;
  onLibrary: (field: ParamField) => void;
  onCamera: (field: ParamField) => void;
}) {
  const insets = useSafeAreaInsets();
  const visible = field !== null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      {visible && (
        <Animated.View
          entering={FadeIn.duration(160)}
          exiting={FadeOut.duration(140)}
          style={styles.sheetBackdrop}
        >
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
          <Animated.View
            entering={FadeIn.duration(220).delay(40)}
            style={[
              styles.sheet,
              { paddingBottom: Math.max(insets.bottom, spacing.lg) },
            ]}
          >
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>选择图片来源</Text>
            <View style={styles.sheetActions}>
              <SheetAction
                label="📷 拍照"
                onPress={() => field && onCamera(field)}
              />
              <SheetAction
                label="🖼️ 从相册选择"
                onPress={() => field && onLibrary(field)}
              />
            </View>
            <Button
              title="取消"
              variant="ghost"
              onPress={onClose}
              haptic="selection"
            />
          </Animated.View>
        </Animated.View>
      )}
    </Modal>
  );
}

function SheetAction({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={() => {
        haptics.light();
        onPress();
      }}
      style={({ pressed }) => [
        styles.sheetAction,
        pressed && styles.sheetActionPressed,
      ]}
    >
      <Text style={styles.sheetActionText}>{label}</Text>
    </Pressable>
  );
}

/* ---------------------------- helpers ---------------------------- */

function pickInitial(field: ParamField, override: unknown): Scalar {
  // Mirror Web WorkflowForm: explicit override (e.g. from ?from=<jobId>)
  // wins for compatible scalar types. Asset fields are never prefilled.
  if (field.type !== 'asset' && override !== undefined) {
    if (override === null) return null;
    if (field.type === 'number' && typeof override === 'number')
      return override;
    if (field.type === 'boolean' && typeof override === 'boolean')
      return override;
    if (
      (field.type === 'string' || field.type === 'enum') &&
      typeof override === 'string'
    ) {
      return override;
    }
  }
  if (field.default !== undefined) return field.default as Scalar;
  if (field.type === 'boolean') return false;
  if (field.type === 'number') return field.min ?? 0;
  return '';
}

interface FieldRowProps {
  field: ParamField;
  value: Scalar;
  asset?: AssetSlot;
  onChange: (v: Scalar) => void;
  onPickAsset: () => void;
}

function FieldRow({
  field,
  value,
  asset,
  onChange,
  onPickAsset,
}: FieldRowProps) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>
        {field.label ?? field.key}
        {field.required ? <Text style={styles.required}> *</Text> : null}
      </Text>
      {field.description ? (
        <Text style={styles.help}>{field.description}</Text>
      ) : null}
      {renderInput(field, value, asset, onChange, onPickAsset)}
    </View>
  );
}

function renderInput(
  field: ParamField,
  value: Scalar,
  asset: AssetSlot | undefined,
  onChange: (v: Scalar) => void,
  onPickAsset: () => void,
): React.ReactElement {
  if (field.type === 'boolean') {
    return (
      <Switch
        value={Boolean(value)}
        onValueChange={(v) => onChange(v)}
        trackColor={{ true: colors.primary, false: colors.borderStrong }}
        thumbColor={colors.foreground}
      />
    );
  }
  if (field.type === 'enum') {
    const options = field.options ?? [];
    return (
      <View style={styles.enumRow}>
        {options.map((opt) => {
          const selected = value === opt;
          return (
            <Pressable
              key={opt}
              onPress={() => onChange(opt)}
              style={[
                styles.enumChip,
                selected && styles.enumChipSelected,
              ]}
            >
              <Text
                style={[
                  styles.enumChipText,
                  selected && styles.enumChipTextSelected,
                ]}
              >
                {opt}
              </Text>
            </Pressable>
          );
        })}
      </View>
    );
  }
  if (field.type === 'asset') {
    return (
      <Pressable onPress={onPickAsset} style={styles.assetPicker}>
        {asset?.previewUri ? (
          <Image
            source={{ uri: asset.previewUri }}
            style={styles.assetPreview}
            resizeMode="cover"
          />
        ) : (
          <View style={styles.assetPlaceholder}>
            <Text style={styles.assetPlaceholderText}>点按选择图片</Text>
          </View>
        )}
        {asset?.status === 'uploading' && (
          <>
            <View style={styles.assetOverlay}>
              <ActivityIndicator color={colors.primaryForeground} />
              <Text style={styles.assetProgressText}>
                {Math.round(asset.progress * 100)}%
              </Text>
            </View>
            <Progress
              value={asset.progress}
              indeterminate={asset.progress < 0.02}
              style={styles.assetProgress}
            />
          </>
        )}
        {asset?.status === 'ready' && (
          <View style={[styles.assetBadge, { backgroundColor: colors.success }]}>
            <Text style={styles.assetBadgeText}>已上传</Text>
          </View>
        )}
        {asset?.status === 'error' && (
          <View
            style={[styles.assetBadge, { backgroundColor: colors.destructive }]}
          >
            <Text style={styles.assetBadgeText}>错误</Text>
          </View>
        )}
      </Pressable>
    );
  }

  // string / number
  const isNumber = field.type === 'number';
  return (
    <TextInput
      value={value == null ? '' : String(value)}
      onChangeText={(t) => {
        if (!isNumber) {
          onChange(t);
          return;
        }
        // Allow empty -> null so the user can clear a field; otherwise
        // coerce to number (reject partial input like "1.").
        if (t === '') {
          onChange(null);
          return;
        }
        const n = Number(t);
        if (!Number.isNaN(n)) onChange(n);
      }}
      keyboardType={isNumber ? 'numeric' : 'default'}
      placeholder={field.description ?? ''}
      placeholderTextColor={colors.muted}
      multiline={!isNumber && typeof field.default === 'string' && field.default.length > 40}
      style={styles.input}
    />
  );
}

const styles = StyleSheet.create({
  form: {
    gap: spacing.md,
  },
  notice: {
    backgroundColor: 'rgba(99, 102, 241, 0.12)',
    borderColor: colors.primary,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  noticeText: {
    ...typography.small,
    color: colors.mutedStrong,
  },
  row: {
    gap: spacing.xs,
  },
  label: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '600',
  },
  required: {
    color: colors.destructive,
  },
  help: {
    ...typography.small,
    color: colors.muted,
  },
  input: {
    ...typography.body,
    color: colors.foreground,
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 44,
  },
  enumRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  enumChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  enumChipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  enumChipText: {
    ...typography.small,
    color: colors.mutedStrong,
  },
  enumChipTextSelected: {
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  assetPicker: {
    width: '100%',
    aspectRatio: 1,
    maxHeight: 220,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
    backgroundColor: colors.card,
  },
  assetPreview: {
    width: '100%',
    height: '100%',
  },
  assetPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assetPlaceholderText: {
    ...typography.body,
    color: colors.muted,
  },
  assetOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  assetBadge: {
    position: 'absolute',
    top: spacing.sm,
    right: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  assetBadgeText: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '700',
  },
  assetProgressText: {
    ...typography.small,
    color: colors.primaryForeground,
    fontWeight: '700',
    marginTop: spacing.xs,
    letterSpacing: 0.5,
  },
  assetProgress: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.md,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
    marginBottom: spacing.sm,
  },
  sheetTitle: {
    ...typography.h3,
    color: colors.foreground,
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  sheetActions: {
    gap: spacing.sm,
    paddingBottom: spacing.sm,
  },
  sheetAction: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
  },
  sheetActionPressed: {
    backgroundColor: colors.borderStrong,
    opacity: 0.9,
  },
  sheetActionText: {
    ...typography.body,
    color: colors.foreground,
    fontWeight: '600',
  },
});
