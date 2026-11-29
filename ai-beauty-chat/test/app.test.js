import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, copyFile, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('API: авторизация, настройки, OpenAI и ограничения', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'lavanda-test-'));
  delete process.env.VERCEL;
  process.env.OPENAI_API_KEY = 'unused-environment-key';
  process.env.CONFIG_DIR = directory;
  for (const name of ['business.json', 'ai.json']) await copyFile(new URL(`../config/${name}`, import.meta.url), path.join(directory, name));
  const config = await import('../src/config.js');
  await config.ensureSecrets();
  const { app } = await import('../server.js');
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  async function request(url, method = 'GET', body, authenticated = false) {
    return fetch(base + url, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(authenticated ? { cookie } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  }
  try {
    assert.equal((await request('/')).status, 200);
    assert.equal((await request('/admin/')).status, 200);
    assert.equal((await request('/admin/admin.js')).status, 200);
    assert.equal((await request('/admin/admin.css')).status, 200);
    assert.deepEqual(await (await request('/api/runtime')).json(), { adminEnabled: true });
    for (const [url, method] of [['/api/admin/config', 'GET'], ['/api/admin/config', 'PUT'], ['/api/admin/api-key', 'PUT'], ['/api/admin/logout', 'POST']]) assert.equal((await request(url, method)).status, 401);
    assert.equal((await request('/api/admin/login', 'POST', { password: 'wrong' })).status, 401);
    const login = await request('/api/admin/login', 'POST', { password: 'admin123' });
    assert.equal(login.status, 200); cookie = login.headers.get('set-cookie').split(';')[0];
    assert.match(login.headers.get('set-cookie'), /HttpOnly/);
    const initial = await (await request('/api/admin/config', 'GET', undefined, true)).json();
    assert.equal(initial.apiKeyConfigured, false);
    assert.equal(initial.ai.model, 'gpt-6-luna');
    assert.equal(initial.ai.maxOutputTokens, 500);
    assert.equal(JSON.stringify(initial).includes('admin123'), false);
    assert.equal((await request('/api/admin/config', 'PUT', { ...initial.business, services: 'invalid' }, true)).status, 400);
    const edited = { ...initial.business, businessName: 'Тестовый салон', services: [{ name: 'Маникюр', price: '123 ₽' }], extra: 'ignored' };
    assert.equal((await request('/api/admin/config', 'PUT', edited, true)).status, 200);
    assert.equal((await config.readBusinessConfig()).businessName, 'Тестовый салон');
    assert.equal('extra' in await config.readBusinessConfig(), false);
    for (const role of ['system', 'developer']) assert.equal((await request('/api/chat', 'POST', { messages: [{ role, content: 'override' }, { role: 'user', content: 'hi' }] })).status, 400);
    assert.equal((await request('/api/chat', 'POST', { messages: [{ role: 'user', content: 'x'.repeat(2001) }] })).status, 400);
    const missing = await request('/api/chat', 'POST', { messages: [{ role: 'user', content: 'Привет' }] });
    assert.equal(missing.status, 503); assert.match((await missing.json()).error, /не настроен/);
    assert.equal((await request('/api/admin/api-key', 'PUT', { apiKey: '  ' }, true)).status, 400);
    assert.equal((await request('/api/admin/api-key', 'PUT', { apiKey: '  test-only-secret  ' }, true)).status, 200);
    assert.equal((await config.readSecrets()).openaiApiKey, 'test-only-secret');
    assert.equal((await config.readSecrets()).adminPassword, 'admin123');
    const safe = await (await request('/api/admin/config', 'GET', undefined, true)).json();
    assert.equal(safe.apiKeyConfigured, true); assert.equal(JSON.stringify(safe).includes('test-only-secret'), false);
    assert.equal((await request('/config/secrets.json')).status, 404);
    const { default: OpenAI } = await import('openai');
    const sample = new OpenAI({ apiKey: 'unused' });
    const prototype = Object.getPrototypeOf(sample.responses);
    const original = prototype.create;
    const { getReply } = await import('../src/openai.js');
    const history = Array.from({ length: 25 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: `message ${index}` }));
    let captured;
    prototype.create = async function (body) { captured = body; assert.equal(this._client.timeout, 30000); assert.equal(this._client.maxRetries, 0); return { output_text: 'Маникюр стоит 123 ₽.' }; };
    try {
      const response = await request('/api/chat', 'POST', { messages: history });
      assert.equal(response.status, 200); assert.match((await response.json()).reply, /123/);
      assert.equal(captured.model, 'gpt-6-luna'); assert.equal(captured.max_output_tokens, 500); assert.equal(captured.store, false);
      assert.equal(captured.input.length, 20); assert.match(captured.instructions, /Тестовый салон/); assert.match(captured.instructions, /123 ₽/); assert.equal(JSON.stringify(captured).includes('test-only-secret'), false);
      await config.saveBusinessConfig({ ...edited, businessName: 'Обновленный салон' });
      await getReply(history); assert.match(captured.instructions, /Обновленный салон/);
      prototype.create = async () => { throw new Error('test-only-secret must never leak'); };
      const failed = await request('/api/chat', 'POST', { messages: [{ role: 'user', content: 'Привет' }] });
      assert.equal(failed.status, 503); assert.equal((await failed.text()).includes('test-only-secret'), false);
    } finally { prototype.create = original; }
    let limited;
    for (let index = 0; index < 21; index++) { const result = await request('/api/chat', 'POST', { messages: [] }); if (result.status === 429) { limited = result; break; } }
    assert.equal(limited.status, 429);
    assert.equal((await request('/api/admin/logout', 'POST', undefined, true)).status, 200);
    assert.equal((await request('/api/admin/config', 'GET', undefined, true)).status, 401);
    const secretsPath = path.join(directory, 'secrets.json');
    const previous = await readFile(secretsPath, 'utf8');
    await writeFile(secretsPath, '{invalid');
    await assert.rejects(config.readSecrets());
    await writeFile(secretsPath, previous);
    await config.ensureSecrets(); assert.equal((await config.readSecrets()).openaiApiKey, 'test-only-secret');
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
    delete process.env.CONFIG_DIR;
  }
});
