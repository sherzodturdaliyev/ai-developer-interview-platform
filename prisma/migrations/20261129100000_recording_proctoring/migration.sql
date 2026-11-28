-- CreateEnum
CREATE TYPE "RecordingStatus" AS ENUM ('RECORDING', 'FINISHED', 'PURGED');

-- CreateEnum
CREATE TYPE "ProctoringEventType" AS ENUM ('EXTRA_PERSON', 'PHONE_VISIBLE', 'CANDIDATE_ABSENT', 'CAMERA_BLOCKED', 'CAMERA_LOST', 'TAB_HIDDEN', 'PROCTORING_UNAVAILABLE');

-- CreateEnum
CREATE TYPE "ProctoringReviewState" AS ENUM ('OPEN', 'DISMISSED', 'CONFIRMED');

-- CreateTable
CREATE TABLE "InterviewConsent" (
    "id" TEXT NOT NULL,
    "interviewId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "consentVersion" TEXT NOT NULL,
    "textHash" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip" TEXT,
    "userAgent" TEXT,

    CONSTRAINT "InterviewConsent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterviewRecording" (
    "id" TEXT NOT NULL,
    "interviewId" TEXT NOT NULL,
    "status" "RecordingStatus" NOT NULL DEFAULT 'RECORDING',
    "mimeType" TEXT NOT NULL,
    "storageKind" TEXT NOT NULL,
    "chunkCount" INTEGER NOT NULL DEFAULT 0,
    "sizeBytes" INTEGER NOT NULL DEFAULT 0,
    "durationSec" INTEGER,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InterviewRecording_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecordingChunk" (
    "id" TEXT NOT NULL,
    "recordingId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "bytes" BYTEA,
    "objectKey" TEXT,
    "size" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecordingChunk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProctoringEvent" (
    "id" TEXT NOT NULL,
    "interviewId" TEXT NOT NULL,
    "type" "ProctoringEventType" NOT NULL,
    "offsetSec" INTEGER NOT NULL DEFAULT 0,
    "confidence" DOUBLE PRECISION,
    "note" TEXT,
    "snapshot" BYTEA,
    "reviewState" "ProctoringReviewState" NOT NULL DEFAULT 'OPEN',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProctoringEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InterviewConsent_interviewId_key" ON "InterviewConsent"("interviewId");

-- CreateIndex
CREATE UNIQUE INDEX "InterviewRecording_interviewId_key" ON "InterviewRecording"("interviewId");

-- CreateIndex
CREATE INDEX "InterviewRecording_expiresAt_idx" ON "InterviewRecording"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "RecordingChunk_recordingId_seq_key" ON "RecordingChunk"("recordingId", "seq");

-- CreateIndex
CREATE INDEX "ProctoringEvent_interviewId_idx" ON "ProctoringEvent"("interviewId");

-- AddForeignKey
ALTER TABLE "InterviewConsent" ADD CONSTRAINT "InterviewConsent_interviewId_fkey" FOREIGN KEY ("interviewId") REFERENCES "Interview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewRecording" ADD CONSTRAINT "InterviewRecording_interviewId_fkey" FOREIGN KEY ("interviewId") REFERENCES "Interview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecordingChunk" ADD CONSTRAINT "RecordingChunk_recordingId_fkey" FOREIGN KEY ("recordingId") REFERENCES "InterviewRecording"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProctoringEvent" ADD CONSTRAINT "ProctoringEvent_interviewId_fkey" FOREIGN KEY ("interviewId") REFERENCES "Interview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

