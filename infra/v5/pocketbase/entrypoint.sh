#!/bin/sh
set -e
cd /pb
# Apply migrations, then make sure the local superuser exists.
./pocketbase migrate up --dir=/pb/pb_data --migrationsDir=/pb/pb_migrations
./pocketbase superuser upsert "${PB_ADMIN_EMAIL:-admin@councilgpt.local}" "${PB_ADMIN_PASSWORD:-councilgpt-local-admin}" --dir=/pb/pb_data
exec ./pocketbase serve --http=0.0.0.0:8090 --dir=/pb/pb_data --migrationsDir=/pb/pb_migrations --hooksDir=/pb/pb_hooks
