ALTER TABLE "User"
  ADD COLUMN "maxUploadMiB" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN "totalUploadMiB" INTEGER,
  ADD COLUMN "uploadsEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "boardsEnabled" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "BoardFile" ADD COLUMN "uploadedBy" TEXT, ADD COLUMN "byteSize" INTEGER NOT NULL DEFAULT 0;
UPDATE "BoardFile" AS f SET "uploadedBy" = b."ownerId", "byteSize" = octet_length(f."content")
  FROM "Board" AS b WHERE b."id" = f."boardId";
ALTER TABLE "BoardFile" ALTER COLUMN "uploadedBy" SET NOT NULL;
CREATE INDEX "BoardFile_uploadedBy_idx" ON "BoardFile" ("uploadedBy");

CREATE TABLE "BoardInlineUpload" (
  "boardId" TEXT NOT NULL,
  "digest" TEXT NOT NULL,
  "uploadedBy" TEXT NOT NULL,
  "byteSize" INTEGER NOT NULL,
  CONSTRAINT "BoardInlineUpload_pkey" PRIMARY KEY ("boardId", "digest"),
  CONSTRAINT "BoardInlineUpload_boardId_fkey" FOREIGN KEY ("boardId")
    REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "BoardInlineUpload_uploadedBy_idx" ON "BoardInlineUpload" ("uploadedBy");


-- Old boards store inline images in their element snapshots. Ignore malformed
-- legacy snapshots and account for each copy of an image once per board.
CREATE FUNCTION pg_temp.vinee_elements(snapshot TEXT)
RETURNS JSONB LANGUAGE plpgsql AS $$
BEGIN
  IF jsonb_typeof(snapshot::jsonb) = 'array' THEN RETURN snapshot::jsonb; END IF;
  RETURN '[]'::jsonb;
EXCEPTION WHEN invalid_text_representation THEN
  RETURN '[]'::jsonb;
END;
$$;

WITH image_payloads AS (
  SELECT b."id" AS board_id, COALESCE(u."id", b."ownerId") AS uploader,
         substring(e.value->>'imageUrl' from '\Adata:image/(?:png|jpeg|webp|gif);base64,(.*)\Z') AS encoded,
         e.ordinality AS ordering
  FROM "Board" b
  CROSS JOIN LATERAL jsonb_array_elements(pg_temp.vinee_elements(b."elements")) WITH ORDINALITY AS e(value, ordinality)
  LEFT JOIN "User" u ON u."id" = e.value->>'createdBy'
  WHERE e.value->>'type' = 'image'
), body AS (
  SELECT board_id, uploader, ordering, decode(encoded, 'base64') AS bytes
  FROM image_payloads WHERE encoded ~ '^[A-Za-z0-9+/]+={0,2}$' AND length(encoded) % 4 = 0
), unique_images AS (
  SELECT board_id, uploader, ordering, encode(sha256(bytes), 'hex') AS digest, octet_length(bytes) AS byte_size
  FROM body
)
INSERT INTO "BoardInlineUpload" ("boardId", "digest", "uploadedBy", "byteSize")
SELECT DISTINCT ON (board_id,digest) board_id, digest, uploader, byte_size
FROM unique_images ORDER BY board_id,digest,ordering;
