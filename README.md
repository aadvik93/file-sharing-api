# File Sharing API

A REST API for uploading, managing, and sharing files. It uses Express, MongoDB, and JWT authentication, with interchangeable local-disk and S3-compatible object storage.

## Features

- Email/password registration and login with bcrypt-hashed passwords and JWT access tokens.
- Private file listing, metadata, download, and soft deletion; every operation is scoped to the authenticated owner.
- Upload validation (10 MiB default maximum and MIME allowlist), per-user storage quotas, and upload/share rate limits.
- High-entropy expiring share links, optional password protection, and revocation when a file is deleted.
- Streaming upload/download paths through bounded temporary files and the selected storage adapter.
- Background cleanup of expired link records and old soft-deleted file content.
- OpenAPI 3 documentation at `/docs` and a JSON health endpoint at `/health`.
- Local and S3-compatible storage adapters.

## Requirements

- Node.js 18 or newer
- MongoDB 6 or newer

## Run locally

```sh
npm install
cp .env.example .env
```

Set `JWT_SECRET` in `.env` to a unique random value of at least 32 characters, and set `MONGODB_URI` to your MongoDB instance. Then run:

```sh
npm start
```

The service listens on port 3000 by default. Browse to `http://localhost:3000/docs`.

### Docker Compose

Create `.env` from `.env.example`, set a strong `JWT_SECRET`, then run:

```sh
docker compose up --build
```

The compose file starts MongoDB and the API, persisting database and local upload data in named volumes.

### S3-compatible storage

Set `STORAGE_DRIVER=s3` and configure `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY`. Optionally set `S3_ENDPOINT` and `S3_FORCE_PATH_STYLE=true` for compatible services such as MinIO. Use an IAM identity restricted to the configured bucket.

## API quick start

1. Register with `POST /api/auth/register` using JSON `{ "email": "you@example.com", "password": "a-long-password" }`. Passwords must contain 12–128 characters.
2. Send the returned token as `Authorization: Bearer <token>` on private endpoints.
3. Upload one multipart file using `POST /api/files` with field name `file`.
4. Create a share using `POST /api/files/{fileId}/shares` with optional `{ "expiresInHours": 24, "password": "optional-password" }`.
5. Download from the returned URL. If protected, send the password in `X-Share-Password`.

The returned share URL is a relative API path by default, preventing the request's `Host` header from influencing generated links. Set `PUBLIC_BASE_URL` to a trusted public origin (for example `https://files.example.com`) to return absolute links. The complete API schema and request/response details are available in Swagger UI at `/docs` and in [`openapi.yaml`](openapi.yaml).

## Configuration

See [`.env.example`](.env.example). Important values:

| Variable | Default | Description |
|---|---:|---|
| `MAX_FILE_SIZE_BYTES` | `10485760` | Maximum size of one upload |
| `DEFAULT_STORAGE_QUOTA_BYTES` | `104857600` | Storage quota assigned to new users |
| `MAX_SHARE_DURATION_HOURS` | `168` | Maximum lifetime allowed for share links |
| `DELETED_FILE_RETENTION_DAYS` | `7` | Delay before removed file bytes are permanently deleted |
| `CLEANUP_SCHEDULE` | `0 * * * *` | Cron schedule for cleanup |
| `STORAGE_DRIVER` | `local` | `local` or `s3` |

File types are allowlisted in `src/routes/files.js`. Adjust that list deliberately to fit the deployment's content policy.

## Development and tests

```sh
npm install
npm run lint
npm test
```

Tests use Jest, Supertest, and an ephemeral MongoDB instance. On first run, `mongodb-memory-server` may download a MongoDB binary.

## Security notes

- Use HTTPS in production; keep `JWT_SECRET` and S3 credentials outside source control.
- Configure MongoDB authentication and network restrictions for production.
- Local storage is suitable for single-instance deployment; use shared object storage for horizontally scaled instances.
- Rate limits are process-local. Use a shared rate-limit store when deploying multiple API replicas.
- The upload MIME allowlist is a content-type gate, not malware scanning or cryptographic file inspection. Add scanning appropriate to your threat model.
