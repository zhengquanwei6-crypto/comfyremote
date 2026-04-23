'use client';

import type {
  AnalyzedParamCandidate,
  AnalyzeWorkflowResponse,
  CreateWorkflowTemplateDto,
  ParamBinding,
  ParamField,
  WorkflowGraph,
  WorkflowTemplateDetail,
} from '@comfyremote/shared';
import { ChevronDown, Upload } from 'lucide-react';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAuthStore } from '@/lib/stores/auth-store';
import { toast } from '@/lib/stores/toast-store';
import { cn } from '@/lib/utils';

export default function NewWorkflowPage() {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);

  const [step, setStep] = React.useState<'upload' | 'configure'>('upload');
  const [graph, setGraph] = React.useState<WorkflowGraph | null>(null);
  const [candidates, setCandidates] = React.useState<AnalyzedParamCandidate[]>([]);
  const [enabled, setEnabled] = React.useState<Record<string, boolean>>({});
  const [labels, setLabels] = React.useState<Record<string, string>>({});
  const [hiddenFlags, setHiddenFlags] = React.useState<Record<string, boolean>>({});
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [analyzing, setAnalyzing] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Only admins can create workflows
  if (me?.role !== 'ADMIN') {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">上传工作流</h1>
        <p className="text-sm text-muted-foreground">仅管理员可以上传工作流</p>
      </div>
    );
  }

  async function handleFile(file: File) {
    setError(null);
    setAnalyzing(true);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error('无法解析 JSON 文件，请确保是 ComfyUI "Save (API Format)" 导出的文件');
      }

      const graphData = parsed as WorkflowGraph;
      setGraph(graphData);
      setName(file.name.replace(/\.json$/i, ''));

      const res = await apiFetch<AnalyzeWorkflowResponse>('/workflows/analyze', {
        method: 'POST',
        body: { graph: graphData },
      });

      setCandidates(res.params);

      // Auto-enable recommended params, disable others
      const autoEnabled: Record<string, boolean> = {};
      const autoLabels: Record<string, string> = {};
      const autoHidden: Record<string, boolean> = {};
      for (const c of res.params) {
        autoEnabled[candidateKey(c)] = c.recommended;
        autoLabels[candidateKey(c)] = c.suggested.label;
        autoHidden[candidateKey(c)] = !c.recommended;
      }
      setEnabled(autoEnabled);
      setLabels(autoLabels);
      setHiddenFlags(autoHidden);
      setStep('configure');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleCreate() {
    if (!graph) return;
    setError(null);
    setCreating(true);
    try {
      const paramSchema: ParamField[] = [];
      const paramBindings: ParamBinding[] = [];

      for (const c of candidates) {
        const key = candidateKey(c);
        if (!enabled[key]) continue;

        const field: ParamField = {
          ...c.suggested,
          label: labels[key] || c.suggested.label,
          hidden: hiddenFlags[key] ?? false,
        };
        paramSchema.push(field);
        paramBindings.push({
          paramKey: field.key,
          nodeId: c.nodeId,
          inputKey: c.inputKey,
        });
      }

      if (paramSchema.length === 0) {
        setError('请至少启用一个参数');
        setCreating(false);
        return;
      }

      const dto: CreateWorkflowTemplateDto = {
        name: name.trim() || '未命名工作流',
        description: description.trim() || undefined,
        graph,
        paramSchema,
        paramBindings,
      };

      const wf = await apiFetch<WorkflowTemplateDetail>('/workflows', {
        method: 'POST',
        body: dto,
      });

      toast.success('工作流已创建');
      router.push(`/workflows/${wf.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">上传工作流</h1>
        <p className="text-sm text-muted-foreground">
          上传 ComfyUI 工作流 JSON，系统将智能识别可编辑参数
        </p>
      </div>

      {step === 'upload' && (
        <UploadStep
          analyzing={analyzing}
          error={error}
          onFile={handleFile}
        />
      )}

      {step === 'configure' && (
        <ConfigureStep
          candidates={candidates}
          enabled={enabled}
          labels={labels}
          hiddenFlags={hiddenFlags}
          name={name}
          description={description}
          creating={creating}
          error={error}
          onToggle={(key) =>
            setEnabled((prev) => ({ ...prev, [key]: !prev[key] }))
          }
          onLabelChange={(key, val) =>
            setLabels((prev) => ({ ...prev, [key]: val }))
          }
          onHiddenToggle={(key) =>
            setHiddenFlags((prev) => ({ ...prev, [key]: !prev[key] }))
          }
          onNameChange={setName}
          onDescriptionChange={setDescription}
          onCreate={handleCreate}
          onBack={() => setStep('upload')}
        />
      )}
    </div>
  );
}

// ─── Upload Step ──────────────────────────────────────

function UploadStep({
  analyzing,
  error,
  onFile,
}: {
  analyzing: boolean;
  error: string | null;
  onFile: (file: File) => void;
}) {
  const fileRef = React.useRef<HTMLInputElement>(null);

  return (
    <Card>
      <CardContent className="py-8">
        <div className="flex flex-col items-center gap-4">
          <div className="rounded-full bg-muted p-4">
            <Upload className="h-8 w-8 text-muted-foreground" />
          </div>
          <div className="text-center">
            <p className="font-medium">上传 ComfyUI 工作流</p>
            <p className="mt-1 text-xs text-muted-foreground">
              请使用 ComfyUI 的 "Save (API Format)" 导出的 JSON 文件
            </p>
          </div>
          <Button
            disabled={analyzing}
            onClick={() => fileRef.current?.click()}
          >
            {analyzing ? '分析中…' : '选择文件'}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFile(f);
              e.target.value = '';
            }}
          />
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Configure Step ───────────────────────────────────

function ConfigureStep({
  candidates,
  enabled,
  labels,
  hiddenFlags,
  name,
  description,
  creating,
  error,
  onToggle,
  onLabelChange,
  onHiddenToggle,
  onNameChange,
  onDescriptionChange,
  onCreate,
  onBack,
}: {
  candidates: AnalyzedParamCandidate[];
  enabled: Record<string, boolean>;
  labels: Record<string, string>;
  hiddenFlags: Record<string, boolean>;
  name: string;
  description: string;
  creating: boolean;
  error: string | null;
  onToggle: (key: string) => void;
  onLabelChange: (key: string, val: string) => void;
  onHiddenToggle: (key: string) => void;
  onNameChange: (val: string) => void;
  onDescriptionChange: (val: string) => void;
  onCreate: () => void;
  onBack: () => void;
}) {
  const enabledCount = Object.values(enabled).filter(Boolean).length;

  const recommended = candidates.filter((c) => c.recommended);
  const optional = candidates.filter((c) => !c.recommended);

  return (
    <div className="space-y-4">
      {/* Workflow info */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">工作流信息</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div>
            <Label>名称 *</Label>
            <Input
              value={name}
              onChange={(e) => onNameChange(e.target.value)}
              placeholder="我的工作流"
            />
          </div>
          <div>
            <Label>描述（可选）</Label>
            <Input
              value={description}
              onChange={(e) => onDescriptionChange(e.target.value)}
              placeholder="简要描述工作流的用途"
            />
          </div>
        </CardContent>
      </Card>

      {/* Summary */}
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">
          检测到 {candidates.length} 个可编辑参数，已启用 {enabledCount} 个
        </span>
      </div>

      {/* Recommended params */}
      {recommended.length > 0 && (
        <ParamGroup
          title="推荐参数"
          description="系统推荐开启的常用参数"
          candidates={recommended}
          enabled={enabled}
          labels={labels}
          hiddenFlags={hiddenFlags}
          onToggle={onToggle}
          onLabelChange={onLabelChange}
          onHiddenToggle={onHiddenToggle}
          defaultOpen
        />
      )}

      {/* Optional params */}
      {optional.length > 0 && (
        <ParamGroup
          title="其他参数"
          description="可选的高级参数，按需开启"
          candidates={optional}
          enabled={enabled}
          labels={labels}
          hiddenFlags={hiddenFlags}
          onToggle={onToggle}
          onLabelChange={onLabelChange}
          onHiddenToggle={onHiddenToggle}
          defaultOpen={false}
        />
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="flex gap-2">
        <Button variant="outline" onClick={onBack}>
          返回
        </Button>
        <Button
          className="flex-1"
          disabled={creating || enabledCount === 0 || !name.trim()}
          onClick={onCreate}
        >
          {creating ? '创建中…' : `创建工作流 (${enabledCount} 个参数)`}
        </Button>
      </div>
    </div>
  );
}

// ─── Param Group ──────────────────────────────────────

function ParamGroup({
  title,
  description,
  candidates,
  enabled,
  labels,
  hiddenFlags,
  onToggle,
  onLabelChange,
  onHiddenToggle,
  defaultOpen,
}: {
  title: string;
  description: string;
  candidates: AnalyzedParamCandidate[];
  enabled: Record<string, boolean>;
  labels: Record<string, string>;
  hiddenFlags: Record<string, boolean>;
  onToggle: (key: string) => void;
  onLabelChange: (key: string, val: string) => void;
  onHiddenToggle: (key: string) => void;
  defaultOpen: boolean;
}) {
  const [open, setOpen] = React.useState(defaultOpen);

  return (
    <Card>
      <button
        type="button"
        className="flex w-full items-center justify-between px-4 py-3 text-left"
        onClick={() => setOpen((v) => !v)}
      >
        <div>
          <span className="text-sm font-medium">{title}</span>
          <span className="ml-2 text-xs text-muted-foreground">({candidates.length})</span>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        <ChevronDown
          className={cn(
            'h-4 w-4 text-muted-foreground transition-transform',
            open && 'rotate-180',
          )}
        />
      </button>
      {open && (
        <CardContent className="space-y-2 border-t pt-3">
          {candidates.map((c) => {
            const key = candidateKey(c);
            const isEnabled = !!enabled[key];
            const isHidden = !!hiddenFlags[key];
            const typeLabel = fieldTypeLabel(c.suggested.type);

            return (
              <div
                key={key}
                className={cn(
                  'rounded-md border p-3 transition-colors',
                  isEnabled ? 'border-primary/30 bg-primary/5' : 'opacity-60',
                )}
              >
                <div className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={isEnabled}
                    onChange={() => onToggle(key)}
                    className="mt-1 h-4 w-4 rounded border-border accent-primary"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      {isEnabled ? (
                        <Input
                          value={labels[key] || ''}
                          onChange={(e) => onLabelChange(key, e.target.value)}
                          className="h-7 text-sm font-medium"
                          placeholder={c.suggested.label}
                        />
                      ) : (
                        <span className="text-sm font-medium">
                          {labels[key] || c.suggested.label}
                        </span>
                      )}
                      <Badge variant="secondary" className="text-[10px] shrink-0">
                        {typeLabel}
                      </Badge>
                      {c.recommended && (
                        <Badge variant="default" className="text-[10px] shrink-0">
                          推荐
                        </Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {c.reason}
                    </p>
                    <p className="text-[10px] text-muted-foreground/70 font-mono">
                      {c.nodeType}#{c.nodeId}.{c.inputKey}
                      {c.suggested.default !== undefined && (
                        <> = {String(c.suggested.default).slice(0, 60)}</>
                      )}
                    </p>
                    {isEnabled && (
                      <label className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={isHidden}
                          onChange={() => onHiddenToggle(key)}
                          className="h-3.5 w-3.5 rounded border-border accent-primary"
                        />
                        放入高级设置（默认隐藏）
                      </label>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </CardContent>
      )}
    </Card>
  );
}

// ─── Helpers ──────────────────────────────────────────

function candidateKey(c: AnalyzedParamCandidate): string {
  return `${c.nodeId}:${c.inputKey}`;
}

function fieldTypeLabel(type: string): string {
  const map: Record<string, string> = {
    string: '文本',
    number: '数值',
    boolean: '开关',
    enum: '选项',
    asset: '文件',
  };
  return map[type] ?? type;
}
