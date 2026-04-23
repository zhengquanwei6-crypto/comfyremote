/**
 * WebSocket message contracts between browser client and business API.
 *
 * Design principle: the client vocabulary is intentionally minimal
 * (subscribe / unsubscribe only). Everything else is server-initiated
 * push. Ping/pong is handled at the transport layer by the ws library
 * and is NOT part of this protocol.
 */

import type { JobStatus } from '../constants';

// ---------- ClientEvent (browser → server) ----------

export interface ClientAuthenticateEvent {
  type: 'authenticate';
  token: string;
}

export interface ClientSubscribeEvent {
  type: 'subscribe';
  topic: string;
}

export interface ClientUnsubscribeEvent {
  type: 'unsubscribe';
  topic: string;
}

export type ClientEvent =
  | ClientAuthenticateEvent
  | ClientSubscribeEvent
  | ClientUnsubscribeEvent;

// ---------- ServerEvent (server → browser) ----------

export interface ServerConnectionReadyEvent {
  type: 'connection.ready';
  userId: string;
  serverTime: string;
}

export interface ServerJobStatusEvent {
  type: 'job.status';
  jobId: string;
  status: JobStatus;
  comfyPromptId: string | null;
  startedAt: string | null;
  completedAt: string | null;
  error: string | null;
}

export interface ServerJobProgressEvent {
  type: 'job.progress';
  jobId: string;
  progress: number; // 0..1
  currentNode: string | null;
  message?: string;
}

export interface ServerJobOutputEvent {
  type: 'job.output';
  jobId: string;
  outputAssetIds: string[];
}

export interface ServerSubscribedEvent {
  type: 'subscribed';
  topic: string;
}

export interface ServerUnsubscribedEvent {
  type: 'unsubscribed';
  topic: string;
}

export interface ServerErrorEvent {
  type: 'error';
  code: string;
  message: string;
}

export type ServerEvent =
  | ServerConnectionReadyEvent
  | ServerJobStatusEvent
  | ServerJobProgressEvent
  | ServerJobOutputEvent
  | ServerSubscribedEvent
  | ServerUnsubscribedEvent
  | ServerErrorEvent;
