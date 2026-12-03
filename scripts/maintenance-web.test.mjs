import assert from 'node:assert/strict';
import test from 'node:test';

const origin = 'http://127.0.0.1:3000';
const request = (path) => fetch(new URL(path, origin), {
  redirect: 'manual',
  signal: AbortSignal.timeout(10000),
});

test('the built client links from login to a working signup form', async () => {
  const login = await request('/');
  assert.equal(login.status, 200);
  const html = await login.text();
  assert.match(html, /<title\b[^>]*>Chinwag<\/title>/);
  assert.match(html, /<a\b[^>]+href="\/sign-up"/);

  const signup = await request('/sign-up');
  assert.equal(signup.status, 200);
  assert.match(await signup.text(), /<form\b/);
});

test('the client forwards anonymous account requests to the fixture API', async () => {
  const direct = await fetch('http://127.0.0.1:5560/api/users/me', {
    signal: AbortSignal.timeout(10000),
  });
  const forwarded = await request('/api/users/me');
  assert.equal(direct.status, 403);
  assert.equal(forwarded.status, direct.status);
  assert.deepEqual(await forwarded.json(), await direct.json());
});
