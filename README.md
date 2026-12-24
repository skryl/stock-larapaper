# TRMNL Stock Price for LaraPaper 0.52.1

An independent JavaScript port of [TRMNL’s official Stock Price plugin](https://github.com/usetrmnl/plugins/tree/e6d44ada902ceaea6746b18df3d1ae9024a9bd14/lib/stock_price). It uses LaraPaper’s built-in **local** provider. No separate PHP or HTTP transform service, custom server endpoint or Twelve Data account is needed.

**Verified offline.** The JavaScript passed fixture tests in the tagged Node runner. No LaraPaper instance, PHP importer, Liquid renderer, device or live provider was exercised. The ZIPs follow the tagged importer’s source contract. Actual import and live results remain unverified.

| Choose a ZIP | What it does |
| --- | --- |
| [stock-price-mock.zip](dist/stock-price-mock.zip) | **Visual preview only.** Static fictional JSON and four Liquid layouts. No transform, polling, keys, or market requests. |
| [stock-price-js.zip](dist/stock-price-js.zip) | **Local JavaScript recipe.** Starts in offline Demo mode. The optional Providers mode requests quotes and may consume paid quotas. |

## Import and preview

1. In LaraPaper, open **Plugins & Recipes → Add … → Import Recipe Archive**. Choose the original ZIP and click **Import**. Each ZIP omits the plugin ID, so importing again creates another recipe. No playlist change is required for preview.
2. For the mock, open **Stock Prices (MOCK DATA)** and click **Preview**. Use the adjacent menu for Half-Horizontal, Half-Vertical and Quadrant. Full should show AAPL and SPX on the left, XAU and MSFT on the right, plus **MOCK DATA**. The quadrant shows the first three.
3. For a dense mock, replace **Data Payload** with the whole [12-entry fixture](tests/fixtures/mock-12.json), save and preview again. The final entry is intentionally unsupported. Restore the [four-entry fixture](tests/fixtures/mock.json) the same way. This preview only checks saved data and markup.
4. For the JS ZIP, open **Stock Prices (Local JS)**. Confirm **Data Strategy → Static** and **Transform → JavaScript**. The existing server must already offer the local provider and Node.js **24+**. Check **Configuration Fields** and keep **Demo**, `AAPL, SPX, XAUUSD, MSFT`, USD and extended hours **No**. Leave the keys blank.
5. Choose **Data → Run transform now** to store results, then **Preview**. Before the first run, a message asks you to run the transform. The Transform tab’s **Run** button tests code without saving the result. Static Preview uses the saved payload. Save configuration changes before running. See [editor actions](https://github.com/usetrmnl/larapaper/blob/0.52.1/resources/views/livewire/plugins/recipe.blade.php#L783-L859) and [persisted refresh](https://github.com/usetrmnl/larapaper/blob/0.52.1/resources/views/livewire/plugins/recipe.blade.php#L1697-L1704).

Demo has fictional prices for AAPL, MSFT, SPX, VIX, NVDA, GOOG, TSLA, IBM, AMZN, META, BRK-B, HG and all four USD metal pairs. Other demo entries show Unsupported. Demo uses fixed exchange rates and adds one fictional USD to non-metal prices when extended hours are enabled. Both demo and mock are labelled **MOCK DATA**.

## Optional provider configuration

Only select **Providers** on a trusted installation with network access and appropriate subscriptions. Review [the script](src/transform.js) and [settings](src/settings.yml) first. The operator must allow transform networking and outbound HTTPS to the hosts in use. There is no credential or server setup in either ZIP.

| Data | Request and configuration |
| --- | --- |
| Stocks | [Market Data delayed quotes](https://www.marketdata.app/docs/api/stocks/quotes/) at `api.marketdata.app/v1/stocks/quotes/`. Enter the raw `marketdata_token` in **Market Data token**. The script supplies [Bearer authentication](https://www.marketdata.app/docs/api/authentication/). |
| Indices | Same token at `api.marketdata.app/v1/indices/quotes/{symbol}/`, as routed by the [reference backend](https://github.com/usetrmnl/plugins/blob/e6d44ada902ceaea6746b18df3d1ae9024a9bd14/lib/stock_price/stock_price.rb#L122-L126). **Current endpoint availability, entitlement and coverage are unconfirmed.** |
| Metals | [Gold API](https://gold-api.com/docs) at `api.gold-api.com/price/{metal}`. No key is sent. For example, XAUUSD in USD needs neither credential. |
| Non-USD display | [currencyapi latest](https://currencyapi.com/docs/latest/) at `api.currencyapi.com/v3/latest?base_currency=USD&currencies={code}`. Enter `currencyapi_key` in **Currencyapi key**. The script sends the `apikey` header. USD uses rate 1 without a request. |

Save the configuration, run a persisted refresh and inspect the payload and timestamp. Start with one instrument. The UTC label is the **transform run time**, not the time of the quote. Quotes may be delayed. Providers mode never substitutes fictional prices if a request fails.

The script checks required keys before requesting data, separates initial request headers by host, and excludes credentials and raw errors from its output. It cannot read server environment secrets. The [password control](https://github.com/usetrmnl/larapaper/blob/0.52.1/resources/views/livewire/plugins/partials/config-field.blade.php#L60-L65) masks a [stored configuration value](https://github.com/usetrmnl/larapaper/blob/0.52.1/resources/views/livewire/plugins/config-modal.blade.php#L101-L124). Configuration is accessible to transform and template code, including in Demo. Only use trusted authors and rendering infrastructure. LaraPaper controls HTTP redirect behavior. Avoid sharing real keys, configuration snapshots or request logs.

### Limits on live parity

- **Networking can be disabled.** With `TRANSFORM_ALLOW_NETWORK=false`, local fetch rejects. The recipe reports this and returns no quotes. Static transforms receive no previous data or polled responses. Changing the strategy to Polling would require redesigning input and credentials. The script rejects that strategy.
- **Time is shared.** LaraPaper performs transform requests serially within a default five-second run. Even a single slow provider may cause a timeout. There is no separate cross-run quote or FX cache like the one suggested by the Ruby code. Repeated symbols share one lookup per execution.
- **Quota risk.** The imported 15-minute refresh value does not rate-limit static transforms. [Static transforms are always stale](https://github.com/usetrmnl/larapaper/blob/0.52.1/app/Models/Plugin.php#L362-L381), so [rendering can trigger another run](https://github.com/usetrmnl/larapaper/blob/0.52.1/app/Actions/RenderPluginImage.php#L28-L38). Editor test runs can also incur charges. A run may request up to 12 quotes plus one FX rate, including symbols hidden in smaller layouts. Provider billing can count symbols separately.
- **Stock requests** defaults to one grouped request for multiple distinct stocks. Replies are matched by symbol. Missing members and unassignable batch errors show Unavailable. Use **One request per stock** to isolate bad symbols and follow the example’s single-symbol routes. This costs more time. Indices and metals are always requested individually. There are no retries. A failed FX lookup stops the run before quotes.
- **Failures.** A returned message or unavailable row replaces previous data on a persisted run. A runner failure or timeout can leave [the previous static payload](https://github.com/usetrmnl/larapaper/blob/0.52.1/app/Models/Plugin.php#L603-L610) visible. Check the editor for a transform warning and verify the displayed timestamp.

## Reference behavior and differences

- **Symbols** come from `symbol`. Commas or newlines split entries. The script trims, uppercases, drops blanks and keeps the first 12 including repeats. The base parser is absent from the public reference. This port accepts 1–32 characters beginning with an ASCII letter or digit, followed by letters, digits, dots, spaces or hyphens. Bad syntax within the limit stops the batch.
- **Indices** are DJI, IXIC, MXACW, MXEA, MXEF, MXUSA, OEX, RUI, RUT, SPESG, SPX, VIX, XND, XSP and XWLD.
- **Metals** are XAUUSD (gold), XAGUSD (silver), XPDUSD (palladium) and HGUSD (copper). Display omits USD, uses the reply name and shows N/A for change. The reference’s Ruby substitution returns nil when nothing is replaced. Bare XAU, XAG, XPD and HG therefore use the stock route. This port recognizes exact pairs only.
- **Stocks** cover all other syntactically valid symbols, subject to provider support. Only `extended_hours: 'yes'` requests extended quotes for stocks and indices. No exchange clock runs locally.
- **Names** use 11 short independent labels. Missing labels stay null. The upstream ticker database and icon are excluded because licensing is unclear. Add your own stock/index labels in **Custom ticker names** as a JSON object, e.g. `{"SPX":"S&P 500","BRK-B":"Berkshire B"}`. Maximum 16 KiB total and 256 UTF-8 bytes per name. See [attribution](PROVENANCE.md).
- **Prices** use Market Data’s last trade or the metal price, assume USD, convert and round to two decimals. Change is the fractional daily change multiplied by 100 with one or two decimals. Missing change displays N/A. Explicit single-symbol error/no_data responses on HTTP 200, 203, 400 or 404 retain the reference’s zero, empty change and `SYMBOL_NOT_SUPPORTED` in data. The UI says Unsupported. Malformed data, authentication failures, rate limits and transport errors generally give Unavailable. A real zero remains a price.
- **Currencies** are USD $, CAD $, CLP $, CHF ₣, CNY ¥, EUR €, GBP £, INR ₹, JPY ¥, KRW ₩ and ZAR R. EUR uses `€1.234,56`. Others use comma grouping and decimal point. Grouping is explicit here.

| View | Limit | Columns and size by visible count |
| --- | ---: | --- |
| Full | 12 | 1 XXL, 2 XL, 3 L, 4 M, 5–6 S, 7–12 XS. Two columns from 4. |
| Half-Horizontal | 6 | 1 XL, 2 M, 3–4 XS, 5–6 XXS. Two columns from 2. |
| Half-Vertical | 6 | 1–2 M, 3 S, 4 XS, 5–6 XXS. One column. |
| Quadrant | 3 | 1 M, 2 XS, 3 XXS. One column. |

Read down each column before moving right. Compact XS and XXS cards show symbol, change and price. Larger cards include names when available and a Daily Change label. The CSS approximates spacing and typography using grid and container units. It adds a CSS bar mark, currency and mock/run indicators. Long text may truncate. Pixel fit and browser compatibility need visual confirmation.

## Source checks for LaraPaper 0.52.1

The following contracts were checked at [tag 0.52.1](https://github.com/usetrmnl/larapaper/tree/0.52.1).

- [ZIP import](https://github.com/usetrmnl/larapaper/blob/0.52.1/app/Services/PluginImportService.php#L74-L198) finds `src/settings.yml`, full, shared and the three smaller Liquid fragments. It JSON-decodes a YAML **string** in `static_data`, normalizes select options and seeds new configurations from defaults. [Transform detection](https://github.com/usetrmnl/larapaper/blob/0.52.1/app/Services/PluginImportService.php#L375-L413) maps adjacent `transform.js` to `node`, caps code at 200,000 bytes and honors `serverless_language: none` as a skip. Multiple recognized files require disambiguation. The [UI ZIP limit](https://github.com/usetrmnl/larapaper/blob/0.52.1/resources/views/livewire/plugins/index.blade.php#L183-L193) is 10 MiB.
- [Provider configuration](https://github.com/usetrmnl/larapaper/blob/0.52.1/config/services.php#L49-L61) defaults to `local` despite the [guide](https://github.com/usetrmnl/larapaper/blob/0.52.1/docs/docs/usage/transform.md) listing unset. Check the effective setting. [LocalTransformProvider](https://github.com/usetrmnl/larapaper/blob/0.52.1/app/Services/Plugin/Transform/LocalTransformProvider.php) advertises only `node` if `TRANSFORM_NODE_BINARY` resolves to Node 24+. It starts a fresh process with empty environment, permission restrictions, 128 MiB default heap, separate buffer cap, five-second timeout and 1 MiB default cumulative process output limit including fetch messages. The output must also fit the app’s Livewire payload limit.
- The [runner](https://github.com/usetrmnl/larapaper/blob/0.52.1/app/Services/Plugin/Transform/runners/run_node.mjs) supports async `run(input)`, Intl, UTF-8 encoding, timers and a limited fetch bridge. No file access, subprocesses, native modules, usable require/import, process, sockets, dynamic string compilation, WebAssembly or shared state. This is a restricted runtime running as the application user.
- [TransformFetcher](https://github.com/usetrmnl/larapaper/blob/0.52.1/app/Services/Plugin/Transform/TransformFetcher.php) defaults to network enabled, accepts HTTP(S), GET/HEAD/POST/PUT/PATCH/DELETE, up to 20 requests, 50 header pairs per request, 1 MiB text request bodies and 5 MiB response bodies. Responses expose text/JSON, status and headers. The script uses only fixed HTTPS hosts and GET.
- [Static refresh](https://github.com/usetrmnl/larapaper/blob/0.52.1/app/Models/Plugin.php#L603-L627) calls the transform with an empty payload. [TransformService](https://github.com/usetrmnl/larapaper/blob/0.52.1/app/Services/Plugin/Transform/TransformService.php#L88-L141) injects `trmnl` and drops any returned `trmnl`. Settings are under `trmnl.plugin_settings.custom_fields_values`. Device fields are null, system and sensor data absent. See [sample input](tests/fixtures/input.json).
- [Polling](https://github.com/usetrmnl/larapaper/blob/0.52.1/app/Models/Plugin.php#L659-L730) resolves Liquid before splitting newline URLs and pools them using one verb, shared headers and POST body. One result is unwrapped, multiple use zero-based `IDX_n`, nonempty sequential arrays are wrapped in `data`, and failed requests can yield an error object. A polling transform sees this payload plus `trmnl`. Webhooks bypass transforms. Shared polling authentication is unsuitable for this mix of providers.
- [Liquid rendering](https://github.com/usetrmnl/larapaper/blob/0.52.1/app/Models/Plugin.php#L1042-L1075) exposes the returned object at the root and under `data`. The app prepends shared markup and supplies view wrappers. The script returns `tickers`, `currency_symbol`, `currency_separator`, currency, demo flag, UTC run label and message directly. Tickers contain symbol, name, price, change, formatted_price and status.

## Rebuild and verify offline

From this directory, using Node 24+ and Python 3. Packaging only needs the Python standard library. Static checks use PyYAML and the optional layout simulation uses Jinja2.

```sh
python3 -B tools/package.py
node --check src/transform.js
node --test tests/run.mjs
python3 -B tests/static_checks.py
python3 -B tests/layout_checks.py
unzip -t dist/stock-price-js.zip
unzip -t dist/stock-price-mock.zip
```

To rerun with an existing LaraPaper 0.52.1 checkout, point the test at its original runner. The test verifies the runner hash before execution and answers all fetch messages locally.

```sh
LP_RUNNER=/path/to/larapaper/app/Services/Plugin/Transform/runners/run_node.mjs node --test tests/run.mjs
```

**Results on Node 25.8.0** — syntax passed, 13/13 fixture tests passed in an isolated VM and again in the unchanged 0.52.1 runner. These cover both stock modes, all index and metal routes, header separation, currencies, errors, network refusal and demo snapshots. Four archive and source checks passed. Two layout checks passed across all 48 size/count combinations plus messages and escaping. They translate a subset of Liquid to Jinja for branch checks only. Both ZIP integrity checks passed.

Both recipe ZIPs are built from an explicit file list. The offline tests require no credentials, server changes or live market requests.
