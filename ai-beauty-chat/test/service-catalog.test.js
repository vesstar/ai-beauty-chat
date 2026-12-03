import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import OpenAI from 'openai';
import { filterServices } from '../public/catalog-filter.js';

const services = [
  { name: 'Женская стрижка', price: '2 000 ₽' },
  { name: 'Мужская стрижка', price: '1 200 ₽' },
  { name: 'Маникюр', price: '1 500 ₽' },
  { name: 'Маникюр с гель-лаком', price: '2 200 ₽' },
  { name: 'Укладка волос', price: 'от 1\u00a0800 ₽' },
  { name: 'Окрашивание', price: 'от 4 500 ₽' },
  { name: 'Укладка вечерняя', price: 'от 2\u202f000 ₽' }
];
test('Catalog: all services, search, inclusive budget, starting prices and combined filters', () => {
  assert.deepEqual(filterServices(services), services);
  assert.deepEqual(filterServices(services, '  МАНИКЮР  '), services.slice(2, 4));
  assert.deepEqual(filterServices(services, '', true), [services[0], services[1], services[2], services[4], services[6]]);
  assert.deepEqual(filterServices(services, 'маникюр', true), [services[2]]);
  assert.deepEqual(filterServices(services, 'укладка', true), [services[4], services[6]]);
  assert.equal(filterServices(services, 'укладка', true)[0].price, services[4].price);
  assert.deepEqual(filterServices(services, 'окрашивание', true), []);
  assert.deepEqual(filterServices(services, 'несуществующая услуга'), []);
  assert.deepEqual(filterServices(services, 'маникюр', false), services.slice(2, 4));
});
test('Public catalog: only names and prices, current config, no OpenAI calls', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'lavanda-catalog-'));
  process.env.VERCEL = '1';
  process.env.CONFIG_DIR = directory;
  delete process.env.OPENAI_API_KEY;
  const configPath = path.join(directory, 'business.json');
  await writeFile(configPath, JSON.stringify({ systemPrompt: 'private-test-instruction', services: services.map(service => ({ ...service, internalNote: 'private' })) }));
  const prototype = Object.getPrototypeOf(new OpenAI({ apiKey: 'unused' }).responses);
  const original = prototype.create;
  let calls = 0;
  prototype.create = async () => { calls++; throw new Error('OpenAI must not be used by the catalog'); };
  const { app } = await import('../server.js');
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/services`;
  try {
    const response = await fetch(url);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { services });
    await writeFile(configPath, JSON.stringify({ services: [services[0]] }));
    assert.deepEqual(await (await fetch(url)).json(), { services: [services[0]] });
    assert.equal(calls, 0);
  } finally {
    prototype.create = original;
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
    delete process.env.VERCEL;
    delete process.env.CONFIG_DIR;
  }
});
