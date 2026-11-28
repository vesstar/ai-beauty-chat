export function buildPrompt(business) {
  return `${business.systemPrompt}\n\nИНФОРМАЦИЯ О САЛОНЕ\n\nНазвание:\n${business.businessName}\n\nОписание:\n${business.description}\n\nАдрес:\n${business.address}\n\nТелефон:\n${business.phone}\n\nРежим работы:\n${business.workingHours}\n\nУСЛУГИ И ЦЕНЫ\n\n${business.services.map(service => `${service.name} — ${service.price}`).join('\n')}`;
}
