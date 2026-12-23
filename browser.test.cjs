const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {chromium} = require('playwright-core');

let browser;
before(async () => {
  browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium', chromiumSandbox:true, timeout:15000});
});
after(async () => browser?.close());

async function phone(t, {offline = false, age = 0, usdPerGram = 133.021} = {}) {
  const page = await browser.newPage({viewport:{width:320,height:568}, isMobile:true, hasTouch:true, timezoneId:'UTC', locale:'en-US'});
  const errors = [];
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (/Content Security Policy/i.test(msg.text())) errors.push(msg.text()); });
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  const stamp = new Date(Date.now() - age).toISOString();
  const {securityHeaders} = await import('./build.mjs');
  const body = readFileSync('index.html','utf8');
  const headers = Object.fromEntries(securityHeaders(body).trim().split('\n').slice(1).map(line => line.trim().split(': ')));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'calc.test') return route.fulfill({body,headers,contentType:'text/html'});
    if (offline) return route.abort();
    const json = url.hostname === 'api.gold-api.com'
      ? {symbol:'XAU',currency:'USD',price:usdPerGram * 31.1034768,updatedAt:stamp}
      : ['SAR','PKR'].map((quote, i) => ({base:'USD',quote,date:stamp.slice(0,10),rate:[3.75,276.94][i]}));
    return route.fulfill({json,headers:{'Access-Control-Allow-Origin':'*'}});
  });
  await page.goto('https://calc.test/');
  await page.waitForFunction(() => !document.querySelector('#spot-state').textContent.includes('Loading'));
  await page.fill('#grams','9.33');
  return page;
}

test('tapping blank space in Weight appends digits and still allows editing the start', async t => {
  const p = await phone(t);
  const grams = p.locator('#grams');
  await grams.blur();
  await grams.tap();
  await p.keyboard.insertText('5');
  assert.equal(await grams.inputValue(), '9.335');

  const box = await grams.boundingBox();
  await grams.tap({position:{x:2, y:box.height / 2}});
  await p.keyboard.insertText('1');
  assert.equal(await grams.inputValue(), '19.335');
});

test('invalid rates clear the quote even across blur; reset recovers; zero making is valid', async t => {
  const p = await phone(t);
  assert.equal(await p.textContent('#total'),'1,179.25');
  for (const [key,input] of [['spot',''],['spot','0'],['making','-1'],['making','']]) {
    await p.fill('#'+key,input);
    assert.equal(await p.textContent('#total'),'–');
    await p.locator('#'+key).blur();
    assert.equal(await p.getAttribute('#'+key,'aria-invalid'),'true');
    assert.equal(await p.textContent('#total'),'–');
    await p.tap('#'+key+'-edit');
    assert.equal(await p.textContent('#total'),'1,179.25');
  }
  await p.fill('#making','0');
  assert.equal(await p.textContent('#total'),'1,085.95');
});

test('manual rates reject hidden decimals across blur and accept trailing zeros', async t => {
  const p = await phone(t);
  async function check(key, invalid, digits, valid, shown) {
    const input = p.locator('#'+key);
    await input.fill(invalid);
    assert.equal(await p.textContent('#total'),'–');
    await input.blur();
    assert.equal(await input.inputValue(),invalid);
    assert.equal(await input.getAttribute('aria-invalid'),'true');
    assert.match(await p.innerText('#'+key+'-state'),new RegExp(`${digits} decimal`,'i'));
    assert.equal(await p.textContent('#total'),'–');
    assert.equal(await p.isVisible('#unit-rate'),false);
    await input.fill(valid);
    await input.blur();
    assert.equal(await input.inputValue(),shown);
    assert.equal(await input.getAttribute('aria-invalid'),'false');
    assert.notEqual(await p.textContent('#total'),'–');
  }
  await check('making','0.004',2,'0.0400','0.04');
  await check('spot','133.0214',3,'133.0210','133.021');
  await p.tap('label[for=pkr]');
  await p.waitForFunction(() => !document.querySelector('#spot').disabled);
  await check('spot','32,425.501',2,'32,425.500','32,425.50');
  await check('making','1.001',2,'1.000','1.00');
});

test('grouped rupee amount stays in thousands across blur and currency switches', async t => {
  const p = await phone(t);
  await p.tap('label[for=pkr]');
  await p.waitForFunction(() => !document.querySelector('#spot').disabled);
  await p.fill('#spot','32,425');
  await p.locator('#spot').blur();
  assert.equal(await p.inputValue('#spot'),'32,425.00');
  await p.tap('label[for=sar]');
  await p.tap('label[for=pkr]');
  assert.equal(await p.inputValue('#spot'),'32,425.00');
});

test('money symbols stay next to the digits when displaying and editing prices', async t => {
  const p = await phone(t);
  async function closeToDigits(key, shown) {
    const input = p.locator(`#${key}`);
    assert.equal(await input.inputValue(),shown);
    const gap = await input.evaluate(input => {
      const style = getComputedStyle(input);
      const sample = document.createElement('span');
      for (const property of ['fontFamily','fontSize','fontWeight','fontStyle','fontVariantNumeric','letterSpacing']) {
        sample.style[property] = style[property];
      }
      Object.assign(sample.style,{position:'absolute',visibility:'hidden',whiteSpace:'pre'});
      sample.textContent = input.value;
      document.body.append(sample);
      const digitsWidth = sample.getBoundingClientRect().width;
      sample.remove();
      const symbolRight = input.closest('.price').querySelector('[data-mark]').getBoundingClientRect().right;
      return input.getBoundingClientRect().right - parseFloat(style.paddingRight) - digitsWidth - symbolRight;
    });
    assert.ok(gap >= 0 && gap <= 6, `${key} ${shown}: gap ${gap}px`);
  }
  await closeToDigits('spot','133.021');
  await closeToDigits('making','10.00');
  await p.fill('#making','0');
  await closeToDigits('making','0');
  await p.locator('#making').blur();
  await closeToDigits('making','0.00');
  await p.tap('label[for=pkr]');
  await p.waitForFunction(() => !document.querySelector('#spot').disabled);
  await p.fill('#spot','32,425.50');
  await p.locator('#spot').blur();
  await closeToDigits('spot','32,425.50');
  await p.tap('label[for=sar]');
  await closeToDigits('making','0.00');
});

test('tax starts off, applies at 15%, and retains an edited rate across toggles and currencies', async t => {
  const p = await phone(t);
  const toggle = p.getByRole('switch', {name:'Add tax'});
  const tax = p.getByRole('textbox', {name:'Tax percentage'});
  const taxAmount = p.locator('#tax-amount');
  assert.equal(await toggle.count(),1);
  assert.equal(await toggle.isChecked(),false);
  assert.equal(await tax.inputValue(),'15.00');
  assert.equal(await p.textContent('#switch-rate'),'15%');
  assert.equal(await taxAmount.isVisible(),false);
  assert.equal(await p.textContent('#total'),'1,179.25');
  assert.equal(await p.innerText('#gold-rate'),'116.39');
  const offBox = await toggle.boundingBox();
  assert.ok(offBox.width >= 100 && offBox.height >= 44 && offBox.x > 160);
  await toggle.tap({position:{x:offBox.width - 4,y:offBox.height / 2}});
  assert.equal(await toggle.isChecked(),true);
  assert.equal(await p.textContent('#total'),'1,356.14');
  assert.equal(await p.textContent('#unit-rate'),'126.39');
  assert.equal(await p.innerText('#gold-rate'),'116.39');
  assert.equal(await p.innerText('#combined-rate-label'),'With making fee');
  assert.equal(await p.textContent('#tax-amount-value'),'176.89');
  assert.ok((await taxAmount.boundingBox()).x < (await toggle.boundingBox()).x);
  assert.equal((await toggle.boundingBox()).x,offBox.x);
  assert.match(await p.textContent('#estimate-label'),/including tax/i);
  await p.getByRole('button',{name:'Edit tax percentage'}).tap();
  assert.equal(await tax.evaluate(el => el === document.activeElement),true);
  await tax.fill('7.5');
  assert.equal(await p.textContent('#total'),'1,267.69');
  assert.equal(await p.textContent('#tax-amount-value'),'88.44');
  assert.equal(await p.textContent('#switch-rate'),'7.5%');
  assert.equal(await p.textContent('#unit-rate'),'126.39');
  await toggle.uncheck();
  assert.equal(await p.textContent('#total'),'1,179.25');
  assert.equal(await taxAmount.isVisible(),false);
  assert.equal(await p.textContent('#switch-rate'),'7.5%');
  await toggle.check();
  await p.tap('label[for=sar]');
  await p.waitForFunction(() => !document.querySelector('#spot').disabled);
  assert.equal(await tax.inputValue(),'7.50');
  assert.equal(await p.textContent('#total'),'4,753.85');
  assert.equal(await p.textContent('#tax-amount-value'),'331.66');
  assert.equal(await p.textContent('#unit-rate'),'473.98');
  assert.equal(await p.locator('#tax-amount .riyal:visible').count(),1);
  await p.getByRole('button',{name:'Reset tax percentage'}).tap();
  assert.equal(await tax.inputValue(),'15.00');
  assert.equal(await p.textContent('#total'),'5,085.52');
  assert.equal(await p.textContent('#tax-amount-value'),'663.33');
  assert.equal(await p.textContent('#switch-rate'),'15%');
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight));
});

test('invalid tax only blocks the estimate when enabled', async t => {
  const p = await phone(t);
  const toggle = p.getByRole('switch', {name:'Add tax'});
  const tax = p.getByRole('textbox', {name:'Tax percentage'});
  await toggle.check();
  await tax.fill('7.555');
  await tax.blur();
  assert.equal(await tax.getAttribute('aria-invalid'),'true');
  assert.match(await p.textContent('#tax-state'),/2 decimal places/);
  assert.equal(await p.textContent('#total'),'–');
  assert.equal(await p.textContent('#weight-hint'),'');
  assert.equal(await p.textContent('#unit-rate'),'126.39');
  assert.equal(await p.locator('#tax-amount').isVisible(),false);
  await toggle.uncheck();
  assert.equal(await p.textContent('#total'),'1,179.25');
  await toggle.check();
  assert.equal(await tax.inputValue(),'7.555');
  assert.equal(await p.textContent('#total'),'–');
  await tax.fill('0');
  assert.equal(await tax.getAttribute('aria-invalid'),'false');
  assert.equal(await p.textContent('#total'),'1,179.25');
  assert.equal(await p.textContent('#tax-amount-value'),'0.00');
});

test('tax switch keeps its thumb centered and changes only the track color', async t => {
  const p = await phone(t);
  const toggle = p.getByRole('switch', {name:'Add tax'});
  const appearance = () => toggle.evaluate(input => {
    const track = input.parentElement.querySelector('.tax-track');
    return {
      trackColor:getComputedStyle(track).backgroundColor,
      labelColor:getComputedStyle(input.parentElement).backgroundColor,
      rowColor:getComputedStyle(input.closest('.tax-line')).backgroundColor,
      pageColor:getComputedStyle(document.body).backgroundColor,
      highlight:getComputedStyle(input).webkitTapHighlightColor
    };
  });
  const off = await appearance();
  await toggle.tap();
  assert.equal(await toggle.isChecked(),true);
  const on = await appearance();
  assert.notEqual(on.trackColor,off.trackColor);
  assert.deepEqual([on.labelColor,on.rowColor,on.pageColor],[off.labelColor,off.rowColor,off.pageColor]);
  const track = p.locator('.tax-track');
  const thumb = track.locator('.tax-thumb');
  async function thumbInset(enabled) {
    const a = await track.boundingBox();
    const b = await thumb.boundingBox();
    assert.ok(Math.abs((a.y + a.height / 2) - (b.y + b.height / 2)) < 0.5);
    const inset = enabled ? a.x + a.width - b.x - b.width : b.x - a.x;
    assert.ok(inset > 0 && inset < (a.width - b.width) / 2);
    return inset;
  }
  const onInset = await thumbInset(true);
  assert.equal(on.highlight,'rgba(0, 0, 0, 0)');
  assert.equal(await p.locator('.tax-track').evaluate(el=>getComputedStyle(el).outlineStyle),'none');
  await p.locator('#grams').focus();
  for (let i = 0; i < 10 && !(await toggle.evaluate(el=>el===document.activeElement)); i++) await p.keyboard.press('Tab');
  assert.equal(await toggle.evaluate(el=>el===document.activeElement),true);
  assert.equal(await p.locator('.tax-track').evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
  await p.keyboard.press('Space');
  assert.equal(await toggle.isChecked(),false);
  assert.equal(await thumbInset(false),onInset);
  assert.equal((await appearance()).trackColor,off.trackColor);
});

test('the real tax checkbox opts into native switch feedback', async t => {
  const p = await phone(t);
  const toggle = p.getByRole('switch', {name:'Add tax'});
  assert.equal(await toggle.evaluate(el => el.type === 'checkbox' && el.hasAttribute('switch')), true);
});

test('tax switch requests one short haptic pulse on user taps, if supported', async t => {
  const p = await phone(t);
  const toggle = p.getByRole('switch', {name:'Add tax'});
  await p.evaluate(() => {
    window.pulses = [];
    Object.defineProperty(navigator, 'vibrate', {configurable:true, value: duration => window.pulses.push(duration)});
  });
  await toggle.dispatchEvent('change');
  assert.deepEqual(await p.evaluate(() => window.pulses), []);
  await toggle.tap();
  assert.deepEqual(await p.evaluate(() => window.pulses), [12]);
  assert.equal(await p.textContent('#total'),'1,356.14');
  await p.evaluate(() => Object.defineProperty(navigator, 'vibrate', {value:undefined}));
  await toggle.tap();
  assert.equal(await p.textContent('#total'),'1,179.25');
});

test('one total and both per-gram prices update with karat and making fee', async t => {
  const p = await phone(t, {usdPerGram:432.5051 / 3.75});
  await p.fill('#grams','27.4');
  await p.tap('label[for=sar]');
  await p.waitForFunction(() => !document.querySelector('#spot').disabled);
  assert.equal(await p.locator('.total').count(),1);
  assert.equal(await p.inputValue('#making'),'37.50');
  assert.match(await p.innerText('label[for=spot]'),/^Pure gold \/ g/);
  for (const [karat, gold, combined, total] of [[21,'378.44','415.94','11,396.81'],[24,'432.51','470.01','12,878.14']]) {
    await p.tap(`[data-karat="${karat}"]`);
    assert.equal(await p.innerText('#gold-rate-label'),`${karat}K gold only`);
    assert.equal(await p.innerText('#gold-rate'),gold);
    assert.equal(await p.innerText('#unit-rate'),combined);
    assert.equal(await p.innerText('#total'),total);
    assert.equal(await p.inputValue('#spot'),'432.51');
  }
  assert.match(await p.innerText('#effective'),/With making fee/);
  assert.equal(await p.locator('#effective .riyal:visible').count(),2);
  await p.fill('#making','0');
  assert.equal(await p.textContent('#unit-rate'),'432.51');
  assert.equal(await p.textContent('#total'),'11,850.64');
  await p.fill('#making','');
  assert.equal(await p.innerText('#gold-rate'),'432.51');
  assert.equal(await p.isVisible('#unit-rate'),false);
  assert.equal(await p.innerText('#total'),'–');
  await p.tap('#making-edit');
  await p.fill('#grams','');
  assert.equal(await p.innerText('#gold-rate'),'432.51');
  assert.equal(await p.innerText('#unit-rate'),'470.01');
});

test('effective rate, timestamp and one-tap purity stay usable on a narrow phone', async t => {
  const p = await phone(t);
  assert.equal(await p.locator('#unit-rate').count(),1);
  assert.equal(await p.textContent('#unit-rate'),'126.39');
  assert.match(await p.innerText('#spot-state'),/Live.*\d+:\d\d/);
  await p.tap('[data-karat="24"]');
  assert.equal(await p.textContent('#unit-rate'),'143.02');
  await p.selectOption('#karat','14');
  assert.equal(await p.textContent('#unit-rate'),'87.60');
  assert.equal(await p.innerText('#other-karat'),'14K');
  await p.tap('[data-karat="21"]');
  assert.equal(await p.textContent('#total'),'1,179.25');
  await p.tap('label[for=pkr]');
  await p.waitForFunction(() => !document.querySelector('#spot').disabled);
  assert.equal(await p.textContent('#total'),'326,581.55');
  assert.equal(await p.textContent('#unit-rate'),(126.393375*276.94).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}));
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight));
  await p.fill('#spot','0');
  assert.equal(await p.isVisible('#unit-rate'),false);
});

test('old quotes are dated, not marked live; manual edits hide their timestamp', async t => {
  const p = await phone(t,{age:86400000});
  assert.match(await p.innerText('#spot-state'),/Last known.*\d+:\d\d/);
  await p.fill('#spot','100');
  assert.doesNotMatch(await p.innerText('#spot-state'),/\d+:\d\d/);
});

test('USD overflow has a distinct weight error only with valid rates', async t => {
  const p = await phone(t);
  await p.fill('#grams','1e308');
  assert.equal(await p.textContent('#total'),'–');
  assert.match(await p.innerText('#weight-hint'),/too large/i);
  assert.equal(await p.getAttribute('#grams','aria-invalid'),'true');
  await p.fill('#spot','0');
  assert.equal(await p.getAttribute('#spot','aria-invalid'),'true');
  assert.equal(await p.getAttribute('#grams','aria-invalid'),'false');
  assert.equal(await p.textContent('#weight-hint'),'');
  await p.tap('#spot-edit');
  assert.match(await p.innerText('#weight-hint'),/too large/i);
  await p.fill('#grams','0');
  assert.match(await p.innerText('#weight-hint'),/greater than zero/i);
  await p.fill('#grams','9.33');
  assert.equal(await p.textContent('#weight-hint'),'');
  assert.equal(await p.textContent('#total'),'1,179.25');
});

test('a finite USD total can overflow in PKR and recover in USD', async t => {
  const p = await phone(t);
  await p.fill('#grams','1e305');
  const usd = await p.textContent('#total');
  assert.notEqual(usd,'–');
  await p.tap('label[for=pkr]');
  await p.waitForFunction(() => !document.querySelector('#spot').disabled);
  assert.equal(await p.textContent('#total'),'–');
  assert.equal(await p.getAttribute('#grams','aria-invalid'),'true');
  assert.match(await p.innerText('#weight-hint'),/too large/i);
  await p.tap('label[for=usd]');
  assert.equal(await p.textContent('#total'),usd);
  assert.equal(await p.getAttribute('#grams','aria-invalid'),'false');
  assert.equal(await p.textContent('#weight-hint'),'');
});

test('manual USD works offline, unavailable FX never shows a converted estimate', async t => {
  const p = await phone(t,{offline:true});
  assert.equal(await p.textContent('#total'),'–');
  await p.fill('#spot','100');
  await p.fill('#grams','2');
  assert.equal(await p.textContent('#total'),'195.00');
  await p.tap('label[for=sar]');
  assert.equal(await p.textContent('#total'),'–');
  assert.equal(await p.isVisible('#unit-rate'),false);
  await p.fill('#grams','1e308');
  assert.equal(await p.getAttribute('#grams','aria-invalid'),'false');
  assert.equal(await p.textContent('#weight-hint'),'');
  await p.fill('#grams','2');
  await p.tap('label[for=usd]');
  assert.equal(await p.textContent('#total'),'195.00');
});
