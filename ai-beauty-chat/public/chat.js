const storageKey = 'lavanda.messages';
fetch('/api/runtime')
  .then(response => response.ok ? response.json() : null)
  .then(settings => { if (settings?.adminEnabled === true) document.querySelector('.admin-link').hidden = false; })
  .catch(() => {});
const greeting = { role: 'assistant', content: 'Здравствуйте! Я виртуальный помощник Beauty Studio «Лаванда». Чем могу помочь?' };
const list = document.querySelector('#messages');
const input = document.querySelector('#message');
const send = document.querySelector('#send');
const reset = document.querySelector('#reset');
const errorBox = document.querySelector('#error');
let busy = false;
let messages = [greeting];
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (Array.isArray(saved) && saved.length && saved.every(item => item && ['assistant', 'user'].includes(item.role) && typeof item.content === 'string' && item.content.length <= (item.role === 'user' ? 2000 : 10000))) messages = saved.slice(-100);
} catch { /* Чат доступен и при отключенном localStorage. */ }
function persist() { try { localStorage.setItem(storageKey, JSON.stringify(messages)); } catch { errorBox.textContent = 'Браузер не позволяет сохранить историю. Диалог доступен до обновления страницы.'; } }
function addMessage(message, pending = false) {
  const article = document.createElement('article');
  article.className = `message ${message.role}${pending ? ' pending' : ''}`;
  const label = document.createElement('div');
  label.className = 'label'; label.textContent = message.role === 'user' ? 'ВЫ' : 'ЛАВАНДА · ПОМОЩНИК';
  const bubble = document.createElement('div'); bubble.className = 'bubble'; bubble.textContent = message.content;
  article.append(label, bubble); list.append(article); list.scrollTop = list.scrollHeight;
  return article;
}
function render() { list.replaceChildren(); messages.forEach(message => addMessage(message)); }
document.querySelector('#chat-form').addEventListener('submit', async event => {
  event.preventDefault();
  const content = input.value.trim();
  if (busy || !content) return;
  if (content.length > 2000) { errorBox.textContent = 'Сообщение должно содержать не более 2000 символов.'; return; }
  busy = true; send.disabled = true; reset.disabled = true; input.readOnly = true; errorBox.textContent = '';
  const userMessage = { role: 'user', content };
  const requestHistory = [...messages, userMessage].slice(-20);
  messages.push(userMessage); messages = messages.slice(-100); addMessage(userMessage); persist(); input.value = '';
  const pending = addMessage({ role: 'assistant', content: 'Готовлю ответ…' }, true);
  try {
    const response = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: requestHistory }), signal: AbortSignal.timeout(35000) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Не удалось получить ответ AI.');
    const reply = { role: 'assistant', content: data.reply }; messages.push(reply); pending.remove(); addMessage(reply); persist();
  } catch (error) { pending.remove(); errorBox.textContent = error.name === 'TimeoutError' ? 'Время ожидания истекло. Попробуйте еще раз.' : error.message; input.value = content; }
  finally { busy = false; send.disabled = false; reset.disabled = false; input.readOnly = false; input.focus(); }
});
input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); document.querySelector('#chat-form').requestSubmit(); } });
reset.addEventListener('click', () => { if (busy) return; messages = [greeting]; try { localStorage.removeItem(storageKey); } catch {} errorBox.textContent = ''; input.value = ''; render(); input.focus(); });
render();
