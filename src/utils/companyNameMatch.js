const normalize = (value) => String(value || '')
  .toLowerCase()
  .replace(/&/g, ' and ')
  .replace(/\b(private limited|pvt\.?\s* ltd\.?|limited|ltd\.?|incorporated|inc\.?|llp)\b/g, ' ')
  .replace(/[^a-z0-9]/g, '');

const similarity = (left, right) => {
  const a = normalize(left);
  const b = normalize(right);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let row = 1; row <= a.length; row += 1) {
    let diagonal = previous[0];
    previous[0] = row;
    for (let column = 1; column <= b.length; column += 1) {
      const above = previous[column];
      previous[column] = Math.min(
        previous[column] + 1,
        previous[column - 1] + 1,
        diagonal + (a[row - 1] === b[column - 1] ? 0 : 1),
      );
      diagonal = above;
    }
  }
  return 1 - previous[b.length] / Math.max(a.length, b.length);
};

const isExactCompanyNameMatch = (left, right) =>
  String(left || '').trim().toLowerCase() === String(right || '').trim().toLowerCase();

module.exports = function matchCompanyName(companyName, categories, threshold = 0.75) {
  let best = null;
  for (const row of categories || []) {
    const score = similarity(companyName, row.companyName);
    if (score >= threshold && (!best || score > best.score)) {
      best = { companyName: row.companyName, category: row.category, score };
    }
  }
  return best;
};

module.exports.similarity = similarity;
module.exports.normalize = normalize;
module.exports.isExactCompanyNameMatch = isExactCompanyNameMatch;
