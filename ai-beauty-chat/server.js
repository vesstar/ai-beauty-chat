import express from 'express';
import session from 'express-session';
import { rateLimit } from 'express-rate-limit';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ensureSecrets, readBusinessConfig, saveBusinessConfig, readAiConfig, readSecrets, saveApiKey } from './src/config.js';
import { getReply } from './src/openai.js';
import { isVercel } from './src/runtime.js';
import { passwordMatches, requireAdmin } from './src/auth.js';
import { validateMessages, validateBusiness } from './src/validation.js';

export const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Content-Security-Policy', "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
  next();
});
app.get('/api/services', async (req, res) => {
  const business = await readBusinessConfig();
  res.json({ services: business.services.map(({ name, price }) => ({ name, price })) });
});
app.get('/api/runtime', (req, res) => res.json({ adminEnabled: !isVercel }));
if (isVercel) {
  app.use(['/admin', '/api/admin', '/public/admin'], (req, res) => res.status(404).json({ error: 'Страница не найдена.' }));
}
app.use(express.json({ limit: '512kb' }));
if (!isVercel) {
  app.use(session({
    name: 'lavanda.sid', secret: process.env.SESSION_SECRET || randomBytes(32).toString('hex'),
    resave: false, saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: 8 * 60 * 60 * 1000 }
  }));
  app.use('/api/admin', (req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method) && req.get('origin')) {
      try { if (new URL(req.get('origin')).host !== req.get('host')) return res.status(403).json({ error: 'Недопустимый источник запроса.' }); }
      catch { return res.status(403).json({ error: 'Недопустимый источник запроса.' }); }
    }
    next();
  });
}
const chatLimit = rateLimit({ windowMs: 60000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Слишком много сообщений. Подождите минуту.' } });
app.post('/api/chat', chatLimit, async (req, res) => {
  const messages = validateMessages(req.body?.messages);
  if (!messages) return res.status(400).json({ error: 'Некорректная история. Допустимы роли user и assistant; сообщение пользователя — до 2000 символов.' });
  try { res.json({ reply: await getReply(messages) }); }
  catch (error) {
    // Объект ошибки SDK может содержать чувствительные данные.
    console.error('Не удалось получить ответ AI.');
    res.status(503).json({ error: error.code === 'KEY_MISSING' ? 'AI пока не настроен. Обратитесь к администратору.' : 'Сейчас не удалось получить ответ. Попробуйте еще раз.' });
  }
});
if (!isVercel) {
  const loginLimit = rateLimit({ windowMs: 60000, limit: 10, message: { error: 'Слишком много попыток входа. Подождите минуту.' } });
  app.post('/api/admin/login', loginLimit, async (req, res, next) => {
    try {
      if (!passwordMatches(req.body?.password, (await readSecrets()).adminPassword)) return res.status(401).json({ error: 'Неверный пароль.' });
      req.session.regenerate(error => {
        if (error) return next(error);
        req.session.isAdmin = true;
        req.session.save(error => error ? next(error) : res.json({ ok: true }));
      });
    } catch (error) { next(error); }
  });
  app.use('/api/admin', requireAdmin);
  app.post('/api/admin/logout', (req, res, next) => req.session.destroy(error => {
    if (error) return next(error);
    res.clearCookie('lavanda.sid');
    res.json({ ok: true });
  }));
  app.get('/api/admin/config', async (req, res) => {
    const [business, secrets, ai] = await Promise.all([readBusinessConfig(), readSecrets(), readAiConfig()]);
    res.json({ business, apiKeyConfigured: Boolean(secrets.openaiApiKey), ai });
  });
  app.put('/api/admin/config', async (req, res) => {
    const business = validateBusiness(req.body);
    if (!business) return res.status(400).json({ error: 'Проверьте поля салона, услуги и системный промпт.' });
    await saveBusinessConfig(business);
    res.json({ ok: true });
  });
  app.put('/api/admin/api-key', async (req, res) => {
    const key = req.body?.apiKey;
    if (typeof key !== 'string' || !key.trim() || key.length > 1000) return res.status(400).json({ error: 'Введите непустой API-ключ.' });
    await saveApiKey(key.trim());
    res.json({ ok: true, apiKeyConfigured: true });
  });
  app.use('/admin', express.static(fileURLToPath(new URL('./admin/', import.meta.url))));
}
app.use(express.static(fileURLToPath(new URL('./public/', import.meta.url))));
app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint не найден.' }));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error.type === 'entity.too.large' ? 413 : error.type === 'entity.parse.failed' ? 400 : 500;
  console.error('Ошибка обработки запроса.');
  res.status(status).json({ error: status === 413 ? 'Слишком большой запрос.' : status === 400 ? 'Некорректный JSON.' : 'Не удалось выполнить запрос.' });
});
const PORT = process.env.PORT || 3000;
export default app;
if (!isVercel && process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await ensureSecrets();
    await Promise.all([readBusinessConfig(), readAiConfig()]);
    app.listen(PORT, () => console.log(`Beauty Studio: http://localhost:${PORT}`));
  } catch { console.error('Не удалось запустить сервер: проверьте конфигурацию.'); process.exitCode = 1; }
}
