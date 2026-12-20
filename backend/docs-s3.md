## Object storage (S3)

Bun's native `S3Client` (no aws-sdk). Helper: `src/utils/storage.ts` (`storage.put/exists/delete/get/publicUrl/newKey`, `storage.configured`).
Without credentials the app still boots; callers map `StorageNotConfiguredError` to `503 {"error":"STORAGE_NOT_CONFIGURED"}` (`storageUnavailable()` / `storageErrorResponse(e)`).

Env (see `.env.example`): `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET_NAME`, `S3_ENDPOINT`, `S3_REGION` (default `auto`), `S3_VIRTUAL_HOSTING` (`true`/`false`), `S3_PUBLIC_URL` (public base URL / CDN).

### Bucket public-read policy (GetObject only)
```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Sid": "PublicReadObjects",
    "Effect": "Allow",
    "Principal": "*",
    "Action": ["s3:GetObject"],
    "Resource": "arn:aws:s3:::YOUR_BUCKET/*"
  }]
}
```
No `s3:ListBucket`, no write actions. Object keys are random UUIDs, so they are unguessable. (On Cloudflare R2 enable the public `r2.dev` URL or a custom domain instead and set `S3_PUBLIC_URL`.)

### CORS (so the browser can load media from the bucket)
```json
[{
  "AllowedOrigins": ["https://play.example.com"],
  "AllowedMethods": ["GET", "HEAD"],
  "AllowedHeaders": ["*"],
  "MaxAgeSeconds": 3600
}]
```
Uploads go through the backend, so the browser needs no PUT access.

### Checks
- `bun scripts/s3-check.ts` — live round-trip on the configured bucket (put, get via client and public URL, exists, delete); prints OK/FAIL, never secrets.
- `bun scripts/s3-e2e.ts` — offline test against an in-process S3 stub (no credentials or DB).
