# Stock Price attribution

This independent, unofficial recipe implements behavior of [TRMNL Stock Price](https://github.com/usetrmnl/plugins/tree/e6d44ada902ceaea6746b18df3d1ae9024a9bd14/lib/stock_price). Credit for the reference design goes to TRMNL, Ryan Kulp and the contributors to usetrmnl/plugins. No endorsement is implied.

The [Ruby implementation](https://github.com/usetrmnl/plugins/blob/e6d44ada902ceaea6746b18df3d1ae9024a9bd14/lib/stock_price/stock_price.rb) informed routing, symbols, currencies, output fields and settings. The [four views and seven partials](https://github.com/usetrmnl/plugins/tree/e6d44ada902ceaea6746b18df3d1ae9024a9bd14/lib/stock_price/views) informed the content, order, limits and size transitions. Those 12 files matched master at review time. The public example does not contain all of the surrounding Rails application.

The [repository description](https://github.com/usetrmnl/plugins) and [issue 9](https://github.com/usetrmnl/plugins/issues/9) suggest open-source intent. A follow-up in the issue questions which repositories the MIT statement covers. We did not establish an explicit license for the reference plugin or its [ticker lookup](https://github.com/usetrmnl/plugins/blob/e6d44ada902ceaea6746b18df3d1ae9024a9bd14/lib/stock_price/db/data/ticker-name.json). No upstream license is assumed.

The JavaScript is independently written. The Liquid, CSS, fixtures and packaging adapt the local project's independent draft. Functional identifiers, symbol lists and provider field names are used for interoperability. Examples contain fictional prices and rates. Short labels are independently supplied. Neither recipe bundles upstream Ruby, ERB, ticker data, icons, server or runner code. The small bar mark is CSS.

The target is [LaraPaper 0.52.1](https://github.com/usetrmnl/larapaper/tree/0.52.1), with its own [license](https://github.com/usetrmnl/larapaper/blob/0.52.1/LICENSE.md). Its unchanged Node runner was used separately for offline testing. No redistribution license is selected here. Check permissions for any additional materials and data you use.
