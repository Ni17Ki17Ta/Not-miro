ALTER TABLE "User" ADD COLUMN "blockedAt" TIMESTAMP(3), ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;
CREATE TABLE "Presence" (
  "userId" TEXT NOT NULL, "tabId" TEXT NOT NULL, "lastActive" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Presence_pkey" PRIMARY KEY ("userId", "tabId")
);
CREATE INDEX "Presence_lastActive_idx" ON "Presence"("lastActive");
ALTER TABLE "Presence" ADD CONSTRAINT "Presence_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "Visitor" (
  "id" TEXT NOT NULL, "firstSeen" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeen" TIMESTAMP(3) NOT NULL, "lastVisitAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Visitor_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Visitor_lastSeen_idx" ON "Visitor"("lastSeen");
CREATE TABLE "AnalyticsDay" (
  "date" DATE NOT NULL, "visits" INTEGER NOT NULL DEFAULT 0,
  "newVisitors" INTEGER NOT NULL DEFAULT 0, "registrations" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "AnalyticsDay_pkey" PRIMARY KEY ("date")
);
CREATE TABLE "AnalyticsState" (
  "id" TEXT NOT NULL, "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AnalyticsState_pkey" PRIMARY KEY ("id")
);
INSERT INTO "AnalyticsState" ("id") VALUES ('global');
