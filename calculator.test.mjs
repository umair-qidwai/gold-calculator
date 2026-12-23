import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

function loadCalculator() {
  const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  const script = html.match(/<script>([\s\S]+?)<\/script>/)[1];
  const context = vm.createContext({Intl, Date});
  new vm.Script(script).runInContext(context);
  return context;
}

test('the Google Sheet screenshot matches to the cent', () => {
  const context = loadCalculator();
  assert.equal(vm.runInContext('dollars.format(estimate(133.021, 21, 9.33).total)', context), '$1,179.25');
  assert.equal(vm.runInContext('estimate(133.021, 21, 9.33).making.toFixed(2)', context), '93.30');
  assert.equal(vm.runInContext('dollars.format(estimate(117.086, 21, 9.33).total)', context), '$1,049.16');
});

test('quote conversion, validation, and staleness use the provider data', () => {
  const context = loadCalculator();
  const time = Date.parse('2026-12-21T12:00:00Z');
  context.fixture = {symbol:'XAU', currency:'USD', price:3110.34768, updatedAt:'2026-12-21T12:00:00Z'};
  context.time = time;
  assert.equal(vm.runInContext('dollars.format(normalizeQuote(fixture, time).perGram)', context), '$100.00');
  assert.throws(() => vm.runInContext('normalizeQuote({...fixture, currency:"CAD"}, time)', context), /Invalid gold quote/);
  assert.throws(() => vm.runInContext('normalizeQuote({...fixture, updatedAt:"invalid"}, time)', context), /Invalid gold quote/);
  assert.equal(vm.runInContext('quoteIsStale(normalizeQuote(fixture, time), time + 301000)', context), true);
});

test('invalid weights and purities do not produce a quote; 24K retains the full spot price', () => {
  const estimate = vm.runInContext('estimate', loadCalculator());
  assert.equal(estimate(100, 24, 2).total, 220);
  assert.equal(estimate(100, 21, 0), null);
  assert.equal(estimate(100, 21, -1), null);
  assert.equal(estimate(100, 21, Infinity), null);
  assert.equal(estimate(100, 25, 2), null);
});

test('USD works without FX; SAR and PKR convert the unrounded amount', () => {
  const context = loadCalculator();
  context.reference = [
    {base:'USD', quote:'SAR', date:'2026-12-21', rate:3.75},
    {base:'USD', quote:'PKR', date:'2026-12-21', rate:276.94}
  ];
  assert.equal(vm.runInContext('toCurrency(100, "USD", null)', context), 100);
  assert.equal(vm.runInContext('toCurrency(100, "PKR", null)', context), null);
  assert.equal(vm.runInContext('toCurrency(100, "SAR", normalizeFx(reference, Date.UTC(2026,11,21)))', context), 375);
  assert.equal(vm.runInContext('toCurrency(100, "PKR", normalizeFx(reference, Date.UTC(2026,11,21)))', context), 27694);
  assert.equal(vm.runInContext('toCurrency(estimate(133.021,21,9.33).total, "PKR", normalizeFx(reference, Date.UTC(2026,11,21))).toFixed(2)', context), '326581.55');
});

test('malformed or future FX rows cannot replace usable quotes', () => {
  const normalize = vm.runInContext('normalizeFx', loadCalculator());
  const valid = {base:'USD', quote:'SAR', date:'2026-12-21', rate:3.75};
  for (const bad of [{rate:0}, {rate:'3.75'}, {base:'EUR'}, {date:'2026-02-30'}, {date:'2027-01-01'}]) {
    assert.throws(() => normalize([{...valid, ...bad}], Date.UTC(2026,11,21)), /Invalid FX quote/);
  }
  const partial = normalize([valid], Date.UTC(2026,11,21));
  assert.equal(partial.SAR.rate, 3.75);
  assert.equal(partial.PKR, undefined);
});

test('overrides preserve their USD value when switching currencies', () => {
  const context = loadCalculator();
  const fromCurrency = vm.runInContext('fromCurrency', context);
  const toCurrency = vm.runInContext('toCurrency', context);
  const rates = { SAR:{rate:3.75}, PKR:{rate:276.94} };
  assert.equal(fromCurrency(375, 'SAR', rates), 100);
  assert.equal(toCurrency(fromCurrency(375, 'SAR', rates), 'PKR', rates), 27694);
  assert.equal(fromCurrency(0, 'PKR', rates), 0);
  assert.equal(fromCurrency(10, 'PKR', null), null);
});

test('manual prices use display grouping, never turn thousands into decimals', () => {
  const parse = loadCalculator().parsePrice;
  assert.equal(typeof parse, 'function');
  for (const [input, value] of [['32,425', 32425], ['32,425.50', 32425.5], ['1,200,000', 1200000],
    ['133.021', 133.021], ['10,50', 10.5], ['.75', .75], ['0', 0], [' 22 ', 22]]) {
    assert.equal(parse(input), value, input);
  }
  for (const input of ['', ' ', '.', '1,2,3', '1,234,56', '1,23.45', '0,125', '10.', '-1', 'Infinity', '1e5']) {
    assert.equal(parse(input), null, input);
  }
});

test('manual precision ignores trailing zeros but not hidden nonzero digits', () => {
  const parse = loadCalculator().parsePrice;
  assert.equal(parse('0.004', 2), null);
  assert.equal(parse('0.0000', 2), 0);
  assert.equal(parse('32,425.5000', 2), 32425.5);
  assert.equal(parse('32,425.501', 2), null);
  assert.equal(parse('133.02100', 3), 133.021);
  assert.equal(parse('133.021000000000000001', 3), null);
});

test('making charges can be overridden, including free making', () => {
  const estimate = vm.runInContext('estimate', loadCalculator());
  assert.equal(estimate(100, 24, 2, 0).total, 200);
  assert.equal(estimate(100, 24, 2, 20).total, 240);
  assert.equal(estimate(100, 24, 2, -1), null);
});

test('tax applies to the metal and making subtotal', () => {
  const estimate = vm.runInContext('estimate', loadCalculator());
  assert.equal(estimate(100, 24, 2, 10, 15).total, 253);
  assert.equal(estimate(100, 24, 2, 10, 7.5).total, 236.5);
  assert.equal(estimate(100, 24, 2, 10, 0).total, 220);
  for (const invalid of [null, -1, Infinity]) {
    assert.equal(estimate(100, 24, 2, 10, invalid), null);
  }
  assert.equal(estimate(1e308, 24, 1.7, 0, 15), null);
});

for (const [name, eol] of [['LF','\n'], ['CRLF','\r\n']]) {
  test(`staging pins the exact script and style and blocks framing (${name})`, async () => {
    const {securityHeaders} = await import('./build.mjs');
    const {createHash} = await import('node:crypto');
    const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8').replace(/\r\n?|\n/g, eol);
    const headers = securityHeaders(html);
    for (const tag of ['script','style']) {
      const block = html.split(`<${tag}>`)[1].split(`</${tag}>`)[0];
      const browserText = block.replace(/\r\n?/g, '\n');
      const hash = createHash('sha256').update(browserText).digest('base64');
      assert.ok(headers.includes(`${tag}-src 'sha256-${hash}';`), `${name} ${tag} hash`);
    }
    assert.match(headers,/frame-ancestors 'none'/);
    assert.match(headers,/X-Frame-Options: DENY/);
    assert.doesNotMatch(headers,/unsafe-inline|unsafe-eval/);
  });
}
