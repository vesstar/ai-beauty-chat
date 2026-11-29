import { readFile, writeFile, rename, mkdir, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { isVercel } from './runtime.js';

const directory = process.env.CONFIG_DIR || fileURLToPath(new URL('../config/', import.meta.url));
async function readJson(name) {
  try { return JSON.parse(await readFile(path.join(directory, name), 'utf8')); }
  catch (error) {
    console.error(`Ошибка чтения ${name}`);
    throw error;
  }
}
async function writeJson(name, value) {
  if (isVercel) throw new Error('Настройки Vercel доступны только для чтения.');
  const temporary = path.join(directory, `${name}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    await rename(temporary, path.join(directory, name));
  } catch (error) {
    await unlink(temporary).catch(() => {});
    console.error(`Ошибка записи ${name}`);
    throw error;
  }
}
export async function ensureSecrets() {
  if (isVercel) return;
  await mkdir(directory, { recursive: true });
  try {
    await writeFile(path.join(directory, 'secrets.json'), JSON.stringify({ openaiApiKey: '', adminPassword: 'admin123' }, null, 2), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  } catch (error) { if (error.code !== 'EEXIST') throw error; }
  const secrets = await readSecrets();
  if (typeof secrets.openaiApiKey !== 'string' || typeof secrets.adminPassword !== 'string' || !secrets.adminPassword) throw new Error('Некорректный secrets.json');
}
export const readBusinessConfig = () => readJson('business.json');
export const saveBusinessConfig = value => writeJson('business.json', value);
export const readAiConfig = () => readJson('ai.json');
export function readSecrets() {
  if (isVercel) throw new Error('Локальные секреты недоступны на Vercel.');
  return readJson('secrets.json');
}
// Сериализация не дает параллельным сохранениям перезаписать изменения.
let secretWrite = Promise.resolve();
export function saveApiKey(apiKey) {
  secretWrite = secretWrite.catch(() => {}).then(async () => {
    const secrets = await readSecrets();
    await writeJson('secrets.json', { ...secrets, openaiApiKey: apiKey });
  });
  return secretWrite;
}
