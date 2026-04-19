-- AlterTable: per-user ComfyUI URL override.
ALTER TABLE "User" ADD COLUMN "comfyBaseUrl" TEXT;

-- CreateTable: runtime key/value system settings (key="comfy" currently).
CREATE TABLE "SystemSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "SystemSetting_pkey" PRIMARY KEY ("key")
);
