ALTER TABLE "Board" ADD COLUMN "publicRole" TEXT,
ADD COLUMN "permissions" JSONB, ADD COLUMN "collaboration" JSONB, ADD COLUMN "coverFrameId" TEXT;
CREATE TABLE "BoardMember" (
 "boardId" TEXT NOT NULL REFERENCES "Board"("id") ON DELETE CASCADE,
 "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
 "role" TEXT NOT NULL CHECK ("role" IN ('editor','commenter','viewer')),
 PRIMARY KEY ("boardId","userId")
);
CREATE INDEX "BoardMember_userId_idx" ON "BoardMember"("userId");
CREATE TABLE "BoardFile" (
 "id" TEXT PRIMARY KEY, "boardId" TEXT NOT NULL REFERENCES "Board"("id") ON DELETE CASCADE,
 "name" TEXT NOT NULL, "mime" TEXT NOT NULL, "content" BYTEA NOT NULL
);
CREATE INDEX "BoardFile_boardId_idx" ON "BoardFile"("boardId");
CREATE TABLE "BoardFilePage" (
 "fileId" TEXT NOT NULL REFERENCES "BoardFile"("id") ON DELETE CASCADE,
 "page" INTEGER NOT NULL, "content" BYTEA NOT NULL,
 PRIMARY KEY ("fileId","page")
);
