function formatDate(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}

module.exports = {
  formatDate,
  getCurrentFormattedDate: formatDate,
  // Compatibilidade temporária com consumidores do nome antigo.
  getCurrentFormatedDate: formatDate,
};
