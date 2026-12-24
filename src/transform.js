// LaraPaper 0.52.1, local JavaScript provider. See PROVENANCE.md.
// Static strategy supplies trmnl only. Never return the configuration or log requests.
const indices = new Set('DJI IXIC MXACW MXEA MXEF MXUSA OEX RUI RUT SPESG SPX VIX XND XSP XWLD'.split(' '));
const metals = { XAUUSD: 'XAU', XAGUSD: 'XAG', XPDUSD: 'XPD', HGUSD: 'HG' };
const units = {
  USD: '$', CAD: '$', CLP: '$', CHF: '₣', CNY: '¥', EUR: '€',
  GBP: '£', INR: '₹', JPY: '¥', KRW: '₩', ZAR: 'R'
};
const labels = {
  AAPL: 'Apple', AMZN: 'Amazon', 'BRK-B': 'Berkshire Hathaway', GOOG: 'Alphabet',
  GOOGL: 'Alphabet', HG: 'Hamilton Insurance', IBM: 'IBM', META: 'Meta',
  MSFT: 'Microsoft', NVDA: 'Nvidia', TSLA: 'Tesla'
};
const symbolPattern = /^[A-Z0-9][A-Z0-9. -]{0,31}$/;
const bytes = value => new TextEncoder().encode(value).length;
const upper = value => typeof value === 'string' ? value.trim().toUpperCase() : '';
const validKey = value => typeof value === 'string' && /^[!-~]{1,4096}$/.test(value);
const validName = name => typeof name === 'string' && name.trim() && bytes(name) <= 256;

function readNames(raw) {
  const names = new Map(Object.entries(labels));
  if (raw == null || raw === '') return names;
  if (typeof raw !== 'string' || bytes(raw) > 16384) return null;
  let object;
  try { object = JSON.parse(raw); } catch { return null; }
  if (!object || typeof object !== 'object' || Array.isArray(object)) return null;
  for (const [key, value] of Object.entries(object)) {
    if (!symbolPattern.test(upper(key)) || !validName(value)) return null;
    names.set(upper(key), value.trim());
  }
  return names;
}

// Fictional inputs pass through the same quote formatting as provider responses.
function demoData(symbols, currency, extended) {
  const stocks = {
    AAPL: [123.45, .0123], MSFT: [345.67, -.004], SPX: [5432.1, -.0078],
    VIX: [19.8, .05], NVDA: [87.65, .0234], GOOG: [165.43, 0], TSLA: [88.12, -.0234],
    IBM: [110.95, .002], AMZN: [186.03, -.012], META: [439.25, .017],
    'BRK-B': [334.35, -.001], HG: [15.54, .0077]
  };
  const commodities = {
    XAUUSD: ['Gold', 2345.6], XAGUSD: ['Silver', 23.4],
    XPDUSD: ['Palladium', 876.5], HGUSD: ['Copper', 4.56]
  };
  const rates = { USD: 1, EUR: .9, CAD: 1.3, CHF: .8, GBP: .75, KRW: 1300,
    CNY: 7, JPY: 150, INR: 85, ZAR: 18, CLP: 950 };
  const quotes = new Map();
  for (const symbol of symbols) {
    if (commodities[symbol]) {
      const [name, price] = commodities[symbol];
      quotes.set(symbol, { name, price });
    } else if (stocks[symbol]) {
      const [price, change] = stocks[symbol];
      quotes.set(symbol, { s: 'ok', last: [price + (extended ? 1 : 0)], changepct: [change] });
    } else {
      quotes.set(symbol, { s: 'no_data' });
    }
  }
  return { quotes, rate: rates[currency] };
}

function numeric(value) {
  if (typeof value === 'string' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) {
    value = Number(value);
  }
  return Number.isFinite(value) ? value : null;
}

async function request(url, headers = {}, market = false) {
  try {
    const response = await fetch(url, { headers: { Accept: 'application/json', ...headers } });
    const success = response.status === 200 || response.status === 203;
    if (!success && !(market && [400, 404].includes(response.status))) return null;
    const data = await response.json();
    if (!success && !['error', 'no_data'].includes(data?.s)) return null;
    return data;
  } catch (error) {
    if (error?.message === 'Network access is disabled for transforms') throw error;
    return null;
  }
}

async function providerData(symbols, currency, extended, fields) {
  const stocks = symbols.filter(s => !indices.has(s) && !metals[s]);
  const market = symbols.some(s => !metals[s]);
  if (market && !validKey(fields.marketdata_token)) return { message: 'Check the Market Data token.' };
  if (currency !== 'USD' && !validKey(fields.currencyapi_key)) return { message: 'Check the currencyapi key.' };

  // TransformFetcher serves requests serially. Fail before spending quote credits on unusable FX.
  let rate = 1;
  if (currency !== 'USD') {
    const fx = await request('https://api.currencyapi.com/v3/latest?base_currency=USD&currencies=' + currency,
      { apikey: fields.currencyapi_key });
    rate = numeric(fx?.data?.[currency]?.value);
    if (!(rate > 0)) return { message: 'Exchange rate unavailable.' };
  }

  const quotes = new Map();
  const marketRequest = path => request('https://api.marketdata.app/v1/' + path + 'extended=' + extended,
    { Authorization: 'Bearer ' + fields.marketdata_token }, true);
  if (stocks.length > 1 && fields.stock_requests !== 'individual') {
    const data = await marketRequest('stocks/quotes/?symbols=' + stocks.map(encodeURIComponent).join(',') + '&');
    if (data?.s === 'ok' && Array.isArray(data.symbol) && Array.isArray(data.last)) {
      // Match by name, never by request order. A group error cannot identify a bad ticker.
      for (const symbol of stocks) {
        const index = data.symbol.indexOf(symbol);
        if (index < 0) continue;
        quotes.set(symbol, { s: 'ok', last: [data.last[index]],
          changepct: Array.isArray(data.changepct) ? [data.changepct[index]] : [] });
      }
    }
  } else {
    for (const symbol of stocks) {
      quotes.set(symbol, await marketRequest('stocks/quotes/' + encodeURIComponent(symbol) + '/?'));
    }
  }
  for (const symbol of symbols) {
    if (indices.has(symbol)) {
      quotes.set(symbol, await marketRequest('indices/quotes/' + symbol + '/?'));
    } else if (metals[symbol]) {
      quotes.set(symbol, await request('https://api.gold-api.com/price/' + metals[symbol]));
    }
  }
  return { quotes, rate };
}

// Format decimal ties away from zero. Round only after converting from USD.
const decimal = new Intl.NumberFormat('en-US', {
  useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2
});
function percent(fraction) {
  const value = numeric(fraction);
  if (value === null || !Number.isFinite(value * 100)) return 'N/A';
  const rounded = decimal.format(value * 100);
  return (rounded === '-0.00' ? '0.0' : rounded.replace(/0$/, '')) + '%';
}

function ticker(symbol, data, names, formatPrice) {
  const metal = metals[symbol];
  const row = { symbol: metal || symbol, name: null, price: null,
    change: '', formatted_price: '—', status: 'unavailable' };
  if (!data || typeof data !== 'object') return row;
  let price, name, change;
  if (metal) {
    if (!validName(data.name) || ('currency' in data && data.currency !== 'USD') ||
        ('symbol' in data && data.symbol !== metal)) return row;
    price = numeric(data.price);
    name = data.name;
    change = 'N/A';
  } else {
    if (data.s === 'no_data' || data.s === 'error') {
      return { ...row, status: 'unsupported', name: 'SYMBOL_NOT_SUPPORTED', price: 0 };
    }
    if (data.s !== 'ok' || !Array.isArray(data.last)) return row;
    if ('symbol' in data && (!Array.isArray(data.symbol) || data.symbol[0] !== symbol)) return row;
    price = numeric(data.last[0]);
    name = names.get(symbol) ?? null;
    change = percent(Array.isArray(data.changepct) ? data.changepct[0] : null);
  }
  if (price === null || price < 0) return row;
  const converted = formatPrice(price);
  if (!converted) return row;
  return { ...row, ...converted, name, change, status: 'ok' };
}

async function run(input) {
  const settings = input?.trmnl?.plugin_settings;
  const fields = settings?.custom_fields_values ?? {};
  const source = fields.source ?? 'demo';
  const demo = source !== 'providers';
  const currency = upper(fields.currency ?? 'USD');
  const unit = units[currency];
  const result = {
    tickers: [], currency: unit ? currency : '', currency_symbol: unit ?? null,
    currency_separator: currency === 'EUR' ? ',' : '.', demo,
    generated_at: demo ? '' : new Date().toISOString().slice(0, 16).replace('T', ' '), message: null
  };
  const fail = message => ({ ...result, message });
  if (settings?.strategy && settings.strategy !== 'static') return fail('Select the Static strategy.');
  if (!unit || !['demo', 'providers'].includes(source)) return fail('Check data source and currency.');
  const symbols = typeof fields.symbol === 'string'
    ? fields.symbol.split(/[,\r\n]+/).map(upper).filter(Boolean).slice(0, 12) : [];
  if (!symbols.length || !symbols.every(s => symbolPattern.test(s))) return fail('Check the symbol list.');
  const names = readNames(fields.names);
  if (!names) return fail('Check the custom ticker names JSON.');
  const extended = fields.extended_hours === 'yes';
  const unique = [...new Set(symbols)];
  let data;
  try {
    data = demo ? demoData(unique, currency, extended) : await providerData(unique, currency, extended, fields);
  } catch (error) {
    return fail(error?.message === 'Network access is disabled for transforms'
      ? 'Network access is disabled for transforms.' : 'Provider requests failed.');
  }
  if (data.message) return fail(data.message);
  const formatter = new Intl.NumberFormat(currency === 'EUR' ? 'de-DE' : 'en-US',
    { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function formatPrice(base) {
    const amount = base * data.rate;
    if (!Number.isFinite(amount)) return null;
    const price = Number(decimal.format(amount));
    return { price, formatted_price: unit + formatter.format(price) };
  }
  result.tickers = symbols.map(s => ticker(s, data.quotes.get(s), names, formatPrice));
  return result;
}
