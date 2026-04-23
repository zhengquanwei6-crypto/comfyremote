'use client';

import type {
  AssetUploadTicket,
  Asset,
  CreateAssetUploadDto,
  CreateJobDto,
  JobDetail,
  ParamField,
  ParamValue,
  ParamSchema,
  WorkflowTemplateDetail,
} from '@comfyremote/shared';
import { ALLOWED_UPLOAD_MIME_TYPES } from '@comfyremote/shared';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import { ChevronDown } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError, apiFetch, putBinary } from '@/lib/api-client';
import { cn } from '@/lib/utils';

interface AssetSlot {
  status: 'idle' | 'uploading' | 'ready' | 'error';
  assetId: string | null;
  filename: string | null;
  error: string | null;
}

function initialValue(
  field: ParamField,
  override?: ParamValue,
): ParamValue {
  // Explicit override (e.g. from a previous job via ?from=<jobId>) wins
  // over the template default, as long as the type is compatible. Asset
  // fields are never prefilled — a fresh upload is always required.
  if (field.type !== 'asset' && override !== undefined) {
    if (override === null) return null;
    if (field.type === 'number' && typeof override === 'number') return override;
    if (field.type === 'boolean' && typeof override === 'boolean') return override;
    if ((field.type === 'string' || field.type === 'enum') && typeof override === 'string') {
      return override;
    }
  }
  if (field.default !== undefined) return field.default;
  if (field.type === 'boolean') return false;
  if (field.type === 'number') return field.min ?? 0;
  return '';
}

export interface WorkflowFormProps {
  template: WorkflowTemplateDetail;
  /**
   * Optional initial scalar values for the form. Typically the `params`
   * object from a previously submitted job, used by the Resubmit flow.
   * Asset-typed fields are intentionally ignored here because uploaded
   * inputs can't be reused verbatim without a second upload.
   */
  initialValues?: Record<string, unknown>;
}

export function WorkflowForm({ template, initialValues }: WorkflowFormProps) {
  const router = useRouter();
  const schema = template.paramSchema;
  const [values, setValues] = React.useState<Record<string, ParamValue>>(
    () => {
      const init: Record<string, ParamValue> = {};
      for (const f of schema) {
        const override = initialValues?.[f.key] as ParamValue | undefined;
        init[f.key] = initialValue(f, override);
      }
      return init;
    },
  );
  const [assets, setAssets] = React.useState<Record<string, AssetSlot>>(() => {
    const out: Record<string, AssetSlot> = {};
    for (const f of schema) {
      if (f.type === 'asset') {
        out[f.key] = { status: 'idle', assetId: null, filename: null, error: null };
      }
    }
    return out;
  });
  const [note, setNote] = React.useState('');
  const [batchCount, setBatchCount] = React.useState(1);
  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  // Hidden/advanced fields support
  const visibleFields = React.useMemo(() => schema.filter((f) => !f.hidden), [schema]);
  const hiddenFields = React.useMemo(() => schema.filter((f) => f.hidden), [schema]);
  const [advancedOpen, setAdvancedOpen] = React.useState(false);
  const [enabledHidden, setEnabledHidden] = React.useState<Record<string, boolean>>({});

  function toggleHiddenField(key: string) {
    setEnabledHidden((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  // Show a brief hint the first time the form is prefilled from a previous
  // job so the user isn't surprised by non-default values appearing.
  const hasAssetField = React.useMemo(
    () => schema.some((f) => f.type === 'asset'),
    [schema],
  );
  const prefilled = Boolean(initialValues && Object.keys(initialValues).length > 0);

  function setValue(key: string, v: ParamValue) {
    setValues((prev) => ({ ...prev, [key]: v }));
  }

  async function uploadAsset(field: ParamField, file: File) {
    setAssets((prev) => ({
      ...prev,
      [field.key]: { status: 'uploading', assetId: null, filename: file.name, error: null },
    }));
    try {
      const mime = file.type as (typeof ALLOWED_UPLOAD_MIME_TYPES)[number];
      if (!ALLOWED_UPLOAD_MIME_TYPES.includes(mime)) {
        throw new Error(`不支持的文件类型: ${file.type}`);
      }
      const dto: CreateAssetUploadDto = {
        type: field.assetKind ?? 'INPUT',
        mimeType: mime,
        sizeBytes: file.size,
        filename: file.name,
      };
      const ticket = await apiFetch<AssetUploadTicket>('/assets', {
        method: 'POST',
        body: dto,
      });
      await putBinary(ticket.uploadUrl, file, ticket.headers);
      const asset = await apiFetch<Asset>(`/assets/${ticket.assetId}/complete`, {
        method: 'POST',
        body: {},
      });
      setAssets((prev) => ({
        ...prev,
        [field.key]: {
          status: 'ready',
          assetId: asset.id,
          filename: file.name,
          error: null,
        },
      }));
    } catch (err) {
      setAssets((prev) => ({
        ...prev,
        [field.key]: {
          status: 'error',
          assetId: null,
          filename: file.name,
          error: err instanceof ApiError ? err.message : (err as Error).message,
        },
      }));
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError(null);

    for (const f of schema) {
      // Skip disabled hidden fields
      if (f.hidden && !enabledHidden[f.key]) continue;
      if (f.type === 'asset' && f.required) {
        const a = assets[f.key];
        if (!a || a.status !== 'ready' || !a.assetId) {
          setSubmitError(`请上传「${f.label}」`);
          return;
        }
      }
    }

    const params: Record<string, ParamValue> = {};
    for (const f of schema) {
      // Skip disabled hidden fields — they use server/template defaults
      if (f.hidden && !enabledHidden[f.key]) continue;
      if (f.type === 'asset') {
        const a = assets[f.key];
        if (a?.assetId) params[f.key] = a.assetId;
        continue;
      }
      params[f.key] = values[f.key] ?? null;
    }

    setSubmitting(true);
    try {
      const baseDto: CreateJobDto = {
        workflowTemplateId: template.id,
        params,
        ...(note.trim() ? { note: note.trim() } : {}),
      };

      if (batchCount <= 1) {
        const job = await apiFetch<JobDetail>('/jobs', { method: 'POST', body: baseDto });
        router.push(`/jobs/${job.id}`);
      } else {
        // Submit sequentially to avoid rate-limiting / race conditions
        // when multiple jobs share the same input asset.
        for (let i = 0; i < batchCount; i++) {
          const dto: CreateJobDto = {
            ...baseDto,
            note: baseDto.note
              ? `${baseDto.note} [${i + 1}/${batchCount}]`
              : `批次 ${i + 1}/${batchCount}`,
          };
          await apiFetch<JobDetail>('/jobs', { method: 'POST', body: dto });
        }
        router.push('/jobs');
      }
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : '提交任务失败');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {prefilled && (
        <div className="rounded-md border border-primary/40 bg-primary/5 p-3 text-xs text-muted-foreground">
          已从上次任务填充参数。
          {hasAssetField && ' 输入图片需要重新上传。'}
        </div>
      )}
      {visibleFields.map((field) => (
        <FieldRow
          key={field.key}
          field={field}
          value={values[field.key] ?? null}
          setValue={(v) => setValue(field.key, v)}
          asset={assets[field.key]}
          onFile={(file) => uploadAsset(field, file)}
        />
      ))}

      {/* Advanced / hidden fields */}
      {hiddenFields.length > 0 && (
        <div className="rounded-md border">
          <button
            type="button"
            className="flex w-full items-center justify-between px-3 py-2.5 text-sm font-medium hover:bg-muted/50 transition-colors"
            onClick={() => setAdvancedOpen((v) => !v)}
          >
            <span>高级设置 ({hiddenFields.length})</span>
            <ChevronDown
              className={cn(
                'h-4 w-4 text-muted-foreground transition-transform',
                advancedOpen && 'rotate-180',
              )}
            />
          </button>
          {advancedOpen && (
            <div className="space-y-3 border-t px-3 pb-3 pt-3">
              {hiddenFields.map((field) => {
                const enabled = !!enabledHidden[field.key];
                return (
                  <div key={field.key} className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        id={`toggle-${field.key}`}
                        checked={enabled}
                        onChange={() => toggleHiddenField(field.key)}
                        className="h-4 w-4 rounded border-border accent-primary"
                      />
                      <Label
                        htmlFor={`toggle-${field.key}`}
                        className={cn('text-sm', !enabled && 'text-muted-foreground')}
                      >
                        {field.label}
                      </Label>
                    </div>
                    {enabled && (
                      <div className="pl-6">
                        {renderInput(
                          field,
                          values[field.key] ?? null,
                          (v) => setValue(field.key, v),
                          assets[field.key],
                          (file) => uploadAsset(field, file),
                        )}
                        {field.description && (
                          <p className="mt-1 text-xs text-muted-foreground">{field.description}</p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="field-note">备注</Label>
        <Textarea
          id="field-note"
          rows={2}
          placeholder="添加备注（可选）"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
        />
      </div>

      {/* Batch count */}
      <div className="space-y-1.5">
        <Label htmlFor="batch-count">生成数量</Label>
        <div className="flex items-center gap-3">
          <input
            id="batch-count"
            type="range"
            min={1}
            max={10}
            value={batchCount}
            onChange={(e) => setBatchCount(Number(e.target.value))}
            className="flex-1 accent-primary"
          />
          <span className="min-w-[3ch] text-center text-sm font-medium tabular-nums">
            {batchCount}
          </span>
        </div>
        {batchCount > 1 && (
          <p className="text-xs text-muted-foreground">
            将同时提交 {batchCount} 个任务，每个任务独立生成
          </p>
        )}
      </div>

      {submitError && <p className="text-sm text-destructive">{submitError}</p>}
      <Button
        type="submit"
        disabled={submitting || Object.values(assets).some((a) => a.status === 'uploading')}
        className="w-full"
      >
        {submitting
          ? '提交中…'
          : batchCount > 1
            ? `提交 ${batchCount} 个任务`
            : '提交任务'}
      </Button>
    </form>
  );
}

function FieldRow({
  field,
  value,
  setValue,
  asset,
  onFile,
}: {
  field: ParamField;
  value: ParamValue;
  setValue: (v: ParamValue) => void;
  asset?: AssetSlot;
  onFile: (file: File) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={`field-${field.key}`}>
        {field.label}
        {field.required && <span className="ml-1 text-destructive">*</span>}
      </Label>
      {renderInput(field, value, setValue, asset, onFile)}
      {field.description && (
        <p className="text-xs text-muted-foreground">{field.description}</p>
      )}
    </div>
  );
}

function renderInput(
  field: ParamField,
  value: ParamValue,
  setValue: (v: ParamValue) => void,
  asset: AssetSlot | undefined,
  onFile: (file: File) => void,
): React.ReactNode {
  const id = `field-${field.key}`;
  switch (field.type) {
    case 'string':
      if (field.multiline) {
        return (
          <Textarea
            id={id}
            rows={4}
            placeholder={field.placeholder}
            value={String(value ?? '')}
            onChange={(e) => setValue(e.target.value)}
          />
        );
      }
      return (
        <Input
          id={id}
          placeholder={field.placeholder}
          value={String(value ?? '')}
          onChange={(e) => setValue(e.target.value)}
        />
      );
    case 'number':
      return (
        <Input
          id={id}
          type="number"
          min={field.min}
          max={field.max}
          step={field.step ?? 'any'}
          value={value === null || value === '' ? '' : String(value)}
          onChange={(e) => setValue(e.target.value === '' ? null : Number(e.target.value))}
        />
      );
    case 'boolean':
      return (
        <label className="flex items-center gap-2">
          <input
            id={id}
            type="checkbox"
            checked={Boolean(value)}
            onChange={(e) => setValue(e.target.checked)}
            className="h-5 w-5 rounded border border-input accent-primary"
          />
          <span className="text-sm text-muted-foreground">已开启</span>
        </label>
      );
    case 'enum':
      return (
        <select
          id={id}
          value={String(value ?? field.options?.[0] ?? '')}
          onChange={(e) => setValue(e.target.value)}
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base md:text-sm"
        >
          {field.options?.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
    case 'asset':
      return (
        <div className="space-y-2">
          <input
            id={id}
            type="file"
            accept={ALLOWED_UPLOAD_MIME_TYPES.join(',')}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFile(f);
            }}
            className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-2 file:text-sm file:font-medium file:text-secondary-foreground"
          />
          {asset?.status === 'uploading' && (
            <p className="text-xs text-muted-foreground">上传中 {asset.filename}…</p>
          )}
          {asset?.status === 'ready' && (
            <p className={cn('text-xs', 'text-emerald-600 dark:text-emerald-400')}>
              已就绪: {asset.filename}
            </p>
          )}
          {asset?.status === 'error' && (
            <p className="text-xs text-destructive">失败: {asset.error}</p>
          )}
        </div>
      );
    case 'lora_stack': {
      const items = Array.isArray(value) ? value : [];
      return (
        <div className="rounded-md border border-input bg-muted/20 p-3 text-sm text-muted-foreground">
          当前模板使用了 LoRA 栈参数。移动端支持完整编辑，这里暂时展示 {items.length} 条记录。
        </div>
      );
    }
  }
}
