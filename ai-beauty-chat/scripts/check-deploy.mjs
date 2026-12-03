import { mkdtemp, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

let directory;
let server;
try {
  directory = await mkdtemp(path.join(tmpdir(), 'lavanda-deploy-'));
  process.env.CONFIG_DIR = directory;
  process.env.VERCEL = '0';
  process.env.NODE_ENV = 'test';
  delete process.env.OPENAI_API_KEY;
  // Copy public configuration only; never read the local secrets file.
  for (const name of ['ai.json', 'business.json']) {
    await copyFile(new URL(`../config/${name}`, import.meta.url), path.join(directory, name));
  }
  const { ensureSecrets, readAiConfig, readBusinessConfig } = await import('../src/config.js');
  await ensureSecrets();
  const [, business] = await Promise.all([readAiConfig(), readBusinessConfig()]);
  const { default: app } = await import('../server.js');
  await new Promise((resolve, reject) => {
    // An OS-assigned port avoids collisions with a running local app.
    server = app.listen(0, '127.0.0.1', resolve);
    server.once('error', reject);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const route of ['/', '/api/services']) {
    const response = await fetch(base + route, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
    if (response.status !== 200) throw new Error(`${route}: expected HTTP 200, got ${response.status}`);
    if (route === '/') {
      if (!(await response.text()).includes('id="service-list"')) throw new Error('Home page does not contain the service catalog');
    } else {
      const data = await response.json();
      const expected = business.services.map(({ name, price }) => ({ name, price }));
      if (JSON.stringify(data) !== JSON.stringify({ services: expected })) throw new Error('Unexpected public catalog response');
    }
    console.log(`OK ${route}: HTTP 200`);
  }
  console.log('Deployment readiness check passed (temporary configuration, no OpenAI requests).');
} catch (error) {
  console.error(`Deployment readiness check failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    });
  }
  if (directory) await rm(directory, { recursive: true, force: true });
}
