ALTER TABLE "Board" ADD COLUMN "linkStatsSince" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE TABLE "BoardLinkVisit" (
    "boardId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BoardLinkVisit_pkey" PRIMARY KEY ("boardId", "token", "userId"),
    CONSTRAINT "BoardLinkVisit_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BoardLinkVisit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "BoardLinkVisit_userId_idx" ON "BoardLinkVisit"("userId");

ALTER TABLE "BoardFilePage"
    ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0,
    DROP CONSTRAINT "BoardFilePage_pkey",
    ADD CONSTRAINT "BoardFilePage_pkey" PRIMARY KEY ("fileId", "revision", "page");
