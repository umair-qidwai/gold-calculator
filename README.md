# Gold Calculator

Upload `index.html` to your website’s document root or a folder such as `/gold/`. The file includes the UI and calculator. No build, server-side app, Google account, or API key is required. For a local preview run `python3 -m http.server --bind 127.0.0.1 8000` in this folder and visit `http://127.0.0.1:8000`.

## Pricing

The before-tax formula is copied from the shared Gold sheet (`Sheet1!B3`): `grams × (24K spot USD/g × karat ÷ 24 + making charge USD/g)`. The default making charge is $10/g. At $133.021/g spot, 9.33 g of 21K comes out to $1,179.25 before tax. Turn on **Add tax** to apply an editable rate (15% by default) to the gold and making subtotal. Tap any rate to override it, or use its reset icon to restore the live or default rate. Overrides and the tax toggle reset on reload.

The [free Gold API XAU endpoint](https://gold-api.com/assets/gold) returns USD per troy ounce. The browser converts it to USD per gram, checks about once a minute while the page is visible, and labels old or cached quotes “Last known.” If the feed is unavailable, you can still enter a manual spot price. Weight, karat, and overrides stay in the browser.

USD is the base currency. [Frankfurter](https://frankfurter.dev/) provides dated FX reference rates for SAR and PKR. The total and both per-gram rates convert together; an override entered in either currency is converted back to USD so it follows you across tabs. If FX is unavailable, USD still works. The embedded Saudi riyal mark follows the [Saudi Central Bank's published artwork](https://www.sama.gov.sa/en-US/Currency/SRS/Pages/Guideline.aspx).

Manual USD spot prices allow up to 3 decimal places. Making fees, the tax percentage, and spot prices in SAR and PKR allow up to 2. Extra trailing zeros are fine, but `0.004` is not a valid fee. Use a dot for decimals; a single comma followed by one or two digits also works. Grouping takes precedence: `32,425` means 32425. Invalid rates show an inline message and hide the estimate until corrected or reset, unless the invalid rate is for tax and tax is off. The two prices per gram show the selected karat's gold-only rate and its rate with making fees and any enabled tax. The total uses unrounded rates. Gold timestamps use the browser’s local time.

Enter a weight greater than zero. If the USD or converted total overflows, the calculator shows “Weight is too large to calculate the total.” Invalid rates and missing FX are reported separately, not as weight errors.

## Tests

Run `node --test calculator.test.mjs` for calculations and header checks. To run the optional phone tests with Node 22+ and installed Chromium, from the repository root:

```sh
tools=$(mktemp -d)
npm install --prefix "$tools" --ignore-scripts playwright-core@1.56.1
NODE_PATH="$tools/node_modules" CHROMIUM=/usr/bin/chromium node --test browser.test.cjs
```

The browser tests use deterministic market data and enforce the generated security policy. Playwright is only a test tool, not deployed.

## Cloudflare deployment

Use the existing `gold-calculator` Worker in Umair's Cloudflare account. In **Settings > Builds**, connect this repository with `main` as the production branch and previews disabled. Use `npx wrangler deploy` as the deploy command and leave the CI build command blank. Wrangler runs the unit tests and `node build.mjs` to stage only `index.html` and Cloudflare’s `_headers` configuration in `dist/`. Always rebuild after editing: the security policy pins the exact inline script and stylesheet. Serving the HTML alone does not set these HTTP headers. The custom domain is `gold.umairqidwai.com`.
