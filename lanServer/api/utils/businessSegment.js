const BUSINESS_SEGMENTS = new Set(['restaurante', 'mercado', 'supermercado', 'hortifruti']);

function parseBusinessSegment(value) {
  if (value === undefined || value === null || value === '') return 'restaurante';
  return BUSINESS_SEGMENTS.has(value) ? value : null;
}

function getBusinessSegment(value) {
  return parseBusinessSegment(value) || 'restaurante';
}

module.exports = { parseBusinessSegment, getBusinessSegment };
