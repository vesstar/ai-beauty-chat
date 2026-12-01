// Неизвестные форматы цены остаются в общем списке, но не проходят фильтр бюджета.
function startingPrice(price) {
  const normalized = price.trim().replace(/\s/g, '');
  const match = normalized.match(/^(?:от)?(\d+(?:[.,]\d{1,2})?)(?:₽|руб\.?|р\.?)?$/i);
  return match ? Number(match[1].replace(',', '.')) : NaN;
}

export function filterServices(services, search = '', underBudget = false) {
  const query = search.trim().toLocaleLowerCase('ru');
  return services.filter(service =>
    service.name.toLocaleLowerCase('ru').includes(query) &&
    (!underBudget || startingPrice(service.price) <= 2000)
  );
}
