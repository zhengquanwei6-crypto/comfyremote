'use client';

import type { ListWorkflowTemplatesResponse, WorkflowTemplateSummary } from '@comfyremote/shared';
import Link from 'next/link';
import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Workflow,
  Cloud,
  Copy,
  Users,
  Image,
  Video,
  FlaskConical,
  Server,
  LayoutGrid,
  CheckCircle2,
  XCircle,
  ArrowRight,
  Phone,
  Sparkles,
  Globe,
  Lock,
  CreditCard,
} from 'lucide-react';

import { apiFetch } from '@/lib/api-client';
import { useAuthStore } from '@/lib/stores/auth-store';

/* ------------------------------------------------------------------ */
/*  Nav link mapping: label → anchor / route                           */
/* ------------------------------------------------------------------ */
const NAV_LINKS: { label: string; href: string }[] = [
  { label: '产品', href: '#features' },
  { label: '工作流', href: '#cases' },
  { label: '场景', href: '#scenarios' },
  { label: '价格', href: '#cta' },
  { label: '帮助中心', href: '#cta' },
];

/* ------------------------------------------------------------------ */
/*  Landing Page – ComfyRemote                                        */
/* ------------------------------------------------------------------ */

export default function LandingPage() {
  const [activeTab, setActiveTab] = useState<string>('图像生成');

  const token = useAuthStore((s) => s.accessToken);
  const isLoggedIn = !!token;

  // Fetch shared workflows when logged in – used in template marketplace
  const sharedWfQuery = useQuery({
    queryKey: ['landing-shared-workflows'],
    queryFn: () =>
      apiFetch<ListWorkflowTemplatesResponse>('/workflows', {
        query: { limit: 6 },
      }),
    enabled: isLoggedIn,
    staleTime: 60_000,
  });
  const sharedWorkflows: WorkflowTemplateSummary[] = sharedWfQuery.data?.items ?? [];

  /** Smart CTA – logged in → /workflows, otherwise → /register */
  const ctaHref = isLoggedIn ? '/workflows' : '/register';
  const ctaText = isLoggedIn ? '进入控制台' : '立即体验';

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#07070d] text-white">
      {/* ===== Grid background ===== */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          backgroundImage:
            'linear-gradient(rgba(99,102,241,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(99,102,241,0.04) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />

      {/* ===== Ambient glow blobs ===== */}
      <div
        aria-hidden
        className="pointer-events-none fixed left-1/2 top-0 z-0 h-[900px] w-[900px] -translate-x-1/2 -translate-y-1/3 rounded-full"
        style={{
          background:
            'radial-gradient(circle, rgba(99,102,241,0.12) 0%, rgba(139,92,246,0.06) 40%, transparent 70%)',
        }}
      />

      {/* ============================================================ */}
      {/*  1. Navbar                                                    */}
      {/* ============================================================ */}
      <nav className="fixed left-0 right-0 top-0 z-50 border-b border-white/5 bg-[#07070d]/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-6">
          {/* Logo */}
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-purple-600">
              <Workflow className="h-4 w-4 text-white" />
            </div>
            <span className="text-lg font-bold tracking-tight">
              ComfyRemote
            </span>
          </Link>

          {/* Nav links */}
          <div className="hidden items-center gap-8 text-sm text-white/60 md:flex">
            {NAV_LINKS.map(({ label, href }) => (
              <a
                key={label}
                href={href}
                className="transition-colors hover:text-white"
              >
                {label}
              </a>
            ))}
          </div>

          {/* CTA / Auth */}
          <div className="flex items-center gap-3">
            {!isLoggedIn && (
              <Link
                href="/login"
                className="text-sm text-white/60 transition-colors hover:text-white"
              >
                登录
              </Link>
            )}
            <Link
              href={ctaHref}
              className="rounded-lg bg-gradient-to-r from-indigo-500 to-purple-600 px-5 py-2 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:shadow-indigo-500/40"
            >
              {ctaText}
            </Link>
          </div>
        </div>
      </nav>

      {/* ============================================================ */}
      {/*  2. Hero                                                      */}
      {/* ============================================================ */}
      <section className="relative z-10 mx-auto max-w-7xl px-6 pb-24 pt-32">
        {/* Announcement bar */}
        <Link
          href={isLoggedIn ? '/workflows' : '/register'}
          className="mb-8 inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-4 py-1.5 text-xs text-indigo-300 transition hover:bg-indigo-500/20"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>新功能</span>
          <span className="text-white/50">|</span>
          <span className="text-white/70">
            支持工作流版本管理与环境隔离
          </span>
          <ArrowRight className="h-3 w-3" />
        </Link>

        <div className="grid items-center gap-12 lg:grid-cols-2">
          {/* Left – copy */}
          <div>
            <h1 className="text-4xl font-extrabold leading-tight tracking-tight md:text-5xl lg:text-[3.25rem]">
              把复杂的 AI 工作流，
              <br />
              <span className="bg-gradient-to-r from-indigo-400 via-purple-400 to-pink-400 bg-clip-text text-transparent">
                变成可运行的生产流程
              </span>
            </h1>
            <p className="mt-5 max-w-lg text-base leading-relaxed text-white/60 md:text-lg">
              可视化搭建、远程执行、模板复用、团队协作，
              <br className="hidden md:block" />
              让 AI 生产更快、更稳、更易交付。
            </p>

            {/* Buttons */}
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link
                href={ctaHref}
                className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-indigo-500 to-purple-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:shadow-indigo-500/40"
              >
                {ctaText} <ArrowRight className="h-4 w-4" />
              </Link>
              <a
                href="#cases"
                className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-6 py-3 text-sm font-medium text-white/80 transition hover:border-white/20 hover:bg-white/10"
              >
                查看案例 <ArrowRight className="h-4 w-4" />
              </a>
            </div>

            {/* Trust badges */}
            <div className="mt-8 flex flex-wrap gap-6 text-xs text-white/40">
              {[
                { icon: Globe, text: '无需部署' },
                { icon: Server, text: '弹性算力' },
                { icon: CreditCard, text: '按需付费' },
                { icon: Lock, text: '数据安全' },
              ].map(({ icon: Icon, text }) => (
                <span key={text} className="flex items-center gap-1.5">
                  <Icon className="h-3.5 w-3.5 text-indigo-400/60" />
                  {text}
                </span>
              ))}
            </div>
          </div>

          {/* Right – product UI mockup */}
          <div className="relative">
            {/* Outer glow */}
            <div
              aria-hidden
              className="absolute -inset-4 rounded-3xl opacity-40 blur-3xl"
              style={{
                background:
                  'linear-gradient(135deg, rgba(99,102,241,0.3), rgba(139,92,246,0.2), transparent)',
              }}
            />
            <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0d0d18]/90 shadow-2xl shadow-indigo-900/20">
              {/* Title bar */}
              <div className="flex items-center justify-between border-b border-white/5 px-4 py-2.5">
                <div className="flex items-center gap-2 text-xs text-white/50">
                  <Workflow className="h-3.5 w-3.5 text-indigo-400" />
                  <span className="font-medium text-white/70">
                    ComfyRemote
                  </span>
                  <span className="text-white/30">|</span>
                  <span>工作流 / 图像生成工作流 v3</span>
                </div>
                <div className="flex items-center gap-2">
                  <button className="rounded-md bg-indigo-500/20 px-3 py-1 text-[11px] font-medium text-indigo-300">
                    ▶ 运行
                  </button>
                  <button className="rounded-md bg-white/5 px-3 py-1 text-[11px] font-medium text-white/50">
                    发布
                  </button>
                </div>
              </div>

              {/* Canvas */}
              <div className="relative flex min-h-[360px] items-stretch">
                {/* Workflow canvas area */}
                <div className="flex-1 p-6">
                  {/* Nodes */}
                  <div className="flex flex-col gap-3">
                    {/* Node: Text Input */}
                    <div className="w-48 rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-3">
                      <div className="text-[10px] font-semibold text-indigo-300">
                        文本输入
                      </div>
                      <div className="mt-1.5 rounded bg-black/30 px-2 py-1.5 text-[9px] text-white/40">
                        Prompt...
                      </div>
                      <div className="mt-1 text-[9px] text-white/20">
                        0 / 512
                      </div>
                    </div>

                    {/* Connection line visual */}
                    <div className="ml-6 flex items-center gap-3">
                      <div className="h-8 w-px bg-gradient-to-b from-indigo-500/50 to-purple-500/50" />
                    </div>

                    {/* Node row: CLIP + KSampler */}
                    <div className="flex items-start gap-4">
                      <div className="w-36 rounded-lg border border-purple-500/30 bg-purple-500/10 p-2.5">
                        <div className="text-[10px] font-semibold text-purple-300">
                          CLIP 编码
                        </div>
                        <div className="mt-1 h-1 w-full rounded-full bg-purple-500/20">
                          <div className="h-full w-3/4 rounded-full bg-purple-500/60" />
                        </div>
                      </div>
                      <div className="mt-1 text-white/10">→</div>
                      <div className="w-36 rounded-lg border border-blue-500/30 bg-blue-500/10 p-2.5">
                        <div className="text-[10px] font-semibold text-blue-300">
                          KSampler
                        </div>
                        <div className="mt-1 flex gap-1">
                          <div className="h-1.5 w-1.5 rounded-full bg-green-400" />
                          <span className="text-[9px] text-white/30">
                            运行中
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Checkpoint node */}
                    <div className="ml-10 flex items-center gap-3">
                      <div className="h-6 w-px bg-gradient-to-b from-blue-500/40 to-emerald-500/40" />
                    </div>
                    <div className="ml-4 w-44 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5">
                      <div className="text-[10px] font-semibold text-emerald-300">
                        Checkpoint
                      </div>
                      <div className="mt-1 text-[9px] text-white/30">
                        v1.5-pruned
                      </div>
                    </div>

                    {/* VAE Decode */}
                    <div className="ml-10 flex items-center gap-3">
                      <div className="h-6 w-px bg-gradient-to-b from-emerald-500/40 to-pink-500/40" />
                    </div>
                    <div className="flex items-start gap-4">
                      <div className="w-36 rounded-lg border border-pink-500/30 bg-pink-500/10 p-2.5">
                        <div className="text-[10px] font-semibold text-pink-300">
                          VAE 解码
                        </div>
                        <div className="mt-1 h-1 w-full rounded-full bg-pink-500/20">
                          <div className="h-full w-full rounded-full bg-pink-500/60" />
                        </div>
                      </div>
                      <div className="mt-1 text-white/10">→</div>
                      <div className="w-28 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5">
                        <div className="text-[10px] font-semibold text-amber-300">
                          图像输出
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right sidebar: Task panel */}
                <div className="w-52 border-l border-white/5 bg-[#0a0a15]/80 p-3">
                  <div className="mb-3 text-[11px] font-semibold text-white/60">
                    任务运行
                  </div>
                  {/* Running task */}
                  <div className="mb-2 rounded-lg border border-indigo-500/20 bg-indigo-500/5 p-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[9px] text-white/50">
                        图像生成工作流 v3
                      </span>
                      <span className="text-[9px] text-indigo-400">32%</span>
                    </div>
                    <div className="mt-1.5 h-1 w-full rounded-full bg-white/5">
                      <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-indigo-500 to-purple-500" />
                    </div>
                  </div>
                  {/* Completed */}
                  <div className="mb-3 text-[10px] text-white/30">
                    运行中 (2) ↓
                  </div>
                  {[
                    '图像生成工作流 v3',
                    '批量风格迁移 v1',
                  ].map((name, i) => (
                    <div
                      key={i}
                      className="mb-1.5 flex items-center gap-2 rounded-md bg-white/[0.02] px-2 py-1.5"
                    >
                      <div className="h-1.5 w-1.5 rounded-full bg-green-400" />
                      <span className="text-[9px] text-white/40">{name}</span>
                    </div>
                  ))}

                  <div className="mt-3 text-[10px] text-white/30">
                    已完成 (12) ↓
                  </div>

                  {/* Output thumbnails */}
                  <div className="mt-2 text-[11px] font-semibold text-white/60">
                    生成结果
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-1.5">
                    {[
                      'from-violet-800 to-indigo-900',
                      'from-blue-800 to-purple-900',
                      'from-emerald-800 to-teal-900',
                      'from-pink-800 to-rose-900',
                    ].map((grad, i) => (
                      <div
                        key={i}
                        className={`aspect-square rounded-md bg-gradient-to-br ${grad} border border-white/5`}
                      />
                    ))}
                  </div>
                  <div className="mt-1.5 text-right text-[9px] text-white/20">
                    查看全部 &gt;
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ============================================================ */}
      {/*  3. Three Value Props                                         */}
      {/* ============================================================ */}
      <section id="values" className="relative z-10 mx-auto max-w-7xl px-6 py-20">
        <div className="grid gap-6 md:grid-cols-3">
          {[
            {
              icon: LayoutGrid,
              title: '可视化构建',
              desc: '拖拽式工作流编辑，内置丰富节点与模型，支持分组、注释与版本管理。',
              glow: 'from-indigo-500/20 to-purple-500/10',
              border: 'border-indigo-500/20',
              iconColor: 'text-indigo-400',
            },
            {
              icon: Cloud,
              title: '远程运行',
              desc: '云端弹性算力集群，稳定高效执行，支持长任务与批量调度。',
              glow: 'from-blue-500/20 to-cyan-500/10',
              border: 'border-blue-500/20',
              iconColor: 'text-blue-400',
            },
            {
              icon: Copy,
              title: '模板复用',
              desc: '沉淀最佳实践模板，一键复用，快速复制到高质量生产流程。',
              glow: 'from-purple-500/20 to-pink-500/10',
              border: 'border-purple-500/20',
              iconColor: 'text-purple-400',
            },
          ].map(({ icon: Icon, title, desc, glow, border, iconColor }) => (
            <div
              key={title}
              className={`group relative overflow-hidden rounded-2xl border ${border} bg-[#0d0d18]/60 p-8 backdrop-blur-sm transition hover:border-white/10`}
            >
              <div
                aria-hidden
                className={`pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-gradient-to-br ${glow} blur-3xl transition-opacity group-hover:opacity-100 opacity-60`}
              />
              <div
                className={`mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-white/5 ${iconColor}`}
              >
                <Icon className="h-6 w-6" />
              </div>
              <h3 className="text-lg font-bold">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-white/50">
                {desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* ============================================================ */}
      {/*  4. Core Features                                             */}
      {/* ============================================================ */}
      <section id="features" className="relative z-10 mx-auto max-w-7xl px-6 py-20">
        <div className="mb-14 text-center">
          <h2 className="text-3xl font-extrabold md:text-4xl">核心功能</h2>
          <p className="mt-3 text-sm text-white/40">
            一站式 AI 工作流平台，覆盖从构建到交付的全流程
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          {/* Feature 1: Workflow Editor */}
          <div className="group overflow-hidden rounded-2xl border border-white/5 bg-[#0d0d18]/60 p-6 transition hover:border-indigo-500/20">
            <h4 className="text-base font-bold">工作流编辑</h4>
            <p className="mt-1 text-xs text-white/40">
              可视化画布，丰富节点库，支持分组、注释与版本管理。
            </p>
            <div className="mt-4 rounded-xl border border-white/5 bg-black/40 p-4">
              {/* Mini workflow canvas mockup */}
              <div className="flex items-center gap-2">
                <div className="rounded bg-indigo-500/15 px-2 py-1 text-[9px] text-indigo-300">
                  节点库
                </div>
                <div className="rounded bg-white/5 px-2 py-1 text-[9px] text-white/30">
                  属性面板
                </div>
              </div>
              <div className="mt-3 flex items-center gap-2">
                {['文本输入', 'CLIP', 'KSampler', 'VAE', '输出'].map(
                  (n, i) => (
                    <React.Fragment key={n}>
                      <div className="rounded border border-indigo-500/20 bg-indigo-500/5 px-2 py-1 text-[8px] text-indigo-300">
                        {n}
                      </div>
                      {i < 4 && (
                        <div className="text-[8px] text-white/15">→</div>
                      )}
                    </React.Fragment>
                  ),
                )}
              </div>
              <div className="mt-3 flex gap-2">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-8 flex-1 rounded bg-white/[0.02] border border-white/5"
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Feature 2: Remote Run */}
          <div className="group overflow-hidden rounded-2xl border border-white/5 bg-[#0d0d18]/60 p-6 transition hover:border-blue-500/20">
            <h4 className="text-base font-bold">远程运行</h4>
            <p className="mt-1 text-xs text-white/40">
              云端自动调度执行，日志与资源全面监控，支持批量任务。
            </p>
            <div className="mt-4 rounded-xl border border-white/5 bg-black/40 p-4">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-white/50">运行中 (2)</span>
                <span className="text-[10px] text-blue-400">↓</span>
              </div>
              <div className="mt-2 space-y-2">
                {[
                  { name: '图像生成工作流 v3', pct: 78 },
                  { name: '批量风格迁移 v1', pct: 32 },
                ].map((t) => (
                  <div key={t.name} className="rounded-lg bg-white/[0.02] border border-white/5 p-2">
                    <div className="flex justify-between text-[9px]">
                      <span className="text-white/40">{t.name}</span>
                      <span className="text-blue-300">{t.pct}%</span>
                    </div>
                    <div className="mt-1 h-1 w-full rounded-full bg-white/5">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-blue-500 to-cyan-400"
                        style={{ width: `${t.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-2 text-[10px] text-white/30">
                已完成 (12) ↓
              </div>
            </div>
          </div>

          {/* Feature 3: Template Library – real data when logged in */}
          <div className="group overflow-hidden rounded-2xl border border-white/5 bg-[#0d0d18]/60 p-6 transition hover:border-purple-500/20">
            <h4 className="text-base font-bold">模板沉淀</h4>
            <p className="mt-1 text-xs text-white/40">
              模板市场与私有版本库，版本化管理，一键复用。
            </p>
            <div className="mt-4 rounded-xl border border-white/5 bg-black/40 p-4">
              <div className="flex items-center gap-2 text-[10px]">
                <div className="rounded-full bg-purple-500/20 px-2 py-0.5 text-purple-300">
                  模板市场
                </div>
                <div className="rounded-full bg-white/5 px-2 py-0.5 text-white/30">
                  精选
                </div>
                <div className="rounded-full bg-white/5 px-2 py-0.5 text-white/30">
                  3D
                </div>
                <div className="rounded-full bg-white/5 px-2 py-0.5 text-white/30">
                  视频
                </div>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {(sharedWorkflows.length > 0
                  ? sharedWorkflows.slice(0, 3).map((wf, i) => ({
                      name: wf.name,
                      color: ['from-violet-700 to-indigo-800', 'from-blue-700 to-cyan-800', 'from-pink-700 to-rose-800'][i % 3],
                      href: `/workflows/${wf.id}`,
                    }))
                  : [
                      { name: '写实风格生成', color: 'from-violet-700 to-indigo-800', href: ctaHref },
                      { name: '产品海报生成', color: 'from-blue-700 to-cyan-800', href: ctaHref },
                      { name: '角色一致性', color: 'from-pink-700 to-rose-800', href: ctaHref },
                    ]
                ).map((t) => (
                  <Link key={t.name} href={t.href} className="overflow-hidden rounded-lg border border-white/5 transition hover:border-purple-500/30">
                    <div className={`aspect-[4/3] bg-gradient-to-br ${t.color}`} />
                    <div className="bg-white/[0.02] px-2 py-1.5 text-[8px] text-white/40 truncate">
                      {t.name}
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </div>

          {/* Feature 4: Team Collab */}
          <div className="group overflow-hidden rounded-2xl border border-white/5 bg-[#0d0d18]/60 p-6 transition hover:border-emerald-500/20">
            <h4 className="text-base font-bold">团队协作</h4>
            <p className="mt-1 text-xs text-white/40">
              团队空间、权限管理、评审评论，让协作更高效安全。
            </p>
            <div className="mt-4 rounded-xl border border-white/5 bg-black/40 p-4">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-medium text-white/50">
                  团队空间
                </span>
                <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[9px] text-emerald-300">
                  高级成员
                </span>
              </div>
              <div className="mt-3 space-y-2">
                {[
                  { role: '产品设计团队', count: 5 },
                  { role: '内容生产组', count: 8 },
                ].map((g) => (
                  <div key={g.role} className="flex items-center justify-between rounded-lg bg-white/[0.02] border border-white/5 px-3 py-2">
                    <span className="text-[9px] text-white/40">{g.role}</span>
                    <div className="flex -space-x-1">
                      {Array.from({ length: Math.min(g.count, 4) }).map(
                        (_, j) => (
                          <div
                            key={j}
                            className="h-4 w-4 rounded-full border border-[#0d0d18] bg-gradient-to-br from-indigo-400 to-purple-500"
                          />
                        ),
                      )}
                      {g.count > 4 && (
                        <div className="flex h-4 w-4 items-center justify-center rounded-full border border-[#0d0d18] bg-white/10 text-[7px] text-white/40">
                          +{g.count - 4}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex gap-2">
                <div className="flex-1 rounded bg-white/[0.03] border border-white/5 px-2 py-1.5 text-[9px] text-white/25">
                  权限管理 →
                </div>
                <div className="flex-1 rounded bg-white/[0.03] border border-white/5 px-2 py-1.5 text-[9px] text-white/25">
                  审批流程 →
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ============================================================ */}
      {/*  5. Scenarios                                                 */}
      {/* ============================================================ */}
      <section id="scenarios" className="relative z-10 mx-auto max-w-7xl px-6 py-20">
        <h2 className="mb-14 text-center text-3xl font-extrabold md:text-4xl">
          适用于这些 AI 生产场景
        </h2>

        <div className="grid gap-6 md:grid-cols-4">
          {[
            {
              icon: Image,
              title: '图像生成工作流',
              desc: '文生图、图生图、风格迁移，批量生成高质量视觉内容。',
              color: 'text-pink-400',
              border: 'border-pink-500/15',
            },
            {
              icon: Video,
              title: '视频与内容生产',
              desc: '文生视频、图生视频、剪辑与特效自动化处理。',
              color: 'text-blue-400',
              border: 'border-blue-500/15',
            },
            {
              icon: Users,
              title: '团队标准化生产',
              desc: '沉淀 SOP 与模板，实现团队流程标准化。',
              color: 'text-emerald-400',
              border: 'border-emerald-500/15',
            },
            {
              icon: FlaskConical,
              title: '实验到产品化',
              desc: '快速验证想法，从原型到可交付的产品。',
              color: 'text-amber-400',
              border: 'border-amber-500/15',
            },
          ].map(({ icon: Icon, title, desc, color, border }) => (
            <div
              key={title}
              className={`rounded-2xl border ${border} bg-[#0d0d18]/60 p-6 transition hover:border-white/10`}
            >
              <div
                className={`mb-4 flex h-10 w-10 items-center justify-center rounded-lg bg-white/5 ${color}`}
              >
                <Icon className="h-5 w-5" />
              </div>
              <h4 className="text-sm font-bold">{title}</h4>
              <p className="mt-1.5 text-xs leading-relaxed text-white/40">
                {desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* ============================================================ */}
      {/*  6. Workflow Case Study                                       */}
      {/* ============================================================ */}
      <section id="cases" className="relative z-10 mx-auto max-w-7xl px-6 py-20">
        <h2 className="mb-8 text-center text-3xl font-extrabold md:text-4xl">
          工作流案例展示
        </h2>

        {/* Tabs */}
        <div className="mb-10 flex justify-center gap-3">
          {['图像生成', '批量出图', '内容工作室'].map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`rounded-full px-5 py-2 text-sm font-medium transition ${
                activeTab === tab
                  ? 'bg-gradient-to-r from-indigo-500 to-purple-600 text-white shadow-lg shadow-indigo-500/20'
                  : 'bg-white/5 text-white/40 hover:text-white/60'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Case card */}
        <div className="overflow-hidden rounded-2xl border border-white/5 bg-[#0d0d18]/60">
          <div className="grid md:grid-cols-3">
            {/* Input */}
            <div className="border-r border-white/5 p-6">
              <div className="mb-3 text-xs font-semibold text-white/30 uppercase tracking-wider">
                输入 (Input)
              </div>
              <div className="rounded-xl border border-white/5 bg-black/40 p-4">
                <div className="text-[11px] font-semibold text-white/60">
                  Prompt
                </div>
                <div className="mt-2 text-[10px] leading-relaxed text-white/30">
                  {activeTab === '图像生成' &&
                    '一座未来城市，夜景，霓虹灯光，高层建筑远景，赛博朋克风格...'}
                  {activeTab === '批量出图' &&
                    '产品照片批量处理，统一背景，标准化光影，多角度渲染...'}
                  {activeTab === '内容工作室' &&
                    '社交媒体内容生成，品牌色调统一，多尺寸输出...'}
                </div>
                <div className="mt-3 text-right text-[9px] text-white/15">
                  35 / 512
                </div>
              </div>
            </div>

            {/* Workflow */}
            <div className="border-r border-white/5 p-6">
              <div className="mb-3 text-xs font-semibold text-white/30 uppercase tracking-wider">
                运行流 (Workflow)
              </div>
              <div className="rounded-xl border border-white/5 bg-black/40 p-4">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { name: '文本输入', color: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300' },
                    { name: 'CLIP 编码', color: 'border-purple-500/30 bg-purple-500/10 text-purple-300' },
                    { name: 'KSampler', color: 'border-blue-500/30 bg-blue-500/10 text-blue-300' },
                    { name: 'VAE 解码', color: 'border-pink-500/30 bg-pink-500/10 text-pink-300' },
                    { name: '图像输出', color: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
                  ].map((node, i) => (
                    <React.Fragment key={node.name}>
                      <div
                        className={`rounded border ${node.color} px-2 py-1 text-[9px] font-medium`}
                      >
                        {node.name}
                      </div>
                      {i < 4 && (
                        <span className="text-[10px] text-white/15">→</span>
                      )}
                    </React.Fragment>
                  ))}
                </div>
                {/* Checkpoint branch */}
                <div className="ml-4 mt-2 flex items-center gap-2">
                  <div className="h-4 w-px bg-blue-500/30" />
                  <div className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[9px] text-emerald-300">
                    Checkpoint
                  </div>
                </div>
                <div className="ml-8 mt-1 text-[8px] text-white/20">
                  cyberasm_v2
                </div>
              </div>
            </div>

            {/* Output */}
            <div className="p-6">
              <div className="mb-3 text-xs font-semibold text-white/30 uppercase tracking-wider">
                输出 (Output)
              </div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  'from-violet-700 to-indigo-900',
                  'from-blue-700 to-purple-900',
                  'from-indigo-800 to-blue-900',
                  'from-purple-700 to-pink-900',
                ].map((grad, i) => (
                  <div
                    key={i}
                    className={`aspect-square rounded-lg bg-gradient-to-br ${grad} border border-white/5 shadow-lg`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ============================================================ */}
      {/*  7. Before vs After                                           */}
      {/* ============================================================ */}
      <section id="compare" className="relative z-10 mx-auto max-w-7xl px-6 py-20">
        <h2 className="mb-14 text-center text-3xl font-extrabold md:text-4xl">
          从零散操作，到标准化工作流
        </h2>

        <div className="grid items-stretch gap-8 md:grid-cols-[1fr_auto_1fr]">
          {/* Before */}
          <div className="rounded-2xl border border-white/5 bg-[#0d0d18]/60 p-8">
            <div className="mb-5 flex items-center gap-2">
              <div className="rounded-full bg-red-500/10 px-3 py-1 text-xs font-semibold text-red-400">
                传统方式 (Before)
              </div>
            </div>
            <ul className="space-y-4">
              {[
                '手工操作，步骤繁多，效率低下',
                '环境依赖混乱，难以复现',
                '知识分散，人员流动成本高',
                '难以监控与优化，质量不稳定',
              ].map((pain) => (
                <li key={pain} className="flex items-start gap-3">
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400/60" />
                  <span className="text-sm text-white/40">{pain}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* VS badge */}
          <div className="flex items-center justify-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/10 bg-[#0d0d18] text-sm font-extrabold text-white/30">
              VS
            </div>
          </div>

          {/* After */}
          <div className="relative overflow-hidden rounded-2xl border border-indigo-500/20 bg-gradient-to-br from-[#0d0d18] to-indigo-950/20 p-8">
            <div
              aria-hidden
              className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full bg-indigo-500/10 blur-3xl"
            />
            <div className="relative">
              <div className="mb-5 flex items-center gap-2">
                <div className="rounded-full bg-indigo-500/20 px-3 py-1 text-xs font-semibold text-indigo-300">
                  ComfyRemote (After)
                </div>
              </div>
              <ul className="space-y-4">
                {[
                  '可视化流程编排，效率提升 3 倍',
                  '云端稳定运行，随时可复现',
                  '模板沉淀复用，新人快速上手',
                  '全链路监控与数据追踪，持续优化',
                ].map((benefit) => (
                  <li key={benefit} className="flex items-start gap-3">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" />
                    <span className="text-sm text-white/70">{benefit}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* ============================================================ */}
      {/*  8. Bottom CTA                                                */}
      {/* ============================================================ */}
      <section id="cta" className="relative z-10 mx-auto max-w-7xl px-6 py-24">
        <div className="relative overflow-hidden rounded-3xl border border-indigo-500/20 bg-gradient-to-br from-[#0d0d18] via-indigo-950/30 to-[#0d0d18] px-8 py-16 text-center md:px-16">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 opacity-30"
            style={{
              backgroundImage:
                'radial-gradient(circle at 30% 50%, rgba(99,102,241,0.25), transparent 60%), radial-gradient(circle at 70% 50%, rgba(139,92,246,0.15), transparent 60%)',
            }}
          />
          <div className="relative">
            <h2 className="text-3xl font-extrabold md:text-4xl">
              把你的 AI 流程，
              <br />
              <span className="bg-gradient-to-r from-indigo-400 to-purple-400 bg-clip-text text-transparent">
                真正变成生产力
              </span>
            </h2>
            <p className="mx-auto mt-4 max-w-md text-sm text-white/40">
              立即体验 ComfyRemote，让复杂的 AI 工作流变得可控、可复用、可交付。
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
              <Link
                href={isLoggedIn ? '/workflows' : '/login'}
                className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-6 py-3 text-sm font-medium text-white/80 transition hover:border-white/20 hover:bg-white/10"
              >
                <Phone className="h-4 w-4" />
                预约演示
              </Link>
              <Link
                href={ctaHref}
                className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-indigo-500 to-purple-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:shadow-indigo-500/40"
              >
                {ctaText} <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ============================================================ */}
      {/*  Footer                                                       */}
      {/* ============================================================ */}
      <footer className="relative z-10 border-t border-white/5 py-8">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 text-xs text-white/20">
          <span>© 2026 ComfyRemote. All rights reserved.</span>
          <div className="flex gap-6">
            <a href="#features" className="hover:text-white/40">
              产品功能
            </a>
            <a href="#scenarios" className="hover:text-white/40">
              应用场景
            </a>
            <Link href="/login" className="hover:text-white/40">
              登录 / 注册
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
