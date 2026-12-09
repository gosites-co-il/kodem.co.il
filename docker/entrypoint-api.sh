#!/bin/sh
set -e

# Migrations run in one of two ways:
#   /entrypoint.sh migrate   apply pending migrations once and exit (the Azure deploy
#                            runs this as the kodem-migrate Container Apps Job, before
#                            any new api revision rolls out)
#   /entrypoint.sh           start the api; migrate first unless MIGRATE_ON_START is
#                            false/0. The default (true) keeps docker-compose working;
#                            Azure sets it to false so replicas never migrate.

migrate() {
  if [ ! -d "./prisma" ]; then
    echo "entrypoint: ./prisma is missing, cannot run migrations" >&2
    return 1
  fi
  npx prisma migrate deploy --schema=./prisma/schema.prisma
}

if [ "${1:-}" = "migrate" ]; then
  migrate
  exit 0
fi

case "${MIGRATE_ON_START:-true}" in
  false | 0 | no)
    echo "entrypoint: MIGRATE_ON_START=${MIGRATE_ON_START}, skipping migrations"
    ;;
  *)
    migrate
    ;;
esac

exec node main.js
