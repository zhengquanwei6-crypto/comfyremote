import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';

import {
  CUSTOM_NODE_SUBMISSION_STATUSES,
  ERROR_CODES,
  INBOX_MESSAGE_TYPES,
  type CreateCustomNodeSubmissionDto,
  type CustomNodeReviewLogEntry,
  type CustomNodeSubmissionDetail,
  type CustomNodeSubmissionSummary,
  type CustomNodeUploadTicket,
  type DisableCustomNodeSubmissionDto,
  type ListCustomNodeSubmissionsQuery,
  type ListCustomNodeSubmissionsResponse,
  type PresignCustomNodeUploadDto,
  type PublishCustomNodeSubmissionDto,
  type ReviewCustomNodeSubmissionDto,
} from '@comfyremote/shared';

import type { AppEnv } from '../config/env.schema';
import { MessageService } from '../messages/message.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { UserService } from '../user/user.service';

const ALLOWED_PACKAGE_EXTENSIONS = ['.zip', '.tar', '.tgz', '.tar.gz', '.7z'] as const;
const CUSTOM_NODE_STORAGE_PREFIX = 'custom-nodes/uploads';

const submissionSummaryInclude = {
  submitter: { select: { email: true } },
  reviewedBy: { select: { email: true } },
} satisfies Prisma.CustomNodeSubmissionInclude;

const submissionDetailInclude = {
  ...submissionSummaryInclude,
  reviewLogs: {
    include: {
      reviewer: { select: { email: true } },
    },
    orderBy: { createdAt: 'desc' },
  },
} satisfies Prisma.CustomNodeSubmissionInclude;

type SubmissionWithUsers = Prisma.CustomNodeSubmissionGetPayload<{
  include: typeof submissionSummaryInclude;
}>;

type SubmissionWithDetail = Prisma.CustomNodeSubmissionGetPayload<{
  include: typeof submissionDetailInclude;
}>;

@Injectable()
export class CustomNodeService {
  private readonly maxUploadSizeBytes: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserService,
    private readonly messages: MessageService,
    private readonly storage: StorageService,
    config: ConfigService<AppEnv, true>,
  ) {
    this.maxUploadSizeBytes =
      config.get('MAX_UPLOAD_SIZE_MB', { infer: true }) * 1024 * 1024;
  }

  async presignUpload(
    userId: string,
    dto: PresignCustomNodeUploadDto,
  ): Promise<CustomNodeUploadTicket> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'User not found.',
      });
    }
    if (!this.users.canSubmitCustomNodes(user)) {
      throw new ForbiddenException({
        code: ERROR_CODES.PLAN_REQUIRED,
        message: 'Paid plan required to submit custom nodes.',
      });
    }
    if (dto.sizeBytes > this.maxUploadSizeBytes) {
      throw new BadRequestException({
        code: ERROR_CODES.BAD_REQUEST,
        message: `sizeBytes exceeds the configured limit of ${this.maxUploadSizeBytes} bytes.`,
      });
    }

    const extension = this.safePackageExtension(dto.filename);
    const slug = this.slugifyFilename(dto.filename, extension);
    const storageKey = `${CUSTOM_NODE_STORAGE_PREFIX}/${userId}/${Date.now()}-${randomUUID()}-${slug}${extension}`;
    const presigned = await this.storage.presignPut({
      key: storageKey,
      contentType: dto.mimeType,
      contentLength: dto.sizeBytes,
    });

    return {
      storageKey,
      uploadUrl: presigned.url,
      method: 'PUT',
      headers: presigned.headers,
      expiresAt: new Date(Date.now() + presigned.expiresInSec * 1000).toISOString(),
    };
  }

  async createSubmission(
    userId: string,
    dto: CreateCustomNodeSubmissionDto,
  ): Promise<CustomNodeSubmissionSummary> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'User not found.',
      });
    }
    if (!this.users.canSubmitCustomNodes(user)) {
      throw new ForbiddenException({
        code: ERROR_CODES.PLAN_REQUIRED,
        message: 'Paid plan required to submit custom nodes.',
      });
    }

    this.assertStorageOwnership(userId, dto.storageKey);
    this.safePackageExtension(dto.packageFilename);

    const head = await this.storage.headObject(dto.storageKey);
    if (!head.exists) {
      throw new BadRequestException({
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Uploaded package was not found in storage. Please upload again.',
      });
    }

    try {
      const submission = await this.prisma.customNodeSubmission.create({
        data: {
          submitterId: userId,
          name: dto.name,
          description: dto.description ?? null,
          version: dto.version,
          packageFilename: dto.packageFilename,
          packageMimeType: dto.packageMimeType,
          packageSizeBytes: head.contentLength ?? dto.packageSizeBytes,
          packageStorageKey: dto.storageKey,
          checksum: dto.checksum ?? head.etag ?? null,
          dependencyNotes: dto.dependencyNotes ?? null,
          versions: {
            create: {
              version: dto.version,
              packageFilename: dto.packageFilename,
              packageMimeType: dto.packageMimeType,
              packageSizeBytes: head.contentLength ?? dto.packageSizeBytes,
              packageStorageKey: dto.storageKey,
              checksum: dto.checksum ?? head.etag ?? null,
              dependencyNotes: dto.dependencyNotes ?? null,
            },
          },
          reviewLogs: {
            create: {
              action: 'SUBMITTED',
              notes: 'Submission created by user.',
            },
          },
        },
        include: submissionSummaryInclude,
      });

      return this.toSummary(submission);
    } catch (err) {
      if (
        err &&
        typeof err === 'object' &&
        'code' in err &&
        (err as { code?: string }).code === 'P2002'
      ) {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: 'This uploaded package has already been submitted.',
        });
      }
      throw err;
    }
  }

  listMine(
    userId: string,
    query: ListCustomNodeSubmissionsQuery,
  ): Promise<ListCustomNodeSubmissionsResponse> {
    return this.listInternal(query, { submitterId: userId });
  }

  listAdmin(
    query: ListCustomNodeSubmissionsQuery,
  ): Promise<ListCustomNodeSubmissionsResponse> {
    const where: Prisma.CustomNodeSubmissionWhereInput = {};
    if (query.submitterId) where.submitterId = query.submitterId;
    return this.listInternal(query, where);
  }

  async findMineDetail(
    userId: string,
    submissionId: string,
  ): Promise<CustomNodeSubmissionDetail> {
    const submission = await this.requireSubmissionDetail(submissionId);
    if (submission.submitterId !== userId) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Cannot access another user\'s custom node submission.',
      });
    }
    return this.toDetail(submission);
  }

  async findAdminDetail(
    submissionId: string,
  ): Promise<CustomNodeSubmissionDetail> {
    const submission = await this.requireSubmissionDetail(submissionId);
    return this.toDetail(submission);
  }

  async review(
    submissionId: string,
    reviewerId: string,
    dto: ReviewCustomNodeSubmissionDto,
  ): Promise<CustomNodeSubmissionSummary> {
    const submission = await this.requireSubmissionSummary(submissionId);
    if (submission.status !== CUSTOM_NODE_SUBMISSION_STATUSES.PENDING_REVIEW) {
      throw new ConflictException({
        code: ERROR_CODES.CUSTOM_NODE_REVIEW_INVALID_STATE,
        message: `Submission cannot be reviewed from status ${submission.status}.`,
      });
    }

    const next = await this.prisma.customNodeSubmission.update({
      where: { id: submissionId },
      data: {
        status: dto.decision,
        reviewNotes: dto.reviewNotes ?? null,
        reviewedById: reviewerId,
        reviewedAt: new Date(),
        ...(dto.decision === CUSTOM_NODE_SUBMISSION_STATUSES.REJECTED
          ? { publishedAt: null, disabledAt: null, rollbackReason: null }
          : {}),
        reviewLogs: {
          create: {
            action: dto.decision,
            reviewerId,
            notes: dto.reviewNotes ?? null,
          },
        },
      },
      include: submissionSummaryInclude,
    });

    await this.messages.sendSystemMessages({
      userIds: [submission.submitterId],
      type: INBOX_MESSAGE_TYPES.CUSTOM_NODE_REVIEW,
      title:
        dto.decision === CUSTOM_NODE_SUBMISSION_STATUSES.APPROVED
          ? '自定义节点审核已通过'
          : '自定义节点审核未通过',
      content:
        dto.decision === CUSTOM_NODE_SUBMISSION_STATUSES.APPROVED
          ? `你的节点“${submission.name}”已通过审核，接下来还需要管理员发布后才会进入可用状态。`
          : `你的节点“${submission.name}”未通过审核。${dto.reviewNotes ? `审核说明：${dto.reviewNotes}` : ''}`,
      linkUrl: '/custom-nodes',
      sourceType: 'customNodeSubmission',
      sourceId: submissionId,
      createdById: reviewerId,
    });

    return this.toSummary(next);
  }

  async publish(
    submissionId: string,
    reviewerId: string,
    dto: PublishCustomNodeSubmissionDto,
  ): Promise<CustomNodeSubmissionSummary> {
    const submission = await this.requireSubmissionSummary(submissionId);
    if (submission.status !== CUSTOM_NODE_SUBMISSION_STATUSES.APPROVED) {
      throw new ConflictException({
        code: ERROR_CODES.CUSTOM_NODE_REVIEW_INVALID_STATE,
        message: `Submission cannot be published from status ${submission.status}.`,
      });
    }

    const next = await this.prisma.customNodeSubmission.update({
      where: { id: submissionId },
      data: {
        status: CUSTOM_NODE_SUBMISSION_STATUSES.PUBLISHED,
        isShared: dto.isShared ?? false,
        publishedAt: new Date(),
        disabledAt: null,
        rollbackReason: null,
        reviewLogs: {
          create: {
            action: 'PUBLISHED',
            reviewerId,
            notes: dto.isShared ? 'Published as shared node.' : 'Published as private node.',
          },
        },
      },
      include: submissionSummaryInclude,
    });

    await this.messages.sendSystemMessages({
      userIds: [submission.submitterId],
      type: INBOX_MESSAGE_TYPES.CUSTOM_NODE_PUBLISHED,
      title: '自定义节点已发布',
      content: dto.isShared
        ? `你的节点“${submission.name}”已发布为共享节点。`
        : `你的节点“${submission.name}”已发布为私有节点，仅你和管理员可见。`,
      linkUrl: '/custom-nodes',
      sourceType: 'customNodeSubmission',
      sourceId: submissionId,
      createdById: reviewerId,
    });

    return this.toSummary(next);
  }

  async disable(
    submissionId: string,
    reviewerId: string,
    dto: DisableCustomNodeSubmissionDto,
  ): Promise<CustomNodeSubmissionSummary> {
    const submission = await this.requireSubmissionSummary(submissionId);
    const allowedStates: ReadonlySet<string> = new Set([
      CUSTOM_NODE_SUBMISSION_STATUSES.APPROVED,
      CUSTOM_NODE_SUBMISSION_STATUSES.PUBLISHED,
      CUSTOM_NODE_SUBMISSION_STATUSES.DISABLED,
      CUSTOM_NODE_SUBMISSION_STATUSES.ROLLED_BACK,
    ]);
    if (!allowedStates.has(submission.status)) {
      throw new ConflictException({
        code: ERROR_CODES.CUSTOM_NODE_REVIEW_INVALID_STATE,
        message: `Submission cannot be disabled from status ${submission.status}.`,
      });
    }

    const next = await this.prisma.customNodeSubmission.update({
      where: { id: submissionId },
      data: {
        status: dto.targetStatus,
        disabledAt: new Date(),
        rollbackReason: dto.reason ?? null,
        isShared: false,
        reviewLogs: {
          create: {
            action: dto.targetStatus,
            reviewerId,
            notes: dto.reason ?? null,
          },
        },
      },
      include: submissionSummaryInclude,
    });

    await this.messages.sendSystemMessages({
      userIds: [submission.submitterId],
      type: INBOX_MESSAGE_TYPES.CUSTOM_NODE_DISABLED,
      title:
        dto.targetStatus === CUSTOM_NODE_SUBMISSION_STATUSES.ROLLED_BACK
          ? '自定义节点已回滚'
          : '自定义节点已下线',
      content:
        dto.targetStatus === CUSTOM_NODE_SUBMISSION_STATUSES.ROLLED_BACK
          ? `你的节点“${submission.name}”已被回滚停用。${dto.reason ? `原因：${dto.reason}` : ''}`
          : `你的节点“${submission.name}”已被下线。${dto.reason ? `原因：${dto.reason}` : ''}`,
      linkUrl: '/custom-nodes',
      sourceType: 'customNodeSubmission',
      sourceId: submissionId,
      createdById: reviewerId,
    });

    return this.toSummary(next);
  }

  private async listInternal(
    query: ListCustomNodeSubmissionsQuery,
    where: Prisma.CustomNodeSubmissionWhereInput,
  ): Promise<ListCustomNodeSubmissionsResponse> {
    const scopedWhere: Prisma.CustomNodeSubmissionWhereInput = {
      ...where,
      ...(query.status ? { status: query.status } : {}),
    };

    const rows = await this.prisma.customNodeSubmission.findMany({
      where: scopedWhere,
      take: query.limit + 1,
      ...(query.cursor ? { skip: 1, cursor: { id: query.cursor } } : {}),
      orderBy: { createdAt: 'desc' },
      include: submissionSummaryInclude,
    });

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;
    const items = sliced.map((row) => this.toSummary(row));
    return {
      items,
      nextCursor: hasMore && items.length > 0 ? items[items.length - 1].id : null,
    };
  }

  private async requireSubmissionSummary(
    submissionId: string,
  ): Promise<SubmissionWithUsers> {
    const submission = await this.prisma.customNodeSubmission.findUnique({
      where: { id: submissionId },
      include: submissionSummaryInclude,
    });
    if (!submission) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Custom node submission not found.',
      });
    }
    return submission;
  }

  private async requireSubmissionDetail(
    submissionId: string,
  ): Promise<SubmissionWithDetail> {
    const submission = await this.prisma.customNodeSubmission.findUnique({
      where: { id: submissionId },
      include: submissionDetailInclude,
    });
    if (!submission) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Custom node submission not found.',
      });
    }
    return submission;
  }

  private async toDetail(
    submission: SubmissionWithDetail,
  ): Promise<CustomNodeSubmissionDetail> {
    let downloadUrl: string | null = null;
    try {
      downloadUrl = await this.storage.presignGet(submission.packageStorageKey);
    } catch {
      downloadUrl = null;
    }

    return {
      ...this.toSummary(submission),
      downloadUrl,
      reviewLogs: submission.reviewLogs.map<CustomNodeReviewLogEntry>((row) => ({
        id: row.id,
        action: row.action,
        reviewerId: row.reviewerId,
        reviewerEmail: row.reviewer?.email ?? null,
        notes: row.notes,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  private toSummary(submission: SubmissionWithUsers): CustomNodeSubmissionSummary {
    return {
      id: submission.id,
      name: submission.name,
      description: submission.description,
      version: submission.version,
      packageFilename: submission.packageFilename,
      packageMimeType: submission.packageMimeType,
      packageSizeBytes: submission.packageSizeBytes,
      checksum: submission.checksum,
      dependencyNotes: submission.dependencyNotes,
      status: submission.status,
      isShared: submission.isShared,
      submitterId: submission.submitterId,
      submitterEmail: submission.submitter?.email ?? null,
      reviewedById: submission.reviewedById,
      reviewedByEmail: submission.reviewedBy?.email ?? null,
      reviewNotes: submission.reviewNotes,
      createdAt: submission.createdAt.toISOString(),
      updatedAt: submission.updatedAt.toISOString(),
      reviewedAt: submission.reviewedAt?.toISOString() ?? null,
      publishedAt: submission.publishedAt?.toISOString() ?? null,
      disabledAt: submission.disabledAt?.toISOString() ?? null,
    };
  }

  private assertStorageOwnership(userId: string, storageKey: string): void {
    const expectedPrefix = `${CUSTOM_NODE_STORAGE_PREFIX}/${userId}/`;
    if (!storageKey.startsWith(expectedPrefix)) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Uploaded package does not belong to the current user.',
      });
    }
  }

  private safePackageExtension(filename: string): string {
    const lower = filename.trim().toLowerCase();
    const found = ALLOWED_PACKAGE_EXTENSIONS.find((ext) => lower.endsWith(ext));
    if (!found) {
      throw new BadRequestException({
        code: ERROR_CODES.BAD_REQUEST,
        message: `Unsupported package format. Allowed: ${ALLOWED_PACKAGE_EXTENSIONS.join(', ')}.`,
      });
    }
    return found;
  }

  private slugifyFilename(filename: string, extension: string): string {
    const lower = filename.trim().toLowerCase();
    const baseName = lower.endsWith(extension)
      ? lower.slice(0, lower.length - extension.length)
      : lower.replace(/\.[^.]+$/g, '');
    return baseName
      .trim()
      .replace(/[^a-z0-9.\-_]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 80) || 'package';
  }
}
