// All requests are answered here, including when using the upstream Node runner.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import test from 'node:test';
import vm from 'node:vm';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const fixture = name => JSON.parse(read('./fixtures/' + name + '.json'));
const code = read('../src/transform.js');
const input = fixture('input');
const replies = fixture('responses');
const runner = process.env.LP_RUNNER;
if (runner) {
  const hash = createHash('sha256').update(readFileSync(runner)).digest('hex');
  assert.equal(hash, '0b25047461b0045c9d585b5c16fd24351a7a0bb2dbd5ad7cd68e81ff6625d2d0',
    'Expected unmodified LaraPaper 0.52.1 run_node.mjs');
}

async function throughRunner(context, answer, enabled) {
  const child = spawn(process.execPath, [
    '--permission', '--disallow-code-generation-from-strings', '--no-addons',
    '--max-old-space-size=128', '--disable-warning=ExperimentalWarning',
    runner, '5000', enabled ? '1' : '0', '134217728'
  ], { env: {}, stdio: ['pipe', 'pipe', 'inherit'], timeout: 7000 });
  const send = object => child.stdin.write(JSON.stringify(object) + '\n');
  send({ code, input: context });
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      const msg = JSON.parse(line);
      if (msg.type === 'fetch') {
        assert.ok(enabled);
        const responses = msg.requests.map(({ id, url, method, headers, body }) => {
          assert.equal(method, 'GET');
          assert.equal(body, null);
          return { id, url, ...answer(url, Object.fromEntries(headers)) };
        });
        send({ type: 'responses', responses });
      } else {
        assert.equal(msg.type, 'result');
        assert.equal(msg.ok, true, msg.error);
        assert.deepEqual(msg.logs, []);
        return msg.output;
      }
    }
    assert.fail('Runner stopped without a result');
  } finally {
    child.stdin.end();
  }
}

async function execute(context, records = replies, enabled = true) {
  const calls = [];
  function answer(url, headers) {
    calls.push({ url, headers });
    const { hostname, pathname, searchParams } = new URL(url);
    const symbol = decodeURIComponent(pathname.split('/').filter(Boolean).at(-1));
    const key = hostname === 'api.currencyapi.com' ? '@fx'
      : hostname === 'api.gold-api.com' ? symbol + 'USD'
      : searchParams.has('symbols') ? '@batch' : symbol;
    return records[key] || { error: 'fetch failed' };
  }
  let out;
  if (runner) {
    out = await throughRunner(context, answer, enabled);
  } else {
    // No host fetch, timers, imports, process, or Buffer exposed to the transform.
    const fetch = async (url, { headers }) => {
      if (!enabled) throw new TypeError('Network access is disabled for transforms');
      const normalized = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
      const reply = answer(url, normalized);
      if (reply.error) throw new TypeError(reply.error);
      return { status: reply.status, json: async () => JSON.parse(reply.body) };
    };
    const result = await vm.runInNewContext(code + '\nrun(input)', { input: context, fetch, TextEncoder },
      { timeout: 5000, contextCodeGeneration: { strings: false, wasm: false } });
    out = JSON.parse(JSON.stringify(result));
  }
  assert.ok(calls.length <= 20);
  assert.doesNotMatch(JSON.stringify(out), /dummy-market|dummy-fx|untrusted upstream|trmnl|custom_fields_values/);
  if (out.demo) assert.deepEqual(calls, []);
  else assert.match(out.generated_at, /^\d{4}-\d\d-\d\d \d\d:\d\d$/);
  return { out, rows: out.tickers, calls };
}

function simulate(symbol, fields = {}, records, enabled) {
  const context = structuredClone(input);
  Object.assign(context.trmnl.plugin_settings.custom_fields_values, {
    symbol, source: 'providers', marketdata_token: 'dummy-market', currencyapi_key: 'dummy-fx'
  }, fields);
  return execute(context, records, enabled);
}

test('static input and default mock agree without networking', async () => {
  const { out } = await execute(input, {}, false);
  assert.deepEqual(out, fixture('mock'));
  const { rows } = await simulate('aapl, xauusd', { source: 'demo', extended_hours: 'yes' });
  assert.equal(rows[0].price, 124.45);
  assert.deepEqual(rows[1], out.tickers[2]);
});

test('trim, normalize, cap at 12 including repeats, retain order and unsupported sentinel', async () => {
  const symbols = ' aapl, SPX, , xauusd, msft\nhg, HGUSD, Vix, XPDUSD, GOOG, XAGUSD, BRK-B, MISSING, ../ignore';
  assert.deepEqual((await simulate(symbols, { source: 'demo' })).out, fixture('mock-12'));
  const { calls, rows } = await simulate(Array(12).fill('aapl').join(',') + ',SPX');
  assert.equal(calls.length, 1);
  assert.equal(rows.length, 12);
  assert.deepEqual(rows[11], rows[0]);
});

test('mixed providers, isolated headers, conversion before rounding, 203, labels, extended hours', async () => {
  const { out, calls, rows } = await simulate('AAPL, SPX, XAUUSD, XAGUSD, XPDUSD, HGUSD, aapl', {
    currency: 'eur', extended_hours: 'yes', names: '{"aapl":"A & B","spx":"Example Index"}'
  });
  assert.equal(out.demo, false);
  assert.equal(out.currency_symbol, '€');
  assert.equal(out.currency_separator, ',');
  assert.deepEqual(calls.map(c => c.url), [
    'https://api.currencyapi.com/v3/latest?base_currency=USD&currencies=EUR',
    'https://api.marketdata.app/v1/stocks/quotes/AAPL/?extended=true',
    'https://api.marketdata.app/v1/indices/quotes/SPX/?extended=true',
    ...['XAU', 'XAG', 'XPD', 'HG'].map(m => 'https://api.gold-api.com/price/' + m)
  ]);
  const accept = { accept: 'application/json' };
  assert.deepEqual(calls[0].headers, { ...accept, apikey: 'dummy-fx' });
  for (const call of calls.slice(1, 3)) assert.deepEqual(call.headers, { ...accept, authorization: 'Bearer dummy-market' });
  for (const call of calls.slice(3)) assert.deepEqual(call.headers, accept);
  assert.deepEqual(rows.map(r => r.change), ['1.23%', '-1.5%', 'N/A', 'N/A', 'N/A', 'N/A', '1.23%']);
  assert.deepEqual(rows.map(r => r.price), [98.76, 4160.2, 1620.2, 16, 764, 3.6, 98.76]);
  assert.deepEqual(rows.slice(0, 3).map(r => r.name), ['A & B', 'Example Index', 'Gold']);
  assert.equal(rows[1].formatted_price, '€4.160,20');
});

test('multi-stock reply matched by symbol across missing, repeated and out-of-order rows', async () => {
  const { rows, calls } = await simulate('HG,BRK B,missing,AAPL,HG', {}, {
    '@batch': { status: 203, body: JSON.stringify({ s: 'ok', symbol: ['AAPL', 'HG', 'BRK B'],
      last: [123, 18, 105], changepct: [.01, 0, -.01235] }) }
  });
  assert.deepEqual(calls.map(c => c.url), ['https://api.marketdata.app/v1/stocks/quotes/?symbols=HG,BRK%20B,MISSING,AAPL&extended=false']);
  assert.deepEqual(rows.map(r => r.price), [18, 105, null, 123, 18]);
  // Ruby (-0.01235 * 100).round(2) is -1.23 because the product is -1.2349999999999999.
  assert.deepEqual(rows.map(r => r.change), ['0.0%', '-1.23%', '', '1.0%', '0.0%']);
  assert.equal(rows[1].name, null);
  for (const body of ['{"s":"no_data"}', '{"s":"ok","last":[1,2]}']) {
    const group = await simulate('AAPL,MSFT', {}, { '@batch': { status: 200, body } });
    assert.deepEqual(group.rows.map(r => r.status), ['unavailable', 'unavailable']);
  }
});

test('individual requests isolate bad symbols and preserve share classes', async () => {
  const { calls, rows } = await simulate('Bad,BRK B,AAPL,Bad', { stock_requests: 'individual' });
  assert.equal(calls.length, 3);
  assert.equal(calls[1].url, 'https://api.marketdata.app/v1/stocks/quotes/BRK%20B/?extended=false');
  assert.deepEqual(rows.map(r => r.status), ['unsupported', 'ok', 'ok', 'unsupported']);
  assert.deepEqual(rows.map(r => r.price), [0, 105, 123.46, 0]);
});

test('all official index paths and maximum 13 requests with FX', async () => {
  const symbols = 'VIX MXACW XWLD MXUSA MXEF MXEA DJI RUI RUT OEX SPX XSP SPESG XND IXIC'.split(' ');
  for (const group of [symbols.slice(0, 12), symbols.slice(12)]) {
    const { calls } = await simulate(group.join(','), { currency: 'CAD' });
    assert.equal(calls.length, group.length + 1);
    assert.deepEqual(calls.slice(1).map(c => c.url),
      group.map(s => 'https://api.marketdata.app/v1/indices/quotes/' + s + '/?extended=false'));
  }
});

test('bare metals use stock route, USD metal pairs need no keys', async () => {
  const { calls } = await simulate('HG,XAU,XPD,XAG,BRK.B,BRK-B,XPTUSD', { extended_hours: 'true' });
  assert.equal(calls[0].url, 'https://api.marketdata.app/v1/stocks/quotes/?symbols=HG,XAU,XPD,XAG,BRK.B,BRK-B,XPTUSD&extended=false');
  const metal = await simulate('HGUSD', { marketdata_token: null, currencyapi_key: null });
  assert.equal(metal.calls.length, 1);
  assert.equal(metal.rows[0].formatted_price, '$4.50');
});

test('currency units, grouping, decimal separators and rounding', async () => {
  const amounts = { USD: '$23.40', EUR: '€21,06', CAD: '$30.42', CHF: '₣18.72', GBP: '£17.55',
    KRW: '₩30,420.00', CNY: '¥163.80', JPY: '¥3,510.00', INR: '₹1,989.00', ZAR: 'R421.20', CLP: '$22,230.00' };
  for (const [currency, price] of Object.entries(amounts)) {
    const { rows } = await simulate('XAGUSD', { currency, source: 'demo' });
    assert.equal(rows[0].formatted_price, price);
  }
  const { rows } = await simulate('AAPL', {}, { AAPL: { status: 200, body: '{"s":"ok","last":[1.005],"changepct":[-0.03125]}' } });
  assert.equal(rows[0].price, 1.01);
  assert.equal(rows[0].change, '-3.13%');
});

test('unsupported, transport failures and real zero stay distinct alongside valid quotes', async () => {
  for (const symbol of ['NONE', 'BAD', 'DENIED', 'LIMIT', 'BROKEN', 'DOWN', 'NULL', 'TIMEOUT', 'ZERO']) {
    const { rows: [row, good] } = await simulate(symbol + ',SPX');
    assert.equal(good.price, 5200.25);
    if (symbol === 'NONE' || symbol === 'BAD') {
      assert.deepEqual(row, { status: 'unsupported', symbol, name: 'SYMBOL_NOT_SUPPORTED',
        price: 0, change: '', formatted_price: '—' });
    } else if (symbol === 'ZERO') {
      assert.equal(row.formatted_price, '$0.00');
      assert.equal(row.change, 'N/A');
    } else {
      assert.equal(row.status, 'unavailable');
      assert.equal(row.price, null);
    }
  }
});

test('mismatched and invalid replies cannot become prices', async () => {
  const cases = {
    AAPL: [null, {}, { last: [1] }, { s: 'ok', last: [1], symbol: ['MSFT'] },
      ...['20', [], [false], ['NaN'], [-5], ['1e999']].map(last => ({ s: 'ok', last }))],
    XAUUSD: [{ price: 20 }, { price: 20, name: 'Gold', currency: 'CAD' },
      { price: 20, name: 'Silver', symbol: 'XAG' }]
  };
  for (const [symbol, bodies] of Object.entries(cases)) {
    for (const body of bodies) {
      const { rows } = await simulate(symbol, {}, { [symbol]: { status: 200, body: JSON.stringify(body) } });
      assert.equal(rows[0].status, 'unavailable');
    }
  }
});

test('failed FX stops before quote requests, without relabelling USD', async () => {
  for (const value of [null, -1, 0, 'NaN', true, undefined]) {
    const body = JSON.stringify({ data: { EUR: { value } } });
    const { out, calls } = await simulate('AAPL', { currency: 'EUR' }, { '@fx': { status: 200, body } });
    assert.equal(out.message, 'Exchange rate unavailable.');
    assert.deepEqual(out.tickers, []);
    assert.equal(calls.length, 1);
  }
});

test('missing settings and invalid fields fail before sending any request', async () => {
  const { out } = await execute({ symbol: 'AAPL', source: 'providers', data: fixture('mock') });
  assert.equal(out.demo, true);
  assert.deepEqual(out.tickers, []);
  for (const fields of [
    { symbol: ', ,' }, { symbol: ['AAPL'] }, { symbol: '../x' }, { symbol: 'AAPL/?x' },
    { symbol: 'A'.repeat(33) }, { currency: 'BAD' }, { source: 'unknown' },
    { names: '[1]' }, { names: 'bad' }, { names: '{"AAPL":5}' },
    { names: JSON.stringify({ AAPL: 'a'.repeat(257) }) },
    { marketdata_token: '' }, { marketdata_token: 'x\r\nInjected: bad' },
    { currency: 'CAD', currencyapi_key: null }, { currency: 'EUR', currencyapi_key: 'x\ny' }
  ]) {
    const result = await simulate('AAPL', fields);
    assert.deepEqual(result.calls, []);
    assert.deepEqual(result.rows, []);
    assert.ok(result.out.message);
  }
});

test('disabled network is explicit and never substitutes demo quotes', async () => {
  const { out, calls } = await simulate('AAPL', {}, {}, false);
  assert.match(out.message, /Network access is disabled/);
  assert.equal(out.demo, false);
  assert.deepEqual(out.tickers, []);
  assert.deepEqual(calls, []);
});
