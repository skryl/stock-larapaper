// Standalone static transform for the local LaraPaper 0.52.1 Node provider.
// No previous payload is supplied. One valid live execution issues one batch.
const symbolSyntax = /^\^?[A-Z0-9][A-Z0-9. -]{0,31}(?::[A-Z0-9.-]{1,16})?$/;
const indices = new Set('DJI IXIC MXACW MXEA MXEF MXUSA OEX RUI RUT SPESG SPX VIX XND XSP XWLD'.split(' '));
const errors = {400:'Bad request', 401:'Check key', 403:'No access', 404:'Unsupported', 429:'Rate limit'};
const upper = x => typeof x === 'string' ? x.trim().toUpperCase() : '';
const epoch = () => Math.floor(Date.now() / 1000);
const utc = t => new Date(t * 1000).toISOString().slice(0,16).replace('T',' ');
const money = new Intl.NumberFormat('en-US', {minimumFractionDigits:2, maximumFractionDigits:2});
const percent = new Intl.NumberFormat('en-US', {minimumFractionDigits:1, maximumFractionDigits:2, useGrouping:false});

function number(value) {
  if (typeof value === 'string' && /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value.trim())) value = Number(value);
  return Number.isFinite(value) ? value : null;
}

function timestamp(value, now) {
  const time = number(value);
  return Number.isSafeInteger(time) && time >= 946684800 && time <= now ? time : null;
}

function failure(symbol, label) {
  return {symbol, name:null, price:null, formatted_price:'—', change:'', warning:null,
    status:label === 'Unsupported' ? 'unsupported' : 'unavailable', error_label:label, quote_at:null};
}

function providerError(item, batch = false) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return 'Unavailable';
  const code = number(item.code);
  if (upper(item.status) !== 'ERROR' && !(code >= 400)) return null;
  return batch && code === 404 ? 'Batch 404' : errors[code] ?? 'Unavailable';
}

function row(symbol, item, now) {
  const problem = providerError(item);
  if (problem) return failure(symbol, problem);
  const [base, venue] = symbol.split(':');
  if (![base, symbol].includes(upper(item.symbol))) return failure(symbol, 'Wrong symbol');
  if (venue && ![upper(item.exchange), upper(item.mic_code)].includes(venue)) {
    return failure(symbol, 'Check listing');
  }
  const type = upper(item.type);
  if (indices.has(base) && type && type !== 'INDEX') return failure(symbol, 'Check listing');
  const points = !upper(item.currency) && (indices.has(base) || type === 'INDEX');
  if (!points && upper(item.currency) !== 'USD') return failure(symbol, 'Check currency');
  const price = number(item.close);
  if (price === null || price < 0) return failure(symbol, 'Unavailable');
  let pct = number(item.percent_change);
  const previous = number(item.previous_close);
  if (pct === null && previous > 0) pct = number((price - previous) / previous * 100);
  const stamp = timestamp(item.last_quote_at, now);
  const bar = timestamp(item.timestamp, now);
  const stale = stamp !== null && now - stamp >= 75 * 60;
  const formatted = money.format(price);
  // Provider text never becomes a label. Use the local requested identity only.
  return {symbol, name:venue ?? null, price, formatted_price:points ? formatted + ' pts' : '$' + formatted,
    change:pct === null ? 'N/A' : percent.format(Math.abs(pct) < .005 ? 0 : pct) + '%',
    status:'ok', warning:!stamp ? 'Time unknown' : stale ? 'STALE' : null, stale,
    quote_time_status:!stamp ? 'unknown' : stale ? 'stale' : 'recent',
    quote_at:stamp ? utc(stamp) : null, bar_start:bar ? utc(bar) : null, fetched_at:utc(now)};
}

async function run(input) {
  const settings = input?.trmnl?.plugin_settings;
  const fields = settings?.custom_fields_values ?? {};
  const demo = (fields.source ?? 'demo') === 'demo';
  const result = {demo, currency:'USD', tickers:[], message:null, time_label:'',
    generated_at:demo ? '' : utc(epoch())};
  const fail = message => ({...result, tickers:[], message, time_label:demo ? '' : 'No quotes'});
  if (settings?.strategy !== 'static') return fail('Select the Static strategy.');
  if (!demo && fields.source !== 'twelvedata') return fail('Check the source.');
  const raw = fields.symbol;
  if (typeof raw !== 'string' || raw.length > 1024 || /[^\x20-\x7e\r\n]/.test(raw)) {
    return fail('Check the symbols.');
  }
  const symbols = raw.split(/[,\r\n]+/).map(upper).filter(Boolean);
  if (!symbols.length || symbols.length > 8 || !symbols.every(s => symbolSyntax.test(s))) {
    return fail('Enter 1 to 8 valid symbols.');
  }
  const unique = [...new Set(symbols)];
  const key = fields.twelvedata_key;
  if (typeof key === 'string' && key && symbols.some(s => s.includes(upper(key)))) {
    return fail('Check the symbol field.');
  }
  if (demo) {
    result.tickers = symbols.map(symbol => {
      const i = unique.indexOf(symbol);
      const [base, venue] = symbol.split(':');
      return row(symbol, {symbol:base, exchange:venue, close:42.25 + i*13.5,
        currency:'USD', percent_change:(i%2 ? -1 : 1) * (i+1)/4, last_quote_at:epoch()}, epoch());
    });
    // Fictional observations have no market timestamps.
    for (const item of result.tickers) {
      item.fetched_at = item.quote_at = item.quote_time_status = null;
    }
    return result;
  }
  if (unique.some(s => /^DEMO[1-8](:|$)/.test(s))) return fail('Replace all demo symbols.');
  if (typeof key !== 'string' || !/^[!-~]{1,4096}$/.test(key)) return fail('Check the Twelve Data key.');

  const url = 'https://api.twelvedata.com/quote?interval=1day&symbol=' +
    unique.map(encodeURIComponent).join(',');
  let body;
  try {
    const response = await fetch(url, {headers:{Accept:'application/json', Authorization:'apikey ' + key}});
    if (response.status !== 200) {
      return fail(response.status === 404 && unique.length > 1 ? 'Batch 404' :
        errors[response.status] ?? 'Quote request failed.');
    }
    body = await response.json();
  } catch (error) {
    return fail(error?.message === 'Network access is disabled for transforms'
      ? 'Transform network disabled.' : 'Quote request failed.');
  }
  const problem = providerError(body, unique.length > 1);
  if (problem) return fail(problem);
  const now = epoch();
  result.tickers = symbols.map(symbol => {
    const base = symbol.split(':')[0];
    const item = unique.length === 1 && typeof body.symbol === 'string' ? body
      : body[symbol] ?? body[base];
    return row(symbol, item, now);
  });
  const good = result.tickers.filter(r => r.status === 'ok');
  const times = good.map(r => r.quote_at).filter(Boolean).sort();
  const parts = [];
  if (good.some(r => r.stale)) parts.push('STALE');
  if (!good.length) parts.push('No quotes');
  else if (good.length < symbols.length) parts.push('Partial');
  if (times.length < good.length) parts.push('Time unknown');
  if (times.length) parts.push('Oldest ' + times[0] + ' UTC');
  result.time_label = parts.join(' · ');
  return result;
}
