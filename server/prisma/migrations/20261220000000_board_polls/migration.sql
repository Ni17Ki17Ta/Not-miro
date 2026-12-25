CREATE TABLE "BoardPoll" (
  "id" TEXT PRIMARY KEY,
  "boardId" TEXT NOT NULL REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "creatorId" TEXT REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "question" TEXT NOT NULL,
  "options" JSONB NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endedAt" TIMESTAMP(3)
);

CREATE INDEX "BoardPoll_boardId_startedAt_idx" ON "BoardPoll"("boardId", "startedAt");
CREATE UNIQUE INDEX "BoardPoll_one_active_per_board" ON "BoardPoll"("boardId") WHERE "endedAt" IS NULL;

CREATE TABLE "BoardVote" (
  "pollId" TEXT NOT NULL REFERENCES "BoardPoll"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "optionId" TEXT NOT NULL,
  PRIMARY KEY ("pollId", "userId")
);

CREATE INDEX "BoardVote_userId_idx" ON "BoardVote"("userId");
