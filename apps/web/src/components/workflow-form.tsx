'use client';

import type {
  AssetUploadTicket,
  Asset,
  CreateAssetUploadDto,
  CreateJobDto,
  JobDetail,
  ParamField,
  ParamSchema,
  WorkflowTemplateDetail,
} from '@comfyremote/shared';
import { ALLOWED_UPLOAD_MIME_TYPES } from '@comfyremote/shared';
import { useRouter } from 'next/navigation';
import * as React from 'react';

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
  override?: string | number | boolean | null,
): string | number | boolean | null {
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
  const [values, setValues] = React.useState<Record<string, string | number | boolean | null>>(
    () => {
      const init: Record<string, string | number | boolean | null> = {};
      for (const f of schema) {
        const override = initialValues?.[f.key] as
          | string
          | number
          | boolean
          | null
          | undefined;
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
  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  // Show a brief hint the first time the form is prefilled from a previous
  // job so the user isn't surprised by non-default values appearing.
  const hasAssetField = React.useMemo(
    () => schema.some((f) => f.type === 'asset'),
    [schema],
  );
  const prefilled = Boolean(initialValues && Object.keys(initialValues).length > 0);

  function setValue(key: string, v: string | number | boolean | null) {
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
        throw new Error(`Unsupported file type: ${file.type}`);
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
      if (f.type === 'asset' && f.required) {
        const a = assets[f.key];
        if (!a || a.status !== 'ready' || !a.assetId) {
          setSubmitError(`Please upload "${f.label}".`);
          return;
        }
      }
    }

    const params: Record<string, string | number | boolean | null> = {};
    for (const f of schema) {
      if (f.type === 'asset') {
        const a = assets[f.key];
        if (a?.assetId) params[f.key] = a.assetId;
        continue;
      }
      params[f.key] = values[f.key] ?? null;
    }

    setSubmitting(true);
    try {
      const dto: CreateJobDto = {
        workflowTemplateId: template.id,
        params,
      };
      const job = await apiFetch<JobDetail>('/jobs', { method: 'POST', body: dto });
      router.push(`/jobs/${job.id}`);
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : 'Failed to submit job');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {prefilled && (
        <div className="rounded-md border border-primary/40 bg-primary/5 p-3 text-xs text-muted-foreground">
          Prefilled from a previous job.
          {hasAssetField && ' Input images still need to be re-uploaded.'}
        </div>
      )}
      {schema.map((field) => (
        <FieldRow
          key={field.key}
          field={field}
          value={values[field.key] ?? null}
          setValue={(v) => setValue(field.key, v)}
          asset={assets[field.key]}
          onFile={(file) => uploadAsset(field, file)}
        />
      ))}
      {submitError && <p className="text-sm text-destructive">{submitError}</p>}
      <Button
        type="submit"
        disabled={submitting || Object.values(assets).some((a) => a.status === 'uploading')}
        className="w-full"
      >
        {submitting ? 'Submitting…' : 'Submit job'}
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
  value: string | number | boolean | null;
  setValue: (v: string | number | boolean | null) => void;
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
  value: string | number | boolean | null,
  setValue: (v: string | number | boolean | null) => void,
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
          <span className="text-sm text-muted-foreground">Enabled</span>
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
            <p className="text-xs text-muted-foreground">Uploading {asset.filename}…</p>
          )}
          {asset?.status === 'ready' && (
            <p className={cn('text-xs', 'text-emerald-600 dark:text-emerald-400')}>
              Ready: {asset.filename}
            </p>
          )}
          {asset?.status === 'error' && (
            <p className="text-xs text-destructive">Failed: {asset.error}</p>
          )}
        </div>
      );
  }
}
