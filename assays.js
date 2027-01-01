// Shared by Investigator and Designer. No network, UI or project dependencies.
const columns = ['series', 'condition', 'endpoint', 'replicate', 'value', 'unit', 'qualifier', 'limit', 'source'];
const scales = new Map([['pM', 0.001], ['nM', 1], ['uM', 1000], ['mM', 1e6], ['M', 1e9], ['%', 1]]);
const maxRows = 10000;
const check = (ok, message) => { if (!ok) throw Error(message); };
const key = row => JSON.stringify([row.series, row.condition, row.endpoint]);

function label(value, field) {
  check(typeof value === 'string' && value.trim() && value.length <= 100 &&
    !/[\x00-\x1f\x7f]/.test(value) && !/^[=+\-@]/.test(value.trim()),
    'Supply a ' + field + ' label of up to 100 characters. Avoid control characters and formula prefixes.');
  return value.trim();
}

function number(raw, name) {
  if (raw === '' || raw === null) return null;
  const text = String(raw);
  check((typeof raw === 'string' || typeof raw === 'number') &&
    /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text),
    'Use a nonnegative number for ' + name + '. Put comparison signs in qualifier.');
  const n = Number(raw);
  check((n === 0 && !/[1-9]/.test(text.split(/e/i)[0])) || (n >= 1e-70 && n <= 1e70),
    'Check the magnitude of ' + name + '.');
  return n;
}

function clean(row) {
  const series = label(row?.series, 'series'), condition = label(row.condition, 'condition');
  const endpoint = label(row.endpoint, 'endpoint'), replicate = label(row.replicate, 'replicate');
  const source = row.source;
  check(source === 'measured' || source === 'synthetic', 'Source must be measured or synthetic.');
  const unit = ['µM', 'μM'].includes(row.unit) ? 'uM' : row.unit;
  check(scales.has(unit), 'Supported units are pM, nM, uM, mM, M and %. Check capitalization.');
  const qualifier = row.qualifier === '=' ? '' : row.qualifier === '≤' ? '<=' : row.qualifier === '≥' ? '>=' : row.qualifier;
  check(['', '<', '<=', '>', '>=', 'ND'].includes(qualifier), 'Use =, <, <=, >, >=, ND or a blank qualifier.');
  const value = number(row.value, 'value'), limit = number(row.limit, 'limit');
  if (limit !== null) check(limit > 0, 'A lower detection limit must be positive.');
  if (qualifier === 'ND') check(value === null && limit !== null, 'For ND, leave value blank and supply the detection limit.');
  else check(value !== null, 'Include a value or use ND with a detection limit.');
  return { series, condition, endpoint, replicate, value, unit, qualifier, limit, source };
}

export function validateAssays(input, lines) {
  check(Array.isArray(input) && input.length && input.length <= maxRows, 'Use 1–10,000 assay rows per import.');
  const seen = new Set();
  return input.map((raw, index) => {
    try {
      const row = clean(raw);
      check(row.source === input[0].source, 'Keep measured and synthetic rows in separate imports.');
      const id = key(row) + JSON.stringify(row.replicate.toLowerCase());
      check(!seen.has(id), 'Replicate ID repeated in this series, condition and endpoint.');
      seen.add(id);
      return row;
    } catch (e) {
      throw Error((lines ? 'Line ' + lines[index] : 'Row ' + (index + 1)) + ' · ' + e.message);
    }
  });
}

export function split(line, delimiter) {
  const cells = [];
  let cell = '', quoted = false, closed = false;
  check(line.length <= 4096, 'Assay row too long.');
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (line[i + 1] === '"') { cell += c; i++; }
      else { quoted = false; closed = true; }
    } else if (c === delimiter) {
      cells.push(cell.trim());
      cell = ''; closed = false;
    } else if (c === '"' && !cell && !closed) quoted = true;
    else {
      check(!closed && c !== '"', 'Unexpected text around a quoted field.');
      cell += c;
    }
  }
  check(!quoted, 'Use one physical line per replicate.');
  return [...cells, cell.trim()];
}

export function parseAssays(text, fallbackSource = 'measured') {
  check(typeof text === 'string' && new TextEncoder().encode(text).length <= 2000000, 'Choose a CSV or TSV up to 2 MB.');
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  const start = lines.findIndex(line => line.trim());
  check(start >= 0, 'Include a header and assay replicates.');
  const delimiter = lines[start].includes('\t') ? '\t' : ',';
  const header = split(lines[start], delimiter).map(s => s.toLowerCase());
  check(header.length === new Set(header).size && header.every(k => columns.includes(k)) &&
    columns.slice(0, 8).every(k => header.includes(k)), 'Use the eight required columns and optional source. Check for duplicate or unknown headers.');
  const data = [], numbers = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    try {
      const cells = split(lines[i], delimiter);
      check(cells.length === header.length, 'Row has a different number of fields than the header.');
      data.push({ source: fallbackSource, ...Object.fromEntries(header.map((k, j) => [k, cells[j]])) });
      numbers.push(i + 1);
      check(data.length <= maxRows, 'Limit each import to 10,000 rows.');
    } catch (e) { throw Error('Line ' + (i + 1) + ' · ' + e.message); }
  }
  return validateAssays(data, numbers);
}

export function assayCSV(input) {
  const quote = value => {
    const text = value === null ? '' : String(value);
    return /[",]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  };
  return [columns.join(','), ...validateAssays(input).map(row => columns.map(k => quote(row[k])).join(',')), ''].join('\r\n');
}

export function normalizeAssayValue(value, unit) {
  check(Number.isFinite(value), 'Supply a finite numeric value.');
  const factor = scales.get(['µM', 'μM'].includes(unit) ? 'uM' : unit);
  check(!!factor && Number.isFinite(value * factor), 'Unsupported unit or magnitude.');
  return value * factor;
}

export function summarizeAssays(input) {
  const groups = new Map();
  for (const row of validateAssays(input)) {
    const id = key(row);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(row);
  }
  return [...groups.values()].map(rows => {
    const { series, condition, endpoint, source } = rows[0];
    const units = new Set(rows.map(r => r.unit === '%' ? '%' : 'nM'));
    const unit = units.size === 1 ? [...units][0] : '';
    const issues = [];
    if (!unit) issues.push('Incompatible units');
    if (unit === '%' && /^(?:[ei]c50|k[di])$/i.test(endpoint)) issues.push('Concentration endpoint requires molar units');
    if (rows.some(r => r.qualifier)) issues.push('Censored result');
    if (rows.some(r => !r.qualifier && r.limit !== null && r.value < r.limit)) issues.push('Below detection limit');
    if (rows.length < 2) issues.push('Needs two replicate IDs');
    const reason = issues.join(' · ');
    const entry = { series, condition, endpoint, source, rows, unit, reason };
    if (reason) return { ...entry, mean: null, sd: null };
    const values = rows.map(r => normalizeAssayValue(r.value, r.unit));
    const mean = values.reduce((total, v) => total + v, 0) / values.length;
    const sd = Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (values.length - 1));
    return { ...entry, mean, sd };
  });
}

export function compareAssays(a, b) {
  const issue = reason => ({ difference: null, reason });
  if (a.source !== b.source) return issue('Different sources');
  if (a.endpoint !== b.endpoint) return issue('Different endpoints');
  if (a.condition !== b.condition) return issue('Different conditions');
  if (a.series === b.series) return issue('Choose two different series');
  if (a.reason || b.reason) return issue(a.reason || b.reason);
  if (!a.unit || a.unit !== b.unit) return issue('Incompatible units');
  if (!Number.isFinite(a.mean) || !Number.isFinite(b.mean)) return issue('Missing mean');
  return { difference: b.mean - a.mean, reason: '' };
}
