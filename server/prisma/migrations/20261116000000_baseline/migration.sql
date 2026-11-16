CREATE TABLE "User" (
  "id" TEXT NOT NULL, "email" TEXT NOT NULL, "password" TEXT NOT NULL,
  "name" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Board" (
  "id" TEXT NOT NULL, "title" TEXT NOT NULL, "ownerId" TEXT NOT NULL,
  "inviteToken" TEXT NOT NULL, "inviteExpiresAt" TIMESTAMP(3) NOT NULL,
  "elements" TEXT NOT NULL DEFAULT '[]', "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "Board_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX "Board_inviteToken_key" ON "Board"("inviteToken");
CREATE INDEX "Board_ownerId_idx" ON "Board"("ownerId");
CREATE INDEX "Board_inviteToken_idx" ON "Board"("inviteToken");
ALTER TABLE "Board" ADD CONSTRAINT "Board_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
