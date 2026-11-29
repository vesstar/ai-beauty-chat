const loginSection = document.querySelector('#login-section');
const dashboard = document.querySelector('#dashboard');
const logout = document.querySelector('#logout');
const notice = document.querySelector('#notice');
const businessForm = document.querySelector('#business-form');
const services = document.querySelector('#services');
function notify(text, error = false) { notice.textContent = text; notice.className = error ? 'error' : ''; }
function showLogin() { loginSection.hidden = false; dashboard.hidden = true; logout.hidden = true; businessForm.reset(); services.replaceChildren(); document.querySelector('#api-key').value = ''; }
async function api(url, method = 'GET', body) {
  const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await response.json();
  if (!response.ok) { if (response.status === 401) showLogin(); throw new Error(data.error || 'Не удалось выполнить запрос.'); }
  return data;
}
function addService(service = { name: '', price: '' }) {
  if (services.children.length >= 100) { notify('Можно добавить не более 100 услуг.', true); return; }
  const row = document.createElement('div'); row.className = 'service-row';
  for (const [field, title, limit] of [['name', 'Название услуги', 200], ['price', 'Цена', 100]]) {
    const label = document.createElement('label'); label.textContent = title;
    const input = document.createElement('input'); input.value = service[field]; input.dataset.field = field; input.maxLength = limit; input.required = true;
    label.append(input); row.append(label);
  }
  const button = document.createElement('button'); button.type = 'button'; button.className = 'remove'; button.textContent = '×'; button.setAttribute('aria-label', 'Удалить услугу'); button.addEventListener('click', () => row.remove()); row.append(button); services.append(row);
}
async function load() {
  const data = await api('/api/admin/config');
  for (const field of ['businessName', 'description', 'address', 'phone', 'workingHours', 'systemPrompt']) businessForm.elements[field].value = data.business[field];
  services.replaceChildren(); data.business.services.forEach(addService);
  document.querySelector('#key-status').textContent = data.apiKeyConfigured ? 'API-ключ сохранен' : 'API-ключ не настроен';
  document.querySelector('#model').textContent = data.ai.model;
  document.querySelector('#tokens').textContent = `${data.ai.maxOutputTokens} токенов`;
  loginSection.hidden = true; dashboard.hidden = false; logout.hidden = false;
}
async function busyForm(form, action) {
  const button = form.querySelector('button[type="submit"]'); button.disabled = true;
  try { await action(); } catch (error) { notify(error.message, true); } finally { button.disabled = false; }
}
document.querySelector('#login-form').addEventListener('submit', event => {
  event.preventDefault(); busyForm(event.currentTarget, async () => {
    await api('/api/admin/login', 'POST', { password: document.querySelector('#password').value });
    document.querySelector('#password').value = ''; await load(); notify('');
  });
});
logout.addEventListener('click', async () => { logout.disabled = true; try { await api('/api/admin/logout', 'POST'); showLogin(); notify('Вы вышли из административной панели.'); } catch (error) { notify(error.message, true); } finally { logout.disabled = false; } });
document.querySelector('#add-service').addEventListener('click', () => addService());
businessForm.addEventListener('submit', event => {
  event.preventDefault(); busyForm(businessForm, async () => {
    const business = Object.fromEntries(new FormData(businessForm));
    business.services = [...services.children].map(row => ({ name: row.querySelector('[data-field="name"]').value, price: row.querySelector('[data-field="price"]').value }));
    try { await api('/api/admin/config', 'PUT', business); notify('Настройки сохранены'); }
    catch (error) { notify(`Не удалось сохранить настройки. ${error.message}`, true); }
  });
});
document.querySelector('#key-form').addEventListener('submit', event => {
  event.preventDefault(); busyForm(event.currentTarget, async () => {
    const input = document.querySelector('#api-key');
    await api('/api/admin/api-key', 'PUT', { apiKey: input.value }); input.value = '';
    document.querySelector('#key-status').textContent = 'API-ключ сохранен'; notify('API-ключ сохранен');
  });
});
load().catch(error => { if (dashboard.hidden) showLogin(); if (!error.message.includes('Необходим вход')) notify(error.message, true); });
