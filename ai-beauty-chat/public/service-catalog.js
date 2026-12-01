import { filterServices } from './catalog-filter.js';

const search = document.querySelector('#service-search');
const budget = document.querySelector('#service-budget');
const list = document.querySelector('#service-list');
const status = document.querySelector('#catalog-status');
let services = [];
let loaded = false;
function render() {
  if (!loaded) return;
  const results = filterServices(services, search.value, budget.checked);
  list.replaceChildren();
  for (const service of results) {
    const item = document.createElement('li');
    const name = document.createElement('span');
    const price = document.createElement('strong');
    name.textContent = service.name;
    price.textContent = service.price;
    item.append(name, price);
    list.append(item);
  }
  status.textContent = results.length ? '' : 'Услуги не найдены';
}
search.addEventListener('input', render);
budget.addEventListener('change', render);
fetch('/api/services')
  .then(async response => {
    if (!response.ok) throw new Error('Catalog unavailable');
    const data = await response.json();
    services = data.services;
    loaded = true;
    render();
  })
  .catch(() => { status.textContent = 'Не удалось загрузить услуги. Обновите страницу.'; });
