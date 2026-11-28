export function validateMessages(messages) {
  if (!Array.isArray(messages) || !messages.length || messages.length > 200) return null;
  if (messages.some(message => !message || !['user', 'assistant'].includes(message.role) || typeof message.content !== 'string' || !message.content.trim() || message.content.length > (message.role === 'user' ? 2000 : 10000))) return null;
  if (messages.at(-1).role !== 'user') return null;
  return messages.slice(-20).map(({ role, content }) => ({ role, content }));
}
export function validateBusiness(value) {
  if (!value || typeof value !== 'object') return null;
  const result = {};
  for (const field of ['businessName', 'description', 'address', 'phone', 'workingHours', 'systemPrompt']) {
    if (typeof value[field] !== 'string' || value[field].length > 12000) return null;
    result[field] = value[field].trim();
  }
  if (!result.businessName || !result.systemPrompt || !Array.isArray(value.services) || value.services.length > 100) return null;
  result.services = [];
  for (const service of value.services) {
    if (!service || typeof service.name !== 'string' || typeof service.price !== 'string' || !service.name.trim() || !service.price.trim() || service.name.length > 200 || service.price.length > 100) return null;
    result.services.push({ name: service.name.trim(), price: service.price.trim() });
  }
  return result;
}
