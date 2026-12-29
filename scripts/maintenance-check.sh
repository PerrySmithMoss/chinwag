#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
fixture=$(mktemp -d)
api_pid=
web_pid=
cleanup() {
  code=$?
  trap - EXIT
  if [ "$code" -ne 0 ]; then
    for log in postgres api web; do
      if [ -f "$fixture/$log.log" ]; then cat "$fixture/$log.log" >&2; fi
    done
  fi
  for pid in "$web_pid" "$api_pid"; do
    if [ -n "$pid" ]; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
    fi
  done
  if [ -f "$fixture/db/postmaster.pid" ]; then
    pg_ctl -D "$fixture/db" -m immediate -w stop >/dev/null 2>&1 || true
  fi
  rm -rf "$fixture"
  exit "$code"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

api=http://127.0.0.1:5560
web=http://127.0.0.1:3000
export NEXT_PUBLIC_API_BASE_URL="$api/api" NEXT_PUBLIC_SOCKET_URL="$api" NEXT_TELEMETRY_DISABLED=1

node --test scripts/production-smoke.test.mjs scripts/verify-api-release.test.mjs
(
  cd client
  yarn install --frozen-lockfile --non-interactive
  node --test security/picomatch.test.mjs
  node security/picomatch.mjs audit yarn .
  yarn lint
  yarn build
)
(
  cd server
  yarn install --frozen-lockfile --non-interactive
  # Verify Yarn Classic applied the scoped resolution even though Prisma pins mysql2 exactly.
  node -e '
    const fromPrisma = require("node:module").createRequire(require.resolve("prisma/package.json"));
    const expected = require("./package.json").resolutions["prisma/mysql2"];
    require("node:assert/strict").equal(fromPrisma("mysql2/package.json").version, expected);
  '
  yarn audit --registry https://registry.npmjs.org
  yarn build
  yarn test
)

initdb -D "$fixture/db" -U fixture --auth=trust >/dev/null
pg_ctl -D "$fixture/db" -l "$fixture/postgres.log" -o "-h 127.0.0.1 -p 55432 -k $fixture" -w start
createdb -h 127.0.0.1 -p 55432 -U fixture fixture
export DATABASE_URL=postgresql://fixture@127.0.0.1:55432/fixture
export APP_REVISION=0000000000000000000000000000000000000001

(
  cd server
  export JWT_SECRET=fixture-signing-key-for-smoke-tests
  export CLOUDINARY_CLOUD_NAME=fixture CLOUDINARY_API_KEY=fixture CLOUDINARY_API_SECRET=fixture
  export CLIENT_URL="$web" SERVER_URL="$api" SERVER_DOMAIN=localhost NODE_ENV=production
  exec sh scripts/production-entry.sh
) >"$fixture/api.log" 2>&1 &
api_pid=$!

(
  cd client
  exec node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3000
) >"$fixture/web.log" 2>&1 &
web_pid=$!

wait_for() {
  for attempt in $(seq 1 60); do
    kill -0 "$2" 2>/dev/null || return 1
    if curl --fail --silent --noproxy '*' --max-time 2 "$1" >/dev/null; then return 0; fi
    sleep 1
  done
  echo "Timed out waiting for $1" >&2
  return 1
}
wait_for "$api/healthz" "$api_pid"
wait_for "$web/" "$web_pid"
node scripts/verify-api-release.mjs "$api" "$APP_REVISION"
export SMOKE_API_ORIGIN="$api" SMOKE_API_REVISION="$APP_REVISION"
node server/scripts/smoke-api.mjs
node server/scripts/test-account-management.mjs
node server/scripts/test-chat-security.mjs
SMOKE_WEB_ORIGIN="$web" node server/scripts/test-refresh-budget.mjs
node --test scripts/maintenance-web.test.mjs
