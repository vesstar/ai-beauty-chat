import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, copyFile, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import OpenAI from 'openai';

test('Vercel: environment credential, JSON settings, disabled admin and no writes', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'lavanda-vercel-'));
  process.env.VERCEL = '1';
  process.env.CONFIG_DIR = directory;
  delete process.env.OPENAI_API_KEY;
  for (const name of ['business.json', 'ai.json']) await copyFile(new URL(`../config/${name}`, import.meta.url), path.join(directory, name));
  const before = {};
  for (const name of await readdir(directory)) before[name] = await readFile(path.join(directory, name), 'utf8');
  const config = await import('../src/config.js');
  const { default: app } = await import('../server.js');
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const prototype = Object.getPrototypeOf(new OpenAI({ apiKey: 'unused' }).responses);
  const original = prototype.create;
  const request = (url, method = 'GET', body) => fetch(base + url, {
    method, headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  try {
    // No real SDK request can escape from these tests.
    prototype.create = async function (body) {
      assert.equal(this._client.apiKey, 'vercel-test-credential');
      const ai = await config.readAiConfig();
      const business = await config.readBusinessConfig();
      assert.equal(body.model, ai.model);
      assert.equal(body.max_output_tokens, ai.maxOutputTokens);
      assert.ok(body.instructions.includes(business.businessName));
      assert.equal(body.instructions.includes('vercel-test-credential'), false);
      assert.equal(body.store, false);
      return { output_text: 'Тестовый ответ' };
    };
    const home = await request('/');
    assert.equal(home.status, 200);
    assert.match(await home.text(), /class="admin-link"[^>]*hidden/);
    assert.equal(home.headers.get('set-cookie'), null);
    assert.equal((await request('/chat.js')).status, 200);
    assert.deepEqual(await (await request('/api/runtime')).json(), { adminEnabled: false });
    for (const url of ['/admin', '/admin/', '/admin/index.html', '/admin/admin.js', '/admin/admin.css', '/public/admin/index.html']) {
      assert.equal((await request(url)).status, 404, url);
    }
    for (const [url, method] of [['/api/admin/login', 'POST'], ['/api/admin/logout', 'POST'], ['/api/admin/config', 'GET'], ['/api/admin/config', 'PUT'], ['/api/admin/api-key', 'PUT']]) {
      assert.equal((await request(url, method, method === 'GET' ? undefined : {})).status, 404, url);
    }
    const payload = { messages: [{ role: 'user', content: 'Когда вы работаете?' }] };
    const missing = await request('/api/chat', 'POST', payload);
    assert.equal(missing.status, 503);
    assert.match((await missing.json()).error, /не настроен/);
    process.env.OPENAI_API_KEY = '  vercel-test-credential  ';
    const success = await request('/api/chat', 'POST', payload);
    assert.equal(success.status, 200);
    assert.deepEqual(await success.json(), { reply: 'Тестовый ответ' });
    prototype.create = async () => { throw new Error('vercel-test-credential'); };
    const failed = await request('/api/chat', 'POST', payload);
    assert.equal(failed.status, 503);
    assert.equal((await failed.text()).includes('vercel-test-credential'), false);
    await config.ensureSecrets();
    assert.throws(() => config.readSecrets());
    await assert.rejects(config.saveBusinessConfig({}));
    await assert.rejects(config.saveApiKey('unused'));
    assert.deepEqual((await readdir(directory)).sort(), ['ai.json', 'business.json']);
    for (const [name, content] of Object.entries(before)) assert.equal(await readFile(path.join(directory, name), 'utf8'), content);
    // Even a CDN serving every file in public cannot expose admin assets.
    const publicFiles = await readdir(new URL('../public/', import.meta.url));
    assert.equal(publicFiles.includes('admin'), false);
    assert.ok((await readFile(new URL('../.vercelignore', import.meta.url), 'utf8')).includes('admin/'));
    const deployment = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
    assert.equal(deployment.framework, 'express');
    assert.equal(deployment.functions['server.js'].includeFiles, 'config/{ai,business}.json');
  } finally {
    prototype.create = original;
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
    delete process.env.VERCEL;
    delete process.env.OPENAI_API_KEY;
    delete process.env.CONFIG_DIR;
  }
});
