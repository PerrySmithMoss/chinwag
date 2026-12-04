import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";

const api = new URL(process.env.SMOKE_API_ORIGIN);
const web = process.env.SMOKE_WEB_ORIGIN ? new URL(process.env.SMOKE_WEB_ORIGIN) : api;
assert.equal(api.hostname, "127.0.0.1");
assert.equal(web.hostname, "127.0.0.1");

function request(path, { origin = api, method = "GET", cookie, refreshToken, body } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (refreshToken) headers["x.refresh"] = refreshToken;
  if (body !== undefined) headers["content-type"] = "application/json";
  if (origin === web && web !== api) headers.origin = web.origin;

  return fetch(new URL(path, origin), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
}

async function account() {
  const username = `refresh-${randomUUID()}`;
  const email = `${username}@example.invalid`;
  const password = randomUUID();
  const registered = await request("/api/sessions/register", {
    method: "POST",
    body: {
      username,
      email,
      password,
      firstName: "Refresh",
      lastName: "Fixture",
    },
  });
  assert.equal(registered.status, 200);
  const cookies = registered.headers.getSetCookie().map((cookie) => cookie.split(";")[0]);
  const refresh = cookies.find((cookie) => cookie.startsWith("refreshToken="));
  const access = cookies.find((cookie) => cookie.startsWith("accessToken="));
  assert.ok(refresh && access);
  return { username, email, password, access, refresh, token: refresh.slice("refreshToken=".length) };
}

function explicit(user, origin = api) {
  return request("/api/sessions/refresh", { origin, method: "POST", cookie: user.refresh });
}

function implicit(user, origin = api) {
  return request("/api/users/me", { origin, cookie: user.refresh });
}

function assertLimited(response) {
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "5");
  assert.equal(response.headers.get("set-cookie"), null);
}

const [first, second] = await Promise.all([account(), account()]);

assert.equal((await request("/api/sessions/refresh", { method: "POST" })).status, 401);
const headerRefresh = await request("/api/sessions/refresh", {
  method: "POST",
  refreshToken: first.token,
});
assert.equal(headerRefresh.status, 200);
assert.equal(headerRefresh.headers.getSetCookie().length, 1);

const renewed = await implicit(first, web);
assert.equal(renewed.status, 200);
assert.equal((await renewed.json()).username, first.username);
assert.equal(renewed.headers.getSetCookie().length, 1);

const concurrent = await Promise.all(Array.from({ length: 12 }, (_, index) =>
  index % 2 === 0 ? explicit(first) : implicit(first, web),
));
assert.equal(concurrent.filter((response) => response.status === 200).length, 10);
assert.equal(concurrent.filter((response) => response.status === 429).length, 2);
concurrent.filter((response) => response.status === 429).forEach(assertLimited);
assertLimited(await explicit(first, web));
assertLimited(await implicit(first));

const signIn = await request("/API/SESSIONS/Create/", {
  method: "POST",
  cookie: first.refresh,
  body: { email: first.email, password: first.password },
});
assert.equal(signIn.status, 200, "standalone sign-in works with an exhausted refresh budget");
assert.equal(signIn.headers.getSetCookie().length, 2);

assert.equal((await explicit(second, web)).status, 200);
const withAccess = await request("/api/users/me", { cookie: first.access });
assert.equal(withAccess.status, 200);
assert.equal((await withAccess.json()).username, first.username);
assert.equal(withAccess.headers.get("set-cookie"), null);
const health = await request("/healthz", { cookie: first.refresh });
assert.equal(health.status, 200);
assert.equal(health.headers.get("set-cookie"), null);

await setTimeout(5_100);
assert.equal((await explicit(first)).status, 200);

const logout = await request("/api/sessions", { method: "DELETE", cookie: first.refresh });
assert.equal(logout.status, 200);
assert.equal(logout.headers.getSetCookie().length, 2);

console.log("Shared session refresh budget, refill, account fairness, access, logout and liveness passed");
