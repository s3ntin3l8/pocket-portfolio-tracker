# Changelog

## [0.4.0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.3.0...v0.4.0) (2027-01-02)


### ⚠ BREAKING CHANGES

* **api:** with S3 storage (the default) the API no longer starts without a bucket. Set STORAGE_BUCKET, or STORAGE_PROVIDER=folder.

### Features

* **ai:** chat fallback provider before the first streamed text ([6a385d5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/6a385d5900d1f792cb71533d6b38a590d75c0911))
* **ai:** fallback provider for the vision task (storage, admin API, document parse) ([c73ad6c](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c73ad6c0b7c50f106f62edf575142bdec2cff723))
* **api:** book clean broker-sync transactions automatically, per connection ([dfce87b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/dfce87bc24711880495efa8e50c5ead5bbe08bc9))
* **api:** command-line password reset for a local account when no admin can sign in ([e2b0a8a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e2b0a8af116c43ad2ea662d86c081da53adfc4a6))
* **api:** document kind and depot opening date for the Documents coverage grid ([d211fc4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d211fc4897b3f29f4028a1d7eca0e7c9ca6a73f4)), refs [#1435](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1435)
* **api:** expected rest-of-year income on the year ledger's current year ([93c8336](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/93c8336e0915062cc23c1260a85e34100a567f6b))
* **api:** idle cash of depots outside the boundary on /networth byPortfolio ([87cdebe](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/87cdebed31be8e7f889a555ea01bfc9da1c8c081))
* **api:** interest rate per cash account for Reports › Savings ([ec88ec4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ec88ec468fb574d6ef72d0b319012e2ccca64288))
* **api:** keep the last data-check result for Settings ([f13e6b9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f13e6b9a10ef83489840f643952c8c8441bd830f))
* **api:** let a user delete their own account and data from the app ([f10faeb](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f10faebb1bb12354a13c57a35e73c459a7d894d7))
* **api:** monthly contributions CSV export for Reports › Savings ([1ec87e6](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1ec87e6bbfa730f32b8ce6959e679249970f43bf))
* **api:** start value and gain on the year in the year ledger ([7450cf2](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7450cf29e3ddd129a085a34f147e0e6ff49f088e))
* **imports:** tell exact same-record matches apart from economic duplicates ([1e89805](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1e8980559b0e996632b3006a4a51f1b5589de287))
* **income:** per-instrument payment count and withheld tax on income events ([f938861](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f93886190838922434bab1dec3d3bf5bebf95b5f))
* **mcp:** expose fees and costs as a read tool ([bd45ba3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/bd45ba3fc04c57110b07b2af2d020a7ed3061963))
* **mcp:** expose the German tax year summary as a read tool ([b9688ed](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b9688ed521d5e689c6ed1e53f3905f019f81c5ea))
* optional Postgres add-on and a self-hosting guide for the Docker stack ([b8bcbee](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b8bcbee11448f02990c02432d663fec2ad125894))
* **tax:** per-year depot FSA allocation for past-year German figures ([97f6abf](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/97f6abf4333743f413254bd7fcee698c1d6a5132))
* **tax:** per-year holder tax settings for past-year German figures ([75c8ffc](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/75c8ffc23d9f2e836f95d7554f425a4f12321acb))
* **tax:** per-year tax settings for past-year German figures ([d91e1bb](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d91e1bb04d8359f02b93d1fb5ac435b00217c749))
* **web:** Activity's Export CSV downloads the complete server export for the current filters ([6a74586](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/6a74586cede7c99b74f3a6f76b8fbd9bfdf30a5f))
* **web:** animate the height of collapsible sections ([69837e5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/69837e526437961d308eca9c26ee94fd7dd31c3c))
* **web:** animate the remaining state-driven collapsible disclosures ([9106b60](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9106b600213a8de6e796c2f364a33938839e8df4))
* **web:** documents coverage grid reads document kind and depot opening date ([9d0c4d4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9d0c4d4dfc6dac6aec98146dff089b15757240c1))
* **web:** Export CSV button on Reports › Savings ([ef62596](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ef62596afe035dce81103fe82eb395ecf9c85dc9))
* **web:** fallback provider and model picker per AI task on /admin/ai ([9d4ee36](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9d4ee36aa2aee6fdb2d65c0e7703c0337c4e0218))
* **web:** last update on the one-depot Holdings total ([748b9f7](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/748b9f7d51cfb3c340d71b080ea21ab631c9964a))
* **web:** late jobs in the Settings Server status ([e92c303](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e92c3031fa9cc9ad49d48a5ffd037c4e09d40c42))
* **web:** native pickers for the Settings switches on phones ([f272485](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f27248534a3c29e34fd63d9e7499b53977c2c5d9))
* **web:** new-cash what-if on the Insights rebalancing card ([c2786ae](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c2786ae7759a8edd86f5c575ecef4d1410bdc0b9))
* **web:** offer more than IDR, USD, EUR and SGD in the currency pickers ([9ee471e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9ee471e717801c4c89dad1da2f178ee99caec41a))
* **web:** phone Settings hint buttons and household total ([11f2945](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/11f294533b6b885c852c735c156eabad18762623))
* **web:** show and edit a document's kind on the Documents detail sheet ([1b4e08a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1b4e08abbbd172f96bd6c5f9bb5d71b710ef29fb))
* **web:** show each job's run history on Admin › Jobs ([538d5fa](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/538d5facf64adac50406e52dbefb7a60254c64ba))
* **web:** show the admin audit log on an Admin screen ([4d057f6](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4d057f6a3dc8b625edfec5666a97b130d9fa7408))
* **web:** sliding selected pill for Tabs and ToggleGroup ([e8e5814](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e8e5814ae536ab865e801ad5a2e875c0f73286f8))
* **web:** start value, contributed and gain bar in the year sheet ([5413a60](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5413a604d799483eccba0ab5fc348aab5e186167))
* **web:** tighten the Holdings hero on phones ([ae015ec](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ae015ecd9428d3072bd96feb30bb946ce480c315))
* **web:** toggle to book synced transactions automatically per connection ([1966ad6](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1966ad698c421fef19b6683abbbe9bb9faeced69))


### Bug Fixes

* **api:** a manual broker sync that the queue drops no longer leaves the connection stuck on syncing ([06c7c00](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/06c7c001ab064c2982688ef3daafce0d26d5a025))
* **api:** an empty depot no longer blanks the period P&L of the whole /networth scope ([c3e0935](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c3e0935be385789195afa69585135667c116fccb))
* **api:** answer invalid input on write and year-filtered routes with 4xx instead of 500 ([6516006](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/6516006b874238894eaf15160684713e9173af53))
* **api:** apply and return a depot's merger corporate action only inside that depot ([338912f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/338912f90b273990a486c54d6e5a88e03f696444))
* **api:** benchmark correlation is null when it cannot be measured ([47e11fe](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/47e11fea67618769a8a0d912dfae2a683da42d26))
* **api:** default folder-storage download links to the web proxy in the production stack ([bc4e000](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/bc4e000b974b553ac73e19c04f4012a39cd6c41b))
* **api:** delete a merger's corporate action with its legs, lock leg re-date and reassign ([ef778da](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ef778da2b8690c69e4c578fc314fd415a54c0f14)), refs [#1805](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1805)
* **api:** deleting a depot keeps receipts still used by transactions in another depot ([b692179](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b692179ec0bc633bb076dd24205d609b1d5af6fe))
* **api:** GET /quotes prices a catalog instrument with its own asset class and currency ([354a353](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/354a353a1532527cb59f8ab27b0c188367bf4f4b)), refs [#1803](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1803)
* **api:** gold report and income yields use the saved cost-basis mode ([92d837c](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/92d837c55f39184ac8f56e436ce09094c286b1df))
* **api:** Insights period movers date the start close at the period boundary, not its own date ([a357070](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/a35707027ce5c1035c2da68e96b4a7fa9aec81b3)), refs [#1670](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1670)
* **api:** instrument history and lookup spend provider quota under a read-scoped credential ([ab25731](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ab25731f58b77ace4bd43ca12f0abe45a8630471))
* **api:** instrument input accepts a percent or negative coupon rate and a negative face value ([ff237e1](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ff237e14651980b4296cfd566c045947a20eca2d))
* **api:** intraday snapshot job keeps going when one portfolio's valuation throws ([7fa40e7](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7fa40e7b67dd031b6d7f7c16a49681f6d9fe1c91))
* **api:** log the failures that silently change storage, provider keys, recomputes and sync cleanup ([0d08464](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0d08464a47c8e05088d0368d1c0fb39c67076e9c))
* **api:** make folder storage usable in the production compose stack (env passthrough and a volume) ([8a7b78d](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8a7b78d452475e42303ddceda7b446b010478500))
* **api:** one broker connection that throws no longer aborts the sync sweep for the others ([77d1783](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/77d17837d021fb0263c5c3fd15bc5b66508bec31))
* **api:** order transaction lists by (executedAt, id) so pages never repeat or skip rows ([6e36fe2](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/6e36fe2d82813254612e4f1ffa14e589473e53e2))
* **api:** parse the gold-price pages with parse5 and drop cheerio ([#1929](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1929)) ([5722f8e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5722f8e5ea516f5587bdd804d9ece01be531734b))
* **api:** pass the documented FX, NAV, gold-buyback and Ollama settings to the API container ([7ffb965](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7ffb965f3ee1b4c66b505cdca3246bfd29409e32))
* **api:** rate-limit unverified Bearer values per IP instead of one bucket per value ([aa6a249](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/aa6a2490a04143bfda11642af03116a71a7adf62))
* **api:** read TRUSTED_PROXY_CIDRS, LOG_DIR and LOG_LEVEL after the .env file is loaded ([6dd9125](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/6dd9125e77c17b2ec405e964ba07bc097ae04abe))
* **api:** read-scoped credentials value holdings from cached quotes only ([46ec2e9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/46ec2e9108e075abf0c98b633de5638a8c951367))
* **api:** reassigning transactions moves their documents to the target depot ([2f3d12c](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2f3d12c853037c68094734bb9c77141648a03216))
* **api:** rebuild a depot's stored snapshots when its cash boundary changes ([59c9561](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/59c9561a9c7ef67648981c1b1a7233f199ea4d61))
* **api:** refuse merge and archive of a merger leg ([95c1e41](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/95c1e417a2a2e7931fbf5881968089f78a51fc68))
* **api:** refuse restoring an archived price-0 transfer_in without a cost basis ([4a16beb](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4a16beb353b9cbf986c78d9f215fd55d33717432))
* **api:** refuse S3 storage without a configured bucket ([#1938](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1938)) ([21edab9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/21edab939721045ae524c6c5f5cc3d2563b09c54))
* **api:** resolve the open CodeQL alerts ([#1925](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1925)) ([3c41b07](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3c41b07484e95ce826af6350e00089a2bb2c6890))
* **api:** retry a broker connection after a failed sync instead of leaving it in error for good ([913a32a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/913a32aee35e044eecab5a295b8b027b45a5d70a))
* **api:** sanitise the filename in Content-Disposition when S3 storage re-keys a document ([623df11](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/623df112faff580d774bd1ac628cec52d2bf98a0))
* **api:** search lists owned instruments before the limit; picker pages on a unique order ([d8fde8a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d8fde8a51d247d3ce9ab4e2eb346f0c20befdbf7))
* **api:** stop booking installments for a financed contract whose rows were deleted ([7b4d40c](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7b4d40c27ee02e8e33d0dbd555f7361c6fab90de))
* **api:** synthetic backfill closes read as a measured 0% period move ([55081a7](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/55081a71d9ddaa1c0e15d3f1504ec79d8ee6a400))
* **api:** time out every outbound fetch outside packages/market-data, incl. the IBKR Flex client ([97ba228](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/97ba228ef6f2e26dd29484b8a8bb09bfc728bf06))
* **api:** transaction input accepts a negative quantity and books a null date at 1970 ([1a8bf99](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1a8bf99900377a3d50906baf694c0b141997b36c))
* **backfill:** gold buyback proxy writes no prices without a spot candle dated today ([05319be](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/05319be086bb9f91fff7b117857d8d498a11e581))
* **core:** a sale after a taxable merger withdraws the invested money, not the stepped-up basis ([503da83](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/503da8397b53d7898a5db88f36e500bb18de89c9))
* **core:** allocation shares exceed 100% when a cash-inside depot has negative cash ([a20c15e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/a20c15e86782c9561325ec55b4d1aa4e3816469c))
* **core:** coupon dates drift for month-end bond maturities ([c2f8e1d](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c2f8e1d61089e96e04968a92d49c12b153c13e9a))
* **core:** total-paid cost basis keeps all financing on a sold holding and the trade log drops it ([c52a5d7](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c52a5d75e68f8660969ef9f8f20cad090525005a))
* **core:** transactions with the same timestamp are folded in database row order ([f410b77](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f410b77eb18c46739a096190283e271a388429f6))
* **demo:** a demo left running past the FX carry-forward window drops FX legs on the hero ([f42c66f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f42c66f97e293eebce81d380d116e84707d30f44))
* **demo:** instance tests open terminal windows and fail on Windows ([70e1879](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/70e18791a00d6708b4931552457e0aea70112932))
* **demo:** make dev-setup work on a fresh clone by building the workspace packages before seeding ([3303613](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3303613439b5fa95ffe7d8ca8d03679cc15ead78))
* **demo:** seed transactions and instruments with fixed ids ([e21aff9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e21aff979234c88afdaac9b21096e4176689b7f8))
* **history:** all-portfolios TWR books a large buy into a near-empty depot as market gain ([98e149a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/98e149aabf91569f556cff63dabc4c32aee8f014))
* **history:** clear derivation caches when a snapshot job finishes ([38bbb3a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/38bbb3a10094376fce374cc67c16645038b53ee4))
* **ibkr:** a reverse split or a cancelled trade no longer becomes a draft that adds shares ([7cc1230](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7cc1230bdd23ef33cd9e36210ef0139f8e331eb4))
* **ibkr:** accept ibkr as a transaction source and keep provenance on edit ([59479f3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/59479f374257c0edc1f3710a1d6a9a07b2d9e306))
* **ibkr:** show why an IBKR connection is in error and offer a retry in the connect card ([ff7812a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ff7812a7befba9be723f894af0a11e5b291d2f8b))
* **ibkr:** stop mapping currency conversions as equity trades and apply the contract multiplier ([3dbe21d](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3dbe21d4d53b9497722b41d9b09d22d17176a688))
* **ibkr:** withholding tax is no longer dropped or sign-flipped when pairing it with dividends ([1971550](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/197155077c4d83ef5a8963ccc4257eefaf61984f))
* **imports:** a failed load of the import review shows a retry state instead of redirecting away ([9b65e13](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9b65e13b33a18f539af0d03239b84d5cea753068))
* **imports:** a look-alike unconfirmed row no longer blocks a whole broker sync batch ([699faa3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/699faa327ca3389d449e8dde66c03061d5a272ed))
* **imports:** accept uploads by their magic bytes and never serve a stored file inline ([9abe924](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9abe9248a2e21cebf06953f5b6e1ee6ec4d426b8))
* **imports:** bound the PDF text parsers so a crafted PDF cannot block the event loop ([b692032](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b69203277758fdb8b07aa31177fc897d47fe78fe))
* **imports:** broker sync no longer merges a new broker event into a look-alike row of the same broker ([ae09f5b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ae09f5bd7ae814ea63fbc4cc7d24294f36fcf676))
* **imports:** DKB cash rows that share a long number or are identical no longer collapse into one ([ce3f73b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ce3f73b1d1906478f62c842b96bd8b0ec8b178fb))
* **imports:** identify uploaded files by SHA-256 instead of a 32-bit hash ([73056a5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/73056a5671d5ba63090bd996cbfbad0120496ae4))
* **imports:** keep the import review's unsaved edits when the page is reloaded or remounted ([102f2f3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/102f2f3bc4812da263dfcdd3a16e1f432ffb0b2d))
* **imports:** materialize locks the import row and refuses non-draft imports ([c33d658](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c33d658a01aca40c41a6ad21ac48c028b38d88e6))
* **income:** apply the special-dividend amount band to the rest-of-year tax forecast ([5bef089](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5bef089e4f73924129dac0ef16fbaa93c030421d))
* **income:** expand next year's forecast group in the payments timeline by default ([c3e896b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c3e896bf972e2cc5bb9099a8484ec70401fd0683))
* **income:** load older years of the payments timeline in the current scope ([8c956a7](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8c956a75089ff3b3a6e8fd6d80584d47af8e5330))
* **income:** trailing yield reads the raw price instead of the row's net income amount ([db1bfc4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/db1bfc445d422b6cc88ce33cbe649887ca8eb017))
* **insights:** allocation target editors keep and offer targets for buckets that are not held ([6415e0e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/6415e0e040712e5b3ed31345100f2426e9818ce1))
* **market-data:** do not cache a failed symbol lookup as "not found" until restart ([2390a29](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2390a2981c7a4bc37cb3835a78bd2ea8ec446486))
* **market-data:** use the provider quote time as asOf instead of the fetch time ([31a8fa3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/31a8fa39ed0805fb9313263a0cfbf3870100e24a))
* **tax:** apply the foreign-tax credit to the KapESt before church tax and Soli ([18201a0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/18201a0301f39bcb37ea923f61e28ecceea32dbb))
* **tax:** estimated Vorabpauschale applies the purchase-year reduction to a depot transfer ([adf729b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/adf729bac0e58132f7b2c72aab32f853314bbe83))
* **tax:** Harvest opens the Sell for the suggested depot with an exact quantity ([494482e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/494482eace348c1322ed6160486b05c728029195))
* **tr:** an unparseable sync event is re-added to the import issues on every sync ([3d89df0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3d89df097a4ef7e12a6ba0e44a98fb35a7aab5bb))
* **tr:** sanitise backfill-documents failure text for non-admins ([7d251aa](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7d251aa407fc120796eabc7944366b9a69ece69f))
* **visual:** drop the phone-hidden Depots wait from holdings-person ([#2049](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/2049)) ([c6c9a2f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c6c9a2f489e2a88b159d4b030a2801588b523343))
* **web:** Activity falls back to all portfolios when the scope names a deleted portfolio ([c7a2788](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c7a2788fe21d8b82a14fcfd807ee8c894ca29b58))
* **web:** add-by-hand phone scene scrolls by 2px between identical renders ([bd49362](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/bd4936222071b4378e777952516727f2f565bf09))
* **web:** admin add-user scene captures a varying scroll position behind the dialog ([661e357](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/661e3570cabf16cf4a11027662e7877c57c39636))
* **web:** an IBKR depot must not show or control the connection that belongs to another depot ([7ebd444](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7ebd444817feb53c518a823876bf0b43bca80ab9))
* **web:** close the transaction detail when assistant draft review finishes on phones ([af39e59](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/af39e59ad380fe5bcd3658278ec059d8d9b07945))
* **web:** Documents delete confirm sometimes does not open although the URL has ?delete= ([0f5a215](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0f5a2157e23c81cc15d17a22b321381094b2f183))
* **web:** fit the Activity selection bar and select every draft in one step ([23c575a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/23c575aef82e259951e244b4394cf53d7e010568))
* **web:** fix the new axe violations in the phone activity picker ([375b1e4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/375b1e471f4139152de36433b3031b4cda17c08f))
* **web:** investigate router.refresh on shallow URL params leaving the router stuck ([fb4042c](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/fb4042cce9e43c8d8d830abfea8b6f0d36ae6915))
* **web:** keep a transaction's time of day when it is edited ([db0224b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/db0224ba0152fcff7cfadc7dba567f4c64174db0))
* **web:** keep the keyboard closed when the assistant opens from Add on a phone ([#1926](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1926)) ([06a3823](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/06a3823e30efd1d7ca7a6e13dfab13a0f527b66a))
* **web:** keep the URL scope on the holdings map, search and after-save links ([339d3f1](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/339d3f118172f95113ec46cf86b9f4e9fd692b84))
* **web:** mark drafts clearly and name the Activity filters ([1ae22d7](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1ae22d7c949208822682bd197c1628d3837b6c65))
* **web:** move the remaining raw-text decimal inputs onto the locale-aware number field ([de14d78](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/de14d782c4215d2370bbc551852437225354ce2b))
* **web:** neutralise spreadsheet formulas in client-side CSV exports ([859f002](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/859f002281e2cfee46366887a20c188b2ea76324))
* **web:** price per unit and savings gain are unreadable on phones ([4e8feaa](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4e8feaab615e102641256aa19df16bd7d24bad93))
* **web:** reject state-changing backend proxy requests from another origin ([5ed3389](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5ed3389424c584ca34e09e57b3c0b8d1a52d59c2)), refs [#1807](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1807)
* **web:** repaint interactive blurred layers on resume (selection bar, income timeline header) ([b4e74dc](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b4e74dc06ca594a00e649cdc58ff749ad56665eb))
* **web:** report failed bulk delete, move and draft confirm in Activity and refresh the list ([d83b772](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d83b7721fe153fd5e2531f1b91ea2f1f103a7d4b))
* **web:** server loaders stop forcing purchase-price cost basis when no mode was passed ([82644d3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/82644d306e884e64beeda56f64aa2d723e6d5665))
* **web:** Settings and Documents show a failed read as a failure, not as an empty list ([1a2b949](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1a2b9491a38b13f30adf386bddae761cf4dfd583))
* **web:** shared locale-aware number field for the merger, split-ratio and gold payoff fee inputs ([12b6564](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/12b6564f4bb3071a6c9d84b30b33d6cbddb5b429))
* **web:** show a failed documents read on the Reports overview ([23dc64d](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/23dc64d41755ac1e21899465ced1050aa6eaf18f))
* **web:** show a transaction's date in the same calendar in the list, detail sheet and merge dialog ([f5f11ae](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f5f11ae02d11ad2c856e4088fb199c9621a01bf3))
* **web:** show an error on the Tax page when a holder's sales and income detail fails to load ([5ff9dcd](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5ff9dcd5b40cd2d254716fd8b2d9fc718895532d))


### Performance Improvements

* **api:** resolve the transaction lists' fee filter without a per-request id list ([04ede01](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/04ede01d0f3c7ce0ac34ccb0ade5cff1793a579c)), refs [#1427](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1427)
* **api:** skip price refresh and intraday snapshots while equity markets are closed ([16d67e3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/16d67e37eee84c10fe926d66958f362be42ed54c))

## [0.3.0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.2.11...v0.3.0) (2026-12-22)


### Features

* **api:** attribute trades to depots for the Realized P&L report ([60707be](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/60707be8c28d13c64b915258c9f9d8eb05bdbfa8))
* **api:** cache the assistant's tool list and instructions between model calls ([#1546](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1546)) ([e879951](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e879951c3a92380d695306370a859d3426098a69))
* **api:** close an assistant draft added by hand as added, not discarded ([#1506](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1506)) ([4c24c15](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4c24c150647b22b86f582525adaf0e7f4e431186))
* **api:** complete transactions export as streamed CSV ([#1424](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1424)) ([62c6e28](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/62c6e28cbebc69f3ac5a26e9cc579ca7d2dac999))
* **api:** draft summary on the assistant's propose result event ([#1483](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1483)) ([bab8e8f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/bab8e8fa8b4ae83cf30aa60c25ce11c8db98d53e))
* **api:** edit a stored document's tax year and depot ([3029693](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/302969326fd7c76badacc3df5568f56f27a2d339))
* **api:** fee kind per transaction, fee filters and per-year fee breakdowns ([#1428](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1428)) ([8a269bb](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8a269bbc27a60a21bcd06f76fa1a3e899e74d3d9))
* **api:** fees and costs per year, depot, instrument and currency ([#1420](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1420)) ([0a10db3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0a10db3d51071c590ede9ab3c10a3f57937b37f7))
* **api:** flag open trades valued at cost in the trade log ([e23d0b4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e23d0b403d526e128c2983e9cbc47453261f3e5b))
* **api:** German tax year summary for the tax return and tax withheld ([#1415](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1415)) ([c1538fa](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c1538fa8de55075741b354b85e14c47e767e0dab))
* **api:** gold report still-owed with margin, in the display currency, and the price time ([ebeefe4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ebeefe4b3e11de7f6df3caa30190329837091139))
* **api:** held-instrument index per depot for the add form ([24f3afd](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/24f3afd9cf406a1966940874dcf32c4ffcbfccba))
* **api:** job run history, missed slots and next runs for the Admin timeline ([#1423](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1423)) ([e2e783b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e2e783b4fd1ba1dd500108042f84cda6a19d1976))
* **api:** link a hand-entered transaction to its assistant draft across depots ([#1520](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1520)) ([20af8af](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/20af8afe17def58b4a48a4a2fba66d80c1bd2bf8))
* **api:** list trades excluded for a missing FX rate in their own currency ([b959777](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b959777d1b8ce1a6e9c37a2cb57211bc258e4c15))
* **api:** month returns, underwater series and benchmark legs on /insights ([#1370](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1370)) ([08e3688](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/08e368827a0a535c2a0de38d63e2f133530cb3f5))
* **api:** per-depot FSA usage and portfolio id on cash income rows ([#1386](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1386)) ([455dc49](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/455dc49348f490b9f4ac08498e6847eb8b0a2f1d))
* **api:** per-depot split on /contributions and /sparplan in the display currency ([98a0f7e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/98a0f7eb5cf564752219d1954174450eeec55e40))
* **api:** per-file depot and detected source on import parses ([1de1e0f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1de1e0f5d46db8b50073d6f6cd4356051c9a2902))
* **api:** price date on summary holdings for the add form's last price ([cd41e59](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/cd41e594d34428184863dece46bf7ecdcb46fa96))
* **api:** return holdings per depot in the household valuation ([#1327](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1327)) ([47d4106](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/47d4106609a5080533987c13c4289877ba60373f))
* **api:** tax drill-down ids, allowance used per year and cash interest in the year ledger ([#1429](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1429)) ([c078b10](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c078b10e36b6d3ec41d460cb0f7c2e3b709c45ff))
* **api:** transaction counts by source per portfolio for Accounts ([18c3df0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/18c3df0dbb438d88a2dd5c0b0a49703d31ba5235))
* **api:** write an assistant proposal with a known depot as draft transactions ([2be7204](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2be7204ea5e034042366393056b4f38fa05ead28))
* **api:** year ledger with every figure from its own endpoint ([#1422](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1422)) ([ca041bc](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ca041bc5a2ec5cb96dd17004c8433305854da0a0))
* **api:** year-to-date price change per holding ([#1331](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1331)) ([e66d653](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e66d653f4c22e2f8238aaaa8ee238d8ea2285285))
* **assistant:** ask which depot with a picker when a transaction's depot is not known ([f798c94](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f798c94b87895d5aaf814293a8b18d690e91ee17))
* **demo:** gold plans and withheld tax, with scenes for the report overlays ([#1458](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1458)) ([3554420](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/355442099a0f37d6cae968e24dd60f0cc1213fc7))
* **income:** name the depot an upcoming payment is paid into ([7a315ad](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7a315adddc08fbeb3622ac335c80570e5f598456)), closes [#1461](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1461)
* **income:** trailing-12-month breakdowns by asset class and currency ([814c7e2](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/814c7e2dbb7f6c62214b684138a120b652d3aad7))
* **tax-id:** expected dividends and coupons with their final tax on the Tax report ([9c47164](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9c47164fd49b0a5d0523ed1c82d963d2f04a562e))
* **tax-id:** FIFO lots on the Indonesian disposals of /networth/tax ([ae237fa](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ae237fa17b9540897b857b6b40f3aa672767f857))
* **tax-id:** one row per self-paid dividend tax with its due date ([a5dd749](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/a5dd7498d617626c2faa6add9b84bc9481eff0d5))
* **web:** accept CSV and PDF exports through the Android share target ([cbf0c6e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/cbf0c6e4cca8a25718bf2694114b44e893203533))
* **web:** Accounts for people and depots, and the scope switcher ([#1421](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1421)) ([050a9a0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/050a9a075e5484d09c50156ac9ad6204ca11d3fb))
* **web:** Activity and Add transaction in the redesign ([#1350](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1350)) ([1863059](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/186305924a054eacfa78dcf731356737b60f1375))
* **web:** Activity opens one transaction from a link, for the report overlays ([9936b4c](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9936b4cdb7c2efc053a7d69a37107eab245c48b0))
* **web:** Add anyway and View on flagged Import review drafts ([#1391](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1391)) ([79a5041](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/79a50413edcb10e944d564129582d7e0dadf027f))
* **web:** add menu and side overlay for the add flows ([dc3c2c7](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/dc3c2c7f936b3d989ef391f94ab2fabaca8ff3f1))
* **web:** Admin as one page with a phone menu ([#1417](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1417)) ([527abce](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/527abcebb26c24b14352c576dd24b36582de31fa))
* **web:** admin pages, landing and sign-in in the redesign ([#1401](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1401)) ([2667db2](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2667db25413c5de8ae14da2616b40c9300f9938c))
* **web:** building blocks for the holdings map and depot code ([#1340](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1340)) ([42181d9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/42181d997952241e6ed49fa7d47e400a0b23a277))
* **web:** cash on hand per depot on Reports › Savings ([3b91fc8](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3b91fc81208b8d2127da33e567421871935cab9b))
* **web:** Costs report with fees by kind, depot, currency and instrument ([#1439](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1439)) ([ed6a633](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ed6a633ca5e3594aff834bd325203c19df4f23b0))
* **web:** depot code in the shared portfolio picker ([2693ce9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2693ce9176cc338d2bfa2a058d89b9ae891c3b28))
* **web:** Documents report with coverage by tax year ([#1438](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1438)) ([cecc5d9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/cecc5d96908b035753a9774b0bbaf2c67e128465))
* **web:** draft card, Activity tag and return to the chat for assistant drafts written to the ledger ([42a72cd](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/42a72cd1408ef59d134ff860f2928e29061a08cb))
* **web:** drop the page heading on top-level pages ([b0f513c](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b0f513c825c95bc54b6189b81e3a7f3c3791a004))
* **web:** figures for your tax return at /tax/return ([#1455](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1455)) ([bd3ec96](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/bd3ec96714785e0c4f3ed090dac1692f490ae661))
* **web:** hand-rolled controls on the redesign pill spec ([fc86bdd](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/fc86bddabd45e13b43d2e3a29d00f70f6aa3b754))
* **web:** holdings map on the landing page's brand panel ([9aaacb2](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9aaacb2437296b5061cd10a05eb9a0ff038cbe0b))
* **web:** Holdings page as a bento layout ([#1349](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1349)) ([7b5d3eb](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7b5d3ebac0fa1ec20581be29e25ced856e7b8573))
* **web:** Holdings scopes and states in the redesign ([#1384](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1384)) ([d9ff6b1](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d9ff6b1287f807b42e8b91b9e6e49e82863f2cc0))
* **web:** Import review in the redesign ([#1367](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1367)) ([bc19639](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/bc19639a50d66561511a1eb40a1420a1c75a6690))
* **web:** import workspace with a file queue in the add overlay ([fef211a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/fef211a70d6449319d7a655936007c51c401ad0b))
* **web:** Income, Savings, Trades, Gold and tax documents in the redesign ([#1396](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1396)) ([42df424](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/42df424be569bcb06d25e1ebf55ebc47a9536f85))
* **web:** Insights and Reports in the redesign ([#1365](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1365)) ([14ee756](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/14ee756c6e0f8d3d320e4aef04f814d6666d263e))
* **web:** Insights heatmap, underwater chart and benchmark legs ([#1375](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1375)) ([c662a74](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c662a7425fa4c71ce36c5d7a5e55d2f3520a621d))
* **web:** instrument events in the add overlay and the assistant's draft card ([8c98caa](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8c98caaf118d5369064347382659fcb5da85cc8b))
* **web:** instrument page as a bento in the redesign ([#1368](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1368)) ([75a1909](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/75a1909f3aeb2ef0580bd8ff28f36b2cda435320))
* **web:** keep a back button in the top bar once the page's own has scrolled away ([434a860](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/434a860d3de47ff827a7847f92cbf14f5e48c753))
* **web:** last payment and next ex-date in the instrument income box ([#1385](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1385)) ([5a9a648](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5a9a6481c2aeda880b0bb20efd7e3787d1091fbc))
* **web:** list import drafts that are not in the ledger at the top of Activity and mark the assistant's ([891a67c](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/891a67c04286475d88880685a9414a6f330f69d1))
* **web:** make the Reports overview's pill-row Export an icon button ([2ed0044](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2ed004413a228743484b885122401cdccac75731))
* **web:** neutral brand assets and greyscale logos ([#1339](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1339)) ([73227d9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/73227d90a39700b3ffb7da02b6df9838f50874ee))
* **web:** one-form add by hand with a live receipt ([179096e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/179096e9d5cd01306fd4e93652b0413d1fce8fd9))
* **web:** open the assistant from Add without a starter text, with a depot chip and add chips ([7bd2b61](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7bd2b61189478475bd97efa10ac8539b9fa9a599))
* **web:** owner next to depot names on the assistant's draft card and intro ([1ca7fff](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1ca7fffc6d5c585044df3170fdbb50c088b9b369))
* **web:** per-depot FSA usage and depot code on cash income rows ([#1394](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1394)) ([aa77a5d](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/aa77a5d01203003c68b59fefc55f0c46250acb22))
* **web:** per-file depot, broker and batch review in the import queue ([64d884f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/64d884f0d1ec019e6962e28a730bc28b3ca95d7b))
* **web:** per-month transaction counts on Activity's month headings ([c9ae0e1](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c9ae0e151f33e24f2de6d28db4c80c0dcd7a2e87))
* **web:** port Reports › Savings onto the report frame with the projection in the chart ([#1467](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1467)) ([a6a8187](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/a6a818750d9bc6aa1495ad9e9f3673924019cf2d))
* **web:** port the Gold report onto the report frame ([#1450](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1450)) ([ceee117](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ceee117c011e32f3918bb31c57d553a8ba5add66))
* **web:** port the Income report onto the report frame ([#1466](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1466)) ([3574d63](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3574d63914f5d72a7515bbed671a3439bb13c423))
* **web:** port the Realized P&L report onto the report frame ([#1436](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1436)) ([fb1cc70](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/fb1cc701235c62c4ae02abc2e14b23a2f68ee7af))
* **web:** readable depots, market labels and shared rows in instrument search ([27bd313](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/27bd3132a67a177a6a4c0a5e13498b786f254245)), closes [#1501](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1501)
* **web:** redesign frame with a top bar and bottom navigation ([#1341](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1341)) ([7212156](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/721215647b42b1b21ee28ba4b75d692e5566a6c3))
* **web:** redesign tokens, typeface and shared controls ([#1335](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1335)) ([fa0bd08](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/fa0bd082b4a4da2d049b9ba0821fecf47110255a))
* **web:** redesign with a holdings map, new frame and new look ([3266708](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/32667084503385a059f05d8d5adc3325c5d4fcb6))
* **web:** remember a dismissed reconciliation banner until the gap changes ([8575d27](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8575d2795a96c43d75ec2977073edc6b08223e1c))
* **web:** reorder account holders and depots on the Accounts page ([5a71edd](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5a71edd8a26aee510456d22f6c5528ff66ec6288))
* **web:** replace the native phone pickers with the app's own menu ([df73cc4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/df73cc4dce1e075bdcc64c0f23950ed8350658d7))
* **web:** Reports overview with a box per report and the year ledger ([#1454](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1454)) ([572a3fa](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/572a3fabc5db100f096b882c1d1535b01e9ccc6d))
* **web:** return to the assistant after reviewing a draft opened from the chat ([ceb373b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ceb373b51334832ab5503f800079b9ca7e0b1153))
* **web:** send an assistant attachment once and allow ten per message ([#1547](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1547)) ([884c67c](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/884c67c1b1bf4705fd15aa8e1b2763bc3657a817))
* **web:** Settings as one page with a phone menu ([#1412](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1412)) ([b4410f5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b4410f56d2884c988b9c6c364b41030e0a0849e0))
* **web:** Settings tab on phones instead of the More menu ([48d7cd5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/48d7cd5be2cfadba0c02eeb000b9cfa8bc41e19e))
* **web:** Settings, onboarding and assistant in the redesign ([#1393](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1393)) ([91de585](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/91de5852a53f741ccd4faadda3a92a874f7df8c5))
* **web:** shared report frame, pills, slots, details overlay and colour rule ([#1430](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1430)) ([0506cde](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0506cdeea0a14f66d2f48d1d7fb4392096e8eab9))
* **web:** shared save toast, settings frame, jump pills and dialogs ([#1404](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1404)) ([5e4dab5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5e4dab5e2ed59394bb32fe1730b09201b98fe744))
* **web:** show an assistant draft added by hand as added ([8dd10b2](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8dd10b2f311cdecc39f760d2f1d646d50d6e5402))
* **web:** show quantities as of the ex-date in the event form's What changes ([7926c57](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7926c57b55b3037b4f97d88bd0518295b375cbaf))
* **web:** sort the grouped Holdings positions list ([8c231b4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8c231b42db3b45358a03955ecff926881436a6f9))
* **web:** Tax page in the redesign ([#1366](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1366)) ([2f66b0a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2f66b0ab086b3fd97953c47073954657292dd91d))
* **web:** Tax report in three tiers on the report frame ([#1446](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1446)) ([2585e9f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2585e9fcedf786439ce6b01aab5bf2fb478fe2ef))
* **web:** values in the scope switcher ([e4efa06](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e4efa068c8fc81c23affcff78fa0e932bf9fb03b))
* **web:** zoomable holdings map ([#1353](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1353)) ([ce47559](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ce47559363f6b8b3a00f93a150a0715caf39e3fb))


### Bug Fixes

* **api:** Activity hides draft cash rows of an invest-only depot ([36ec4db](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/36ec4db6d416080d3e5a971a29223fc24f8507d3))
* **api:** confirm re-checks the import's status inside its transaction ([7491f64](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7491f645b5939bbd3ec59e78744dbde63455122c))
* **api:** count cash interest in the income forecasts the Income report draws beside its totals ([8e46f08](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8e46f085cd0a7bf9f909eababc6ef58d4cf03f6e))
* **api:** demo savings plan that flips between active and stopped each month ([ab9e881](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ab9e881eee3089989d64813eacbef6c385645480))
* **api:** Insights period movers apply a split after a carried-forward end close ([9e9429e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9e9429e9f1bc21862d40699acae6cb2632174120))
* **api:** map Trade Republic direct debits from the cash account as withdrawals ([#1537](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1537)) ([8aa309e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8aa309ee0e640ab3494dc84c6d7f0d9b81f9261e))
* **api:** reassigning an import leaves the import on its old depot ([bcfcebf](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/bcfcebfb13bf01d6dabe27cc6dc03e4b7263fcfd))
* **api:** serve /quotes through the price cache and its staleness gate ([9a3079f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9a3079ffda87746aa6da6bdc740603c17bedc89d))
* **core:** count only own money as a financed purchase's contribution ([#1476](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1476)) ([1adc41e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1adc41ee25b12578c61b96a8c12e427d470f3296))
* **core:** merged all-portfolios holding row sums cost across depots with mixed cost currencies ([8d7fe73](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8d7fe737420bcbe794eb21d939319abb5c997ac3))
* **demo:** keep annualized returns from moving with the demo's uptime ([#1644](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1644)) ([2db96be](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2db96be470782fc1b81adce7a09a1dc4ad3ea6e3))
* **demo:** serve instrument history and fundamentals from seeded data ([#1639](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1639)) ([f044171](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f04417188ddb2b3d49b04a88a362c0948eafe168))
* **tax:** harvest suggestions do not say which depot they are for ([b0c5a36](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b0c5a366548c281c2282dccc75c611c6ca507225))
* **visual:** match coded depot label in add-import-queue selector ([#1681](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1681)) ([2836d5b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2836d5be59eb97279b56d00b1b9e6181a31a7b26))
* **visual:** name a stuck scene's state and let parallel variants wait for the warm-up ([#1403](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1403)) ([9cccdef](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9cccdeff9f80cc2d3c2540ad06c388a9ccc24258))
* **web:** 44px switch box on touch screens, switch visible in forced colors ([27977ce](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/27977ceead54094de379c4dd1193a475bf70db23)), closes [#1503](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1503)
* **web:** 44px switch target, reduced motion reaches shimmer and fade-in ([#1474](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1474)) ([9feba27](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9feba2743b9059766b9e8c83f4610c2a2f7a8809))
* **web:** admin debug details widen the page on phones ([3a66c44](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3a66c447a193218724b46c72849934f2467e1c2e))
* **web:** admin jobs timeline moves with the demo's ticking server clock ([993776c](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/993776c15a44f9f27ba35fa6ec43b0399003953f))
* **web:** admin visual scenes depend on the scenes rendered before them ([cf7c300](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/cf7c3001fab6aa3c5b0422714ffca98d1386e2bc))
* **web:** assistant draft card follows confirms and discards made elsewhere ([e2ca189](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e2ca189a37b09be55c8f5a887dbaa30d98e90281))
* **web:** clear the axe violations left in the visual scenes ([cf29dca](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/cf29dca0cfca35d524646ed3a14887217ea35fcd))
* **web:** click a visible savings plan in the overlay e2e ([709348c](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/709348cb25b0bd6b37a214e03db3b72bf8303cbd))
* **web:** confirm before disconnecting a broker from its card ([bd03e85](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/bd03e856d15d7e059ea8733915f43f77e654294b))
* **web:** confirming the last draft under "Drafts only" shows the empty state ([9310a90](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9310a90fe890c09bbaa9580b8ffc6694fb6e1d42))
* **web:** depot codes on the tax documents page; auth-error hydration ([#1402](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1402)) ([e4ae956](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e4ae9567d318964f366880e72e3ef2ce91d21b47))
* **web:** detail sheet footer, 44px hit areas, switcher name and skeleton nesting ([#1398](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1398)) ([f82cc07](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f82cc0741d4032f58ad960fc0f85382e26e2cdd2))
* **web:** draft card says Added when the depot was changed by hand ([f159277](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f159277c6c4f903a700cfefc0a3cd8bfeee53ea7))
* **web:** empty states skip a heading level under the page title ([857b2dd](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/857b2dd50055d556ba4016c13d90be1449b6a67a))
* **web:** event form picks another market than the row shows; raw provider codes on gold plans ([5b16b77](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5b16b77590d6e543b984add70929f3f44e4dd02b))
* **web:** keep a pending g chord when the command bar re-renders ([#1657](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1657)) ([f20e9ec](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f20e9ecc3c3d712eb7b8fdc2df79556fedd107fc)), closes [#1592](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1592)
* **web:** keep a shared import draft when one of its queue rows is removed ([87e98b3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/87e98b3b65c5501d96140a05f03b5b2cce504f39))
* **web:** keep full-screen dialog headers below the status bar in the installed app ([#1545](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1545)) ([d1c1bdc](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d1c1bdc6e2870fe129531b3416c04178b8d0ba12))
* **web:** keep IBAN and base currency at control height in the depot details form ([26c772f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/26c772f68ad4f6445d2cafd7f6d8da81be166d7b))
* **web:** keep phone dialogs and attention rows clear of the screen edges ([cc9e34b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/cc9e34b3d28640f7c078d3f4166dbff889227c86))
* **web:** keep the assistant draft card's rows and buttons inside the card on phones ([db8ab40](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/db8ab40824cc683f7d529ae6b66a52ab067aa1cc))
* **web:** keep the landing map off short windows and lift the dark sign-in half ([dd81d58](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/dd81d5865d76ef208de18d919556d0c8a8f7fe9b))
* **web:** keep the phone back link clickable while its stand-in shows ([#1654](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1654)) ([7551bcd](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7551bcdc57762298891cfabf19ad49e4d00cd596))
* **web:** let the assistant's message field grow with its text and scroll on touch ([97c3fb0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/97c3fb08313aae88de20485723352d70c43fb6a2))
* **web:** link the year sheet to the tax-return figures, steady two report e2e clicks ([#1470](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1470)) ([fa5df93](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/fa5df934107aba455159922c72f7ca90c2884cb2))
* **web:** list Teilfreistellung per instrument by symbol ([042a083](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/042a083b2e005742ed5a0fe7ce0f87e424bb5b6e))
* **web:** neutral delete starters, red only on the confirm step ([d9740ed](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d9740ed7194cd3224d0014cefa3c18789e16a3bb))
* **web:** reconciliation banner in the redesign with a 44px dismiss ([9c4ddc6](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9c4ddc61448dda604b9cc336792ad99311c62582))
* **web:** replaceUrlParam passes Next's history state, so useSearchParams ignores the write ([dd951f7](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/dd951f7721747fb2e058d407f7c1ecced1642dcf))
* **web:** show a cash gap and its drift as one reconciliation warning ([5fcc187](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5fcc18725843dd013f1d08f776bdd0888b7a262a))
* **web:** show a depot created since the app loaded in the add flow's depot pickers ([4715bd5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4715bd57d4b231bb2202b91d269951f7d29d9f41))
* **web:** show an assistant draft card and its answer in the order they arrive ([c4c6cf3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c4c6cf39e32d89a9c11a93fa0e3fa015d969ce3b))
* **web:** show only the renew action on an expired Trade Republic connection ([696b2fd](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/696b2fd43af8a234fc9cdb5f080a90835a2881e1))
* **web:** show the assistant is still working between a finished step and its answer ([#1549](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1549)) ([76b60dc](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/76b60dc325aa712e42f2ca885e8e43fc82fb2b48))
* **web:** show the draft's depot note only when the draft named a depot ([28c5f15](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/28c5f15bf2e071f0b8dbe49237841666fdfc0b47))
* **web:** shrink the empty band below the phone bottom bar on home-indicator iPhones ([1a2cf2c](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1a2cf2c58c30fcbfe5dff9636619864935915af3)), closes [#1559](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1559)
* **web:** stack broker sync rows in the import side column ([9b65fe8](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9b65fe86046fa417e30798dc8b6d8e1834940a70))
* **web:** status and error marks in ink, red only for losses ([8207ef1](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8207ef1c4cb072062a245b71631bee4844e49c64))
* **web:** tell instrument search results apart by exchange ([6737a16](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/6737a1630032074f06d60e2741303647d256e247))
* **web:** truncate a long instrument symbol in Activity's phone rows instead of covering the amount ([8c061f2](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8c061f2526d2664c4fdda8def2fa706f89e4ab5f))
* **web:** truncate long depot names in the scope picker ([043caf5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/043caf5e4da5d31853f9412c8fa63b70c4fc168a))
* **web:** turn off pinch zoom in the installed app ([#1534](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1534)) ([777c2f0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/777c2f0c3a1890030babaf5f9e211551fda3285d))
* **web:** wait for hydration before the visual check masks demo values ([#1605](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1605)) ([95c3b1f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/95c3b1f7acaa594d425701025386e297cdd0b411))
* **web:** wait for the back link's aria-hidden state in the accounts-depot-scrolled scene ([#1659](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1659)) ([8235b26](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8235b26a1591aa4de02dee388f97d7fd552ac59f))


### Miscellaneous Chores

* release the redesign as 0.3.0 ([#1527](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1527)) ([3d25ae0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3d25ae039101ec98be6c9a869a61a8549385d813))

## [0.2.11](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.2.10...v0.2.11) (2026-11-30)


### Features

* **assistant:** attach documents to a chat (opt-in) ([#1300](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1300)) ([2c97bf4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2c97bf49e7a25e7405b9dd4641ece5ba2b9eb8e8))
* **mcp:** ask which portfolio a proposed draft belongs to ([#1308](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1308)) ([80bb131](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/80bb1317aed27ddaf295ab29ff0a9ce5b0d42fd5))
* **mcp:** publish Pocket playbooks as MCP skills ([#1307](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1307)) ([8e0d065](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8e0d0650d8e28434624b5b3a7812c277525c0237))
* **mcp:** serve MCP protocol 2026-07-28 (SDK v2) ([#1306](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1306)) ([e044963](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e044963465526028983b9126aa8c62dd69883aa7))
* **tr:** map IPO_TRADE_EXECUTED to a buy ([#1296](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1296)) ([ef6583d](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ef6583d8629aeb550f40e3d9e23f55f4988a227c))
* **web:** assistant as a docked sidebar on desktop, fixed phone layout, hand-off from Add transaction ([#1294](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1294)) ([422b799](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/422b79938e37ff7096270df073a3302977ffc425)), closes [#1248](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1248)
* **web:** bundle reconciliation gaps into one banner and keep unmapped events admin-only ([#1290](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1290)) ([0557ab1](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0557ab17d78913a8911c193c77237f6faf1cbe72))
* **web:** show every user's unmapped broker events to admins ([#1298](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1298)) ([b20c790](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b20c7904ae53e8f949f2f69149adcf03d7a0f520))


### Bug Fixes

* **api:** keep pg-boss pool from wedging on dead connections ([#1295](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1295)) ([6d3975d](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/6d3975d15ec6fc0a8112b560cf17484893d3f61a))
* **api:** stop admin users list from timing out on large accounts ([#1299](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1299)) ([94b66a6](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/94b66a6227f937ba5d0f39af4380f67d80c08408))
* **web:** show avg cost in its cost currency, not the quote currency ([#1301](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1301)) ([cad17a8](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/cad17a84b0e6afe24a6b7829ad08f1a1f9dff83c))

## [0.2.10](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.2.9...v0.2.10) (2026-11-16)


### Features

* **ai-tools:** give the assistant and MCP trades, prices, loans, plans, imports and data warnings ([#1251](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1251)) ([496e5de](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/496e5defffcf9fa1aceba10d45a329f2d1b939f8))
* **ai:** configurable OpenAI-compatible endpoint (LM Studio, vLLM, llama.cpp) ([#1249](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1249)) ([66a3955](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/66a39552cb0644b838941dfdeb6692524d40712f))
* **insights:** put max drawdown into perspective ([#1269](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1269)) ([9cfb3eb](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9cfb3eb55c04e778e02626b9c4e5665d966b94ca))
* **notifications:** Web Push for the installed PWA ([#1262](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1262)) ([fac0803](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/fac08038cf49503b839b6b6dc33790bc4112d8b6))
* **tr:** flag an expired Trade Republic login on Holdings and renew it in one tap ([#1260](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1260)) ([3aed78b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3aed78bf09e64614e0260eefd2e869f49eb33d27))
* **tr:** map CARD_OCT cashback credits to deposit drafts ([ba8a6ca](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ba8a6caa78603cbe3f826869815ecd83d3b648ad))
* **tr:** map dividend reinvestment and corporate-action cash events, and show unmapped types in Settings ([#1272](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1272)) ([f0f5b04](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f0f5b048263d301143855e576e925bc4940e468c))
* **tr:** push notification when the Trade Republic login expires ([#1274](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1274)) ([cd90c0d](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/cd90c0df26a3b066bfc4e06692a9f557a1551347))
* **tr:** report unmapped broker events as a portfolio anomaly ([75296c1](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/75296c11bf7b836732f9362899a5776772eeb263))
* **web:** banner for unmapped broker events ([7023426](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/70234265967be7a3a879b1043c8d6bc330d9dd6b))
* **web:** enter/exit motion for overlays and optical tracking on large figures ([#1257](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1257)) ([4495493](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4495493c77e7213f4dfb0c00745e28f393b063a4))
* **web:** tell the user when a one-tap Trade Republic renew needs a WAF token ([3e519e1](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3e519e1b5729a86bbb0c34f5b0a602cabf3078ae))
* **web:** translucent header, reduced-transparency support, press feedback and theme cross-fade ([#1259](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1259)) ([d6477ce](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d6477cef919df048856b3b2deef8d5556835d008))


### Bug Fixes

* **api:** derive tax forecast test dates from the projection window ([#1255](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1255)) ([d68d89d](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d68d89d4da3d4fc3ecdc150221f30fcee649c803))
* **assistant:** show Claude's progress while it works, align the panel header, make history findable ([#1247](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1247)) ([ec4fdbc](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ec4fdbc43dd4275b4189100aa8583123e035f2e0))
* **core:** treat a V-shaped single-day artifact pair as neutral in the TWR chain ([7d87a4f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7d87a4f107416acb2926b5c31cfef2db82584a4d))
* **demo:** retry the hard-stop scratch delete instead of crashing on it ([#1279](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1279)) ([3e81ece](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3e81ece00970985da5a7671044b8829d211650e5))
* **history:** seed tail backfills with the last known price so a weekend start isn't valued at cost ([#1268](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1268)) ([0c9f303](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0c9f3036fe0a1488626b96d28cbcdbb30a6c29aa))
* **transactions:** reset the draft filter when no drafts remain and order source badges consistently ([#1261](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1261)) ([9d6f130](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9d6f130b23c58af95d8f5a14610e0fcff0e3c081))
* **visual:** holdings (desktop, dark) never draws its charts, so visual-check fails on the base ([3158391](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/31583918a0833fcf2215584f706f96d4971b0b94))
* **web:** keep the demo's session cookie alive under a frozen clock ([#1275](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1275)) ([e2f3542](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e2f35425c49d8a648095c2fd823a7c3dac2f52fc))

## [0.2.9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.2.8...v0.2.9) (2026-11-13)


### Features

* **ai:** one admin page for AI providers, one provider + model per task ([#1239](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1239)) ([af42885](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/af428851e83ef97645c8a1e38cf216b2545265f8))
* **demo:** fixed clock and launcher hand-off for the demo instance ([#1210](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1210)) ([3ba7349](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3ba73496f71bc0f109821607c67e2ff2acbb5bd1))


### Bug Fixes

* **deps:** patch zod, vite and minimatch ([#103](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/103)-[#107](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/107), [#109](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/109), [#122](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/122)) ([#1236](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1236)) ([7b19267](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7b1926734b7337e5b965d1515bb2a2a9c93cbe6e))
* **income:** don't let a special dividend replace a regular projected payment ([#1244](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1244)) ([0cc5b21](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0cc5b216102873445b311e8820561bec1a5d6295))
* **income:** keep cadence projections when only some dividends are announced ([#1233](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1233)) ([884a401](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/884a401e6146148f2669c3aee48578b7d3e765b9))
* install with npm ci in the session-start hook ([#1240](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1240)) ([1c0c3ec](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1c0c3ecded617f9bdffd713075ad538cfa27bd4c))
* **web:** lay the holdings value card out on whole pixels ([#1220](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1220)) ([bebe70f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/bebe70f795ce2822bd21899fce82b68197d15a23))
* **web:** send signed-in users from the landing page straight to the app ([#1245](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1245)) ([bce59bb](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/bce59bbf2191027d93c15809a48967b9a870c11d))
* **web:** whole-pixel line heights across the type scale ([#1223](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1223)) ([69c9dbb](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/69c9dbb0c5271bbbc9afba6bd4e920064c615301))
* **web:** whole-pixel line heights on component leading overrides ([#1226](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1226)) ([40ed5e1](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/40ed5e13d9507d0fe0042c6865eb4b7bdbe4f2d7))

## [0.2.8](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.2.7...v0.2.8) (2026-10-27)


### Features

* **backfill:** let a user re-run their own price-history backfill ([#1208](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1208)) ([0913c00](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0913c0058cd91300197d0f3ed96fc8db363cb6eb))


### Bug Fixes

* **backfill:** never re-fetch an instrument whose feed is dead ([#1205](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1205)) ([cdeae5b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/cdeae5b9fe7918bb56910ee3448e9772e0f2e8be))
* hermetic NODE_ENV default and holder-scoped inbox documents ([#1198](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1198)) ([767bc15](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/767bc153c4e85b8f5e278f857a40587eae6d8353))
* **imports:** a standalone tax row has no instrument ([#1203](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1203)) ([db4e61d](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/db4e61d9dcf72d2a001721cfcce8a81fad667b32))
* **imports:** link a Vorabpauschale CSV row to the fund it names ([#1209](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1209)) ([58fad35](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/58fad353b7874b14f443231a75bb26222966619e))
* **market-data:** stop calling a provider after it reports its quota exhausted ([#1204](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1204)) ([394472b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/394472b05e7d5f1d0e0c566a577f850c5f891343))
* **reconcile:** a manual correction never registers as new cash drift ([#1199](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1199)) ([8203046](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8203046d5f079fd7866806ee962699bd512b106f))

## [0.2.7](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.2.6...v0.2.7) (2026-10-27)


### Bug Fixes

* **market-data:** fill history before a feed's first candle from the next provider ([#1195](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1195)) ([6fd1b87](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/6fd1b87b5ac6ce3fe6e9dbbbbd38d8d3f2ff9b4b))

## [0.2.6](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.2.5...v0.2.6) (2026-10-27)


### Features

* **api:** integrity report for real data (GET /me/integrity + CLI) ([#1166](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1166)) ([2f9efaf](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2f9efaf8435f176655918129d889b1a9feac11a3))
* **bonds:** support floating-rate Indonesian retail bonds (SBR/ST) ([#1138](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1138)) ([df3878a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/df3878a9a92c4ecc16c28502b8dfafdcef6e850c))
* integrity check in the MCP server and Settings ([#1174](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1174)) ([2b54794](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2b5479488607b483242634b524753fbbdbbfcd1a))
* **market-data:** justETF price history and gap-fill across providers ([#1180](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1180)) ([b6a5979](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b6a597982b15dbfcbf63881270d2079c2f0a6f6f))
* **tax-de:** credit Indonesian income withholding against the German estimate ([#1088](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1088)) ([8974b20](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8974b2000b294fb99be548365fac71f1eb383225)), closes [#1084](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1084)
* **tax-id:** PPh 22 on a gold-bar sale above Rp10 million ([#1089](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1089)) ([a1fa47d](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/a1fa47d7442b1f4e65942d7e9a5881b9cdae880c)), closes [#1085](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1085)
* **web:** disclose carried-forward days on the savings value line ([#1192](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1192)) ([d6b0895](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d6b0895f46054606daa828090ef1fc766b23295a))


### Bug Fixes

* a holding with no FX rate has no display-currency cost ([#1178](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1178)) ([d2c3a32](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d2c3a32b05693e17fc7b4998d4e8a0c0fca52257))
* **backfill:** exclude only the unconvertible instrument when a price currency has no FX rate ([#1186](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1186)) ([0b77c37](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0b77c377bb1375d35a0cbd088095418ec596344a))
* **backfill:** heal price gaps in the middle of history; gap-aware feed health ([#1182](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1182)) ([c8a4324](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c8a4324f5f766df28f03abe4ac531f4f63f9d409))
* **backfill:** store price history in the candle's real currency ([#1177](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1177)) ([8310f39](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8310f3908526edb2ddb11b49a6f677a6815ec4aa))
* **core:** a merged holding is at cost only when every valued depot is; mixed rows are partial ([#1194](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1194)) ([4cccbf5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4cccbf5484218ca1f1a5955b2d53de675f3c016f))
* **history:** carry a skipped portfolio's net worth forward in the aggregate ([#1190](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1190)) ([124e7be](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/124e7be43abced463bb0c48510c2a7d1fd042f9e))
* **import:** classify duplicates by transaction source and scope the cash boundary ([#1093](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1093)) ([149bcea](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/149bceae36b39049905847d2a967f674831ab506))
* **income:** the Income page totals follow the one income definition ([#1188](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1188)) ([9e897ed](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9e897ed7185e25319b247077ec517661ce29fa50))
* **tax-id:** convert Indonesian tax amounts at the payment date ([#1086](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1086)) ([5f46b21](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5f46b219399644a2dc655a53964d815b236fc545)), closes [#1083](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1083)
* **tax:** stop a failed carry-forward load from wiping the loss pots ([#1141](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1141)) ([1a6b898](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1a6b898cd87ca59801b9c01f2bdc39fb1423d08f))
* **web:** a partly convertible merged holding shows its measured P&L as partial ([#1191](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1191)) ([ece51a3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ece51a37d6adff9d434e42554b6b5d302860d86c))
* **web:** clear pending search timers when their component unmounts ([#1151](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1151)) ([9f12fd2](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9f12fd2c3b282c6b2d35ebd58476a8329fe1b82c))
* **web:** every chart is honest and readable ([#1144](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1144)) ([04df4cc](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/04df4cc623156c68a71269655833163e8f9bf4ea))
* **web:** failures explain themselves ([#1152](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1152)) ([8f607f4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8f607f4e4829b1ef2cbe3bd9880d8f1b9d587399))
* **web:** move focus on route change and expose the toggle state ([#1145](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1145)) ([ab2c823](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ab2c823780ffe56299ac1da60ef06162f81de789))
* **web:** name the tables, the landmarks and the small targets ([#1142](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1142)) ([27369c2](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/27369c2f377af3d7b6e8aadfc3c13c11d5933528))
* **web:** one name per concept ([#1146](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1146)) ([e44990c](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e44990c23753823c9c6440b3009ab5a0e5d28f2c))
* **web:** resolve the scope consistently on Activity and Holdings ([#1143](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1143)) ([32ddc38](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/32ddc3898a467d4019ae6a49279258ef53acd21b))
* **web:** the numbers and the words are locale-correct ([#1153](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1153)) ([1b2d506](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1b2d5061e7937bcc278a6b3929239a4e81c84cbe))


### Performance Improvements

* **backfill:** grade price gaps in SQL instead of loading the stored window ([#1187](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1187)) ([abafeb2](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/abafeb252020767cf6613fe789e63a34babf12a8))

## [0.2.5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.2.4...v0.2.5) (2026-10-20)


### Features

* **tax-id:** attested exemption for reinvested domestic dividends ([#1080](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1080)) ([3b53bd5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3b53bd5406633b4e05aa29af87adbe7fc3e26da2))
* **tax-id:** crypto sales tax by venue ([#1079](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1079)) ([aed2017](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/aed2017fc28f9f38d073b13329231ba740e93d29))
* **tax-id:** final tax on Indonesian bond and sukuk discount ([#1078](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1078)) ([85c907a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/85c907a07918dbbee864a00e1e204960abe2534d))


### Bug Fixes

* **tax-id:** levy the 0.1% on gross IDX sale proceeds ([#1076](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1076)) ([274262d](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/274262d93f29e22f249ed784b827e5d3ed7269ce))

## [0.2.4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.2.3...v0.2.4) (2026-10-19)


### Features

* **tax:** approximate the Indonesian Rp7.5M bank-interest exemption ([#1063](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1063)) ([64bdb9b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/64bdb9be22e0491ab99502a588fa365f0dcfb907))
* **tax:** classify Indonesian cash interest by a per-portfolio country ([#1057](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1057)) ([239e256](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/239e25635924bd4703ab9c40e03ab4615c520c4a))


### Bug Fixes

* **allocation:** one region vocabulary ([#1027](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1027)) ([95f0108](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/95f0108552656f259683562ad60c6dd0b4bb8b69))
* **api:** answer a malformed id with 400, not 500 ([#1054](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1054)) ([0fee794](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0fee794272d157997318ff7eba849d3c97731351))
* **api:** attach the instrument to income-year rows ([#1061](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1061)) ([12b72ee](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/12b72ee36d8bca444c2cf6f6da9e87ead03f3349))
* **api:** await PGlite readiness before returning DB and teardown ([#1069](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1069)) ([5f296b9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5f296b9a0aeb2bc57e9ee6b2ae66cbb84a23f65b))
* **api:** keep the test suite from probing AWS S3 at every app boot ([#1064](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1064)) ([3b359bf](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3b359bf8a5a7c1db336321b57d545efd535553fb))
* **demo:** reap turbo task groups on SIGKILL off Linux ([#1044](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1044)) ([7411ff0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7411ff0fe9a8043b101ab0638e312b9d60b36128))
* **demo:** stop the in-flight build/seed child on teardown ([#1036](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1036)) ([0b0fbcc](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0b0fbccc98db09d1dfa2d8bbf5cb491cb3e607b0))
* **fx:** cached-only FX by default for a read-scoped PAT on every route ([#1042](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1042)) ([c433588](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c433588631f3b142d51daa58e29b9791b72079e1))
* **history:** convert per-portfolio history into the current base currency ([#1034](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1034)) ([99da4fe](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/99da4fea99f91659f2afa027bdefd642bf56f5b1))
* **history:** per-date FX for intraday points; cached-only FX for read PATs ([#1040](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1040)) ([f55305f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f55305f6d29770b171fd0f46956e916dd45ae52a))
* **holdings:** convert cash rows into the display currency ([#1046](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1046)) ([7da895b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7da895b7f4f821df0002a5c56ddd4d315fcdb025))
* **insights:** count regions in the diversification caption ([#1033](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1033)) ([1e25765](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1e2576581752d56d2383be3170dc9b2c394b5df8))
* **insights:** measure the benchmark in the display currency ([#1026](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1026)) ([f68c2b4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f68c2b45a876da6b48781108057aaf80210e7cd2))
* **insights:** per-year XIRR from consistent flows and values ([#1032](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1032)) ([a2d907b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/a2d907b3102244a73605cc42388e9217ad6fc1c9))
* **insights:** unsigned tracking error, calendar-daily annualization and a period label on active return ([#1048](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1048)) ([12c83d0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/12c83d0c6ad1a4ec4a1f6a6c7fce9e565a6bca58))
* **reports:** name the basis of every return and income figure ([#1047](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1047)) ([2082c2a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2082c2ae484c8dd684ca6a338d2ae86ec6bba0a5))
* **screenshots:** hide the Next.js dev indicator in captures ([#1050](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1050)) ([80edf1f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/80edf1f6dc6d992c3a96085267f6f12faf1386bc))
* **seed:** daily, triangularly consistent demo FX rates ([#1021](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1021)) ([7640441](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7640441105b884eaafbc834035a18ce2cebfc91c))
* **tax:** convert the EUR Sparerpauschbetrag into the tax log's currency ([#1049](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1049)) ([5776f2a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5776f2a34188cc698b106b2f55d66b516e94585b))
* **tax:** label cash income readably instead of by its type key ([#1060](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1060)) ([96c2033](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/96c2033ea22f92224952a0951d809574474b65fe))
* **tax:** per-income-type rates in the Indonesian tax estimate ([#1053](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1053)) ([fe0ba20](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/fe0ba2078d5c45ab1b1658a97a94c2c0f1055b7f))
* **web:** give the FSA allowance cap its own row on a phone ([#1066](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1066)) ([173231d](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/173231d1b6b069d865cec18a7ee0f0d9dec37388))
* **web:** one bar-chart hover cursor ([#1017](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1017)) ([bf50761](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/bf50761c268659b3a4f7d69b8e0ef7e98b5deec8))
* **web:** plot net worth on a selected portfolio's value line ([#1022](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1022)) ([0a6cbc6](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0a6cbc62a9af3c1985a49a5d2ff07928178fa2d5))
* **web:** restart transient UI timers and clear them on unmount ([#1062](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1062)) ([20c3f52](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/20c3f52409696a8c10840379adb82ae0576768ac))
* **web:** size chart Y axes to their tick labels ([#1024](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1024)) ([4460cde](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4460cde59a6594d286b9569bc5603c567a340ae4))
* **web:** stop narrow report and FSA tiles from clipping or crushing labels ([#1052](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1052)) ([8975cb1](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8975cb114afc4be555b892d3f08f7d0194a28fd0))
* **web:** stop the narrow tax page from crushing tiles and overflowing tables ([#1056](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1056)) ([4b521e3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4b521e36b66b3c9699b066f78cce25a4fc9d6559))

## [0.2.3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.2.2...v0.2.3) (2026-10-17)


### Features

* isolated demo instance and landing capture profile ([#988](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/988)) ([c572c05](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c572c057b6046d3f18b732fa6b2bbed24a37c34f))
* **web:** calm data-first design tokens and primitives ([#992](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/992)) ([8a541cb](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8a541cbdb4b2b6ca35cab93ff1c341b852539abd))
* **web:** neutral Holdings hero and consistent rail cards ([#995](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/995)) ([38bc438](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/38bc438098b3eac2f31913348a01a605c60834e5))
* **web:** one back button, one title size and a calmer sidebar ([#997](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/997)) ([7c27b4e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7c27b4e712863f842a3e618a3535b922a27cba6e))
* **web:** one card system across Reports, Insights, Tax and Savings ([#996](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/996)) ([d697e49](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d697e499d37ac170e6e19bb5bd93ba4f1e254b0f))
* **web:** one chart style and a token-based tooltip ([#1001](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1001)) ([3dfa0b7](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3dfa0b75f098a93376237dbd3fdcea2513305e08))
* **web:** shared error, empty and field components and dialog chrome ([#1000](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1000)) ([b215d72](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b215d72e363f93b77795b6590c980fac403cc1b4))
* **web:** sticky table headers and one mobile table breakpoint ([#1010](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1010)) ([27c4117](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/27c411705baf8b5ff8080c2d005ccbfbcdbb2e43))
* **web:** uniform table density and a numeric cell variant ([#999](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/999)) ([dc8529b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/dc8529b3cacc2c89d139aa41ee20f00f5d0a924b))


### Bug Fixes

* **demo:** tear down when startup fails ([#1015](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1015)) ([8de29be](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8de29be86c5182d133210e9783327968ef07309f))
* **screenshots:** wait for rendered charts and refresh README captures ([#1013](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1013)) ([acc67ca](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/acc67caf4d28ef0ecbc99a3bc8fa5a432b7841ab))
* **seed:** anchor demo snapshot history to the live valuation ([#1007](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1007)) ([7c208e0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7c208e0e43b09f20bba718cd2a72ebaf75cc2ac3))
* **web:** AA contrast for brand green, destructive fill and tints ([#1009](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1009)) ([9dfbb46](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9dfbb46b0dbc7d9dae8ab9156b8f8031319294c5))
* **web:** AA text colours in the light theme and remove dead brand tokens ([#1003](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1003)) ([e67eef5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e67eef51ee18b8e0d2f0403b152cd20464488450))
* **web:** give async test utilities headroom under load ([#1004](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1004)) ([eb05e0e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/eb05e0ef5006f2d7d1d0c4a617c66f542b72eaaf))
* **web:** show the Activity amount next to the transaction ([#1005](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/1005)) ([764928f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/764928f4a57e2ace797079e25ea0527757df2fc7))

## [0.2.2](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.2.1...v0.2.2) (2026-10-15)


### Features

* **ai:** assistant tools for tax explanations, FSA, new-cash rebalancing, instrument and dedup assist ([#986](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/986)) ([539dbeb](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/539dbeb6550d9fb47927e10bb57b247157ae15ea))
* **web:** contextual per-page commands in the command bar ([#985](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/985)) ([b942095](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b942095501df3de02261c3c40c23a0ce7ee271dc))

## [0.2.1](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.2.0...v0.2.1) (2026-10-15)


### Features

* **activity:** server-side drafts filter, select-all, mobile selection bar fix ([#918](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/918)) ([10660a0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/10660a01391f9e2df395bc9b279bbde9ba96878c))
* **ai:** add @portfolio/ai-tools shared read-only tool layer ([#926](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/926)) ([256bfbc](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/256bfbce30ac2b5cf62f5f9c7f840769ca3573ff))
* **ai:** propose_transactions creates import drafts only ([#982](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/982)) ([9ea53e2](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9ea53e2fbd669335ca8d9a50dbbb0d0133e5ce0a))
* **api:** auto-book cicilan installments as they fall due ([#913](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/913)) ([5e6a007](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5e6a0075b2171b3c56ff588d26809206b7381ac5))
* **assistant:** admin controls for the chat provider and model ([#980](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/980)) ([4eba40e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4eba40ec811957738a3180315bfb521ee69088f5))
* **assistant:** Gemini chat adapter ([#976](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/976)) ([544d5bb](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/544d5bb922b0348346b11b02187611c775ddc89c))
* **assistant:** in-app chat backend (SSE) over the read-only portfolio tools ([#953](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/953)) ([d309204](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d309204aad9383aece18d31ae53e7db157fef061))
* **assistant:** in-app chat panel in the web app ([#958](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/958)) ([7b05cf0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7b05cf0410c3b6044d1aa4c77a9d67ab366355e1))
* **assistant:** opt-in conversation persistence ([#981](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/981)) ([3e72b46](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3e72b46ce3a5c87b5a79eab614cc8fc57d7e8379))
* **assistant:** token-level streaming ([#973](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/973)) ([b3c69d1](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b3c69d10bafdfc8d25ef26b53ae04ae4e77d0169))
* **loans:** let a manually recorded repayment be linked to a loan and installment ([#959](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/959)) ([7b0f8f1](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7b0f8f1317e90763a69b8b0f51f6f1ab6c795ec9))
* **loans:** skip an installment or pay a cicilan off early ([#956](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/956)) ([6ca7d1b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/6ca7d1b2f735700311b993d31915578bf0664044))
* **market-data,api:** UBS gold buyback source ([#910](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/910)) ([abaa1e3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/abaa1e3584f31919a03621be187ffdb7cf8e15b8))
* **mcp:** OAuth for claude.ai and mobile connectors (Authentik) ([#983](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/983)) ([2fa1b9b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2fa1b9b97a4930d80acb9c096e2cd2ca4235e475))
* **mcp:** read-only MCP endpoint with a Connect-an-assistant settings card ([#927](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/927)) ([c328055](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c32805517b89c5e8510a8321d798115b3c23f041))
* **portfolios:** broker connection card above the settings form ([#920](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/920)) ([9d3481b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9d3481b5d0bee9059dde9e647f25621f419076ed))
* **portfolios:** compact connected state for the broker connection card ([#943](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/943)) ([b551e5d](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b551e5d636b72012c9d186f231bee52c78dbf3e0)), closes [#921](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/921)
* **schema:** response schemas for net-worth, summary and transaction lists, validated in api-client ([#904](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/904)) ([ffffbf9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ffffbf903456fd1000270c100d673ca05116dbbd))
* **tax:** estimate the Vorabpauschale for funds when the broker books none ([#909](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/909)) ([fcd62a3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/fcd62a3a7952798d52347ac80723871017bd9a55))
* **tax:** per-instrument Teilfreistellung override ([#895](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/895) part c) ([#902](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/902)) ([4564cc3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4564cc373405c0359bc9bbcc4f29bd0836c40750))
* **tr:** authenticator-app (TOTP) login when pairing Trade Republic ([#917](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/917)) ([8e9ea41](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8e9ea41a11726009414235bb613a56a93da640f5))
* **ux:** label the Activity 'Income' stat by its definition ([#901](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/901)) ([571403b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/571403b04b92a8590fd499f16344609d3680f1e6))
* **ux:** recent instruments, shortcut toggle and assistant fallback in the command bar ([#975](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/975)) ([402f81e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/402f81e4ccc4135e9cad8ebc510f414d7fdaa862))
* **ux:** shared-element logo morph from holdings row to instrument header ([#977](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/977)) ([a0222d0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/a0222d0301a18a308d2de418a012826209d5a329))
* **ux:** tick the hero delta pills when the chart range changes ([#978](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/978)) ([8cf4165](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8cf416594475822865802649cf87a617b46540ac))
* **ux:** turn global search into a command bar with shortcuts ([#935](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/935)) ([7c7c2df](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7c7c2df517dad0d17ad5fd015861579d4faf8b4b))
* **ux:** view-transition route cross-fade and net worth tick ([#939](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/939)) ([9a43822](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9a438222be35094f5263bfefd312c703f67dc502))
* **web,api:** gold report under /reports ([#914](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/914)) ([fe08c05](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/fe08c051c74bb0a173c9d3c336fdcb8d23a466fc))
* **web:** add tooltip, checkbox and toggle-group primitives and de-duplicate ad-hoc patterns ([#934](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/934)) ([90f0714](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/90f0714a1a680dea1f6ed1a551bfe0bdda07501c))
* **web:** show specific messages for rejected loan links ([#961](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/961)) ([c80f711](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c80f71194075cf3cbd7a40471362295edc562fdc))
* **web:** stream Holdings and Reports sections, add route skeletons and error boundaries ([#942](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/942)) ([da6e748](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/da6e748bd41282c01f3d5b4afc6ef81b43a8fc05))


### Bug Fixes

* **a11y:** single h1 on settings/admin index, label remaining inputs, 44px heatmap cells ([#908](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/908)) ([1f1751e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1f1751e797c51ca7732443266477cb23a883d7a6)), closes [#885](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/885)
* **anomalies:** reconciliation banner titles, number formatting and holding link ([#919](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/919)) ([70a2e30](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/70a2e300a169b8cf6f1232c2e38b769ffc8d6bdd))
* **web:** admin pages no longer 404 when the me lookup fails transiently ([#898](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/898)) ([61dfabf](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/61dfabfa45cd764e01810b73fdd689500a353ec1))
* **web:** keep a loan repayment's margin when editing it ([#957](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/957)) ([33b3964](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/33b39643b57aa7da8d744191311396ff7bdf6413))
* **web:** keep the sidebar net worth in step with the URL scope on back/forward ([#903](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/903)) ([5d29d4f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5d29d4f2a46c51866bee70c1373f660db75dd40f))


### Performance Improvements

* **core:** incremental holdings cursor for the historical backfill ([#907](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/907)) ([48f0e41](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/48f0e41d582c97d2c820f2df143491bef0302e1e))
* **tax:** batch Vorabpauschale price lookups and apply estimates on Trades/Sparplan ([#963](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/963)) ([82e869e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/82e869ef7c033091c13519208db930d46f4ef214))
* **web:** dedicated loading skeleton for reports/documents ([#974](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/974)) ([38939fe](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/38939fefb9e850018a4eafba3be33abf37c2de99))
* **web:** stream Income and Instruments pages behind Suspense ([#968](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/968)) ([7723625](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7723625209938ce5e9d3f7af86e43d8f158fcee0))

## [0.2.0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.22...v0.2.0) (2026-10-13)


### ⚠ BREAKING CHANGES

* **security:** read-scope side effects, log redaction, input validation, subprocess env, encryption guards, token lifecycle, dep overrides ([#884](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/884))
* **api:** income SQL parity, draft filter, backfill net-worth parity, return pct, split-aware walk, period P&L, cache keys, pagination, UTC anchors ([#882](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/882))

### Features

* **ux:** move tax-regime toggle to Settings ([#875](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/875)) ([54d3c6f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/54d3c6f04e0ff42cc1b5580f306caa373feb6ab7))
* **ux:** no truncated money, table scroll affordance, FAB inset, unified instrument logo, observed nits ([#890](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/890)) ([22c8eb1](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/22c8eb15084bda1028bcc5639ca09e6ec61ff810))
* **ux:** one gain story and at-cost row treatment ([#888](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/888)) ([d88b8c5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d88b8c572ccfae875b0d7f9383a62ef2dd974a16))
* **ux:** scope, range and period as URL state ([#892](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/892)) ([4bd9934](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4bd9934eb81fd665d721d81df942cb32a04e61ac))


### Bug Fixes

* **a11y,i18n:** keyboard targets, labels, names, colour, landmarks, motion, hit areas, locale formatting ([#883](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/883)) ([87683fe](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/87683fef869844a60ffee7f92e76ec3759ce248e))
* **api:** income SQL parity, draft filter, backfill net-worth parity, return pct, split-aware walk, period P&L, cache keys, pagination, UTC anchors ([#882](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/882)) ([810f2a7](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/810f2a7686481f78bd2b2d6b2a7b791cc6223941))
* **api:** key rate limit per credential, forward client IP, 429 UI state ([#877](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/877)) ([df1776f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/df1776f9bf517779d6f32ef75f41c78633c55e88))
* **core,api:** finish the decimal sweep and [#691](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/691) core edges ([#887](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/887)) ([5b63791](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5b637913943ea7d82917665b5e15beb6e2d268d3))
* **core:** transfer flows in TWR, FX fallback, transfer cost basis, at-cost allocation, same-day XIRR ([#876](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/876)) ([74535c4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/74535c4bb8d61bdd4681b92c758e75b5b1120132))
* **security:** instrument upgrade tiers, PAT admin default, OIDC email_verified, audit-log order, inbox keys ([#873](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/873)) ([6c236a3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/6c236a337712cb59583ba60dd133250ece9d5bad))
* **security:** read-scope side effects, log redaction, input validation, subprocess env, encryption guards, token lifecycle, dep overrides ([#884](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/884)) ([1de3110](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1de3110faadc0e3211212aa4f763492efbbeb5de))
* **tax:** harvest asset filter, TF on distributions, loss-pot netting, ID final-tax scope, rate/period defaults ([#881](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/881)) ([77db0cb](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/77db0cbe61a234fba2bc3f1ec225580a2dab2eb9))
* **web:** 401 handling, locale decimal input, chart holder scope, anomaly badge, offline locales, error boundaries, key warning ([#878](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/878)) ([a9a4b90](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/a9a4b900bb31f00a244a503b92f937cdac7bfa24))
* **web:** keep Holdings filter chips clear of the search box at tablet widths ([#893](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/893)) ([6c9891d](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/6c9891d8227144d746007051b28246d603b543ce))
* **web:** move collectFxMissing out of the client banner module ([#879](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/879)) ([ad51498](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ad514989de341578ac627a5e282f5ae11bf9ff01))
* **web:** portfolio edges, overlay sizes, polling/PWA hygiene, dead code, api-client timeout, code-splitting ([#886](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/886)) ([bc56bca](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/bc56bca79f2fad157dd7803ec36dec85c0e33060))


### Performance Improvements

* **api:** refresh scope, FX/benchmark refetch, backfill batching, corp-action index, job robustness, provider timeouts ([#889](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/889)) ([1fe35d5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1fe35d515dc7095db42f2ff8c0f00efe80c4a167))

## [0.1.22](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.21...v0.1.22) (2026-10-12)


### Features

* **web:** add Open Graph / Twitter social preview card ([#799](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/799)) ([5950fe4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5950fe4d79747418841cc44d4c03a6b40d8fb7fd))

## [0.1.21](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.20...v0.1.21) (2026-10-08)


### Bug Fixes

* **db:** enable RLS on backfill_jobs and guard against future gaps ([#796](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/796)) ([94805cd](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/94805cd100d7eb339b063c6df26a3ffee8d3f39b))

## [0.1.20](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.19...v0.1.20) (2026-10-07)


### Bug Fixes

* address app audit findings ([#786](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/786)) ([3ad6664](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3ad666430e4936c9e2230f6591d0993a6548c2bd))
* **web:** address UI review findings ([#795](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/795)) ([2783ba4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2783ba4a9b1d65836ede5c417d80f7c253a74e7f))

## [0.1.19](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.18...v0.1.19) (2026-09-16)


### Features

* **backfill:** split large portfolios into per-instrument sub-jobs ([#772](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/772)) ([ef6d91f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ef6d91f7acaca5ecc1a6fc491368cc5a0cc2a06e))


### Bug Fixes

* **backfill:** use pg-boss's built-in heartbeat for faster crash detection ([#770](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/770)) ([96cda31](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/96cda31b2fc2391aea2a18fa2c4517d7e02e0b81))
* **web:** show xirrYoungHint on insights hero XIRR card for young portfolios ([#762](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/762)) ([#771](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/771)) ([26befcf](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/26befcfa3cb87cd1bd5dc6b7ac2a5ee0954b8c1d))

## [0.1.18](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.17...v0.1.18) (2026-09-15)


### Bug Fixes

* **admin:** exclude created-state rows from inProgress for cron-only queues ([#765](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/765)) ([cee33d8](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/cee33d84d79c888d1403c77ee97e560c58361c7f))
* **backfill:** widen backfill-portfolio expireInSeconds to 2400s ([#766](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/766)) ([978757e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/978757e1caf3466ffa3ed8a8a157d5fdcb9ea828))
* **core:** cap XIRR at XIRR_MAX_RATE to suppress absurd annualized returns ([#767](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/767)) ([3b47257](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3b47257626d41d2cac63492d5360ac9704f55033))
* **web:** make global search result clicks navigate, surface search failures ([#768](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/768)) ([a41ccdd](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/a41ccddb3c3e1c3c900758196c8e4510c50a08e0))

## [0.1.17](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.16...v0.1.17) (2026-09-14)


### Features

* **web:** tooltip on the hero overlay chart ([#754](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/754)) ([8ae485a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8ae485a3b7b5cfac01c408f223d78eb353938ef8))


### Bug Fixes

* **backfill:** distinguish provider throws from empty results ([#749](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/749)) ([#759](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/759)) ([adebdd2](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/adebdd23d9959c344afd8b159bd4e784ab5a416d))
* **bonds:** propagate manual price into historical prices series ([#757](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/757)) ([045db5a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/045db5a557b3e9e28ea55c66237cac111546c800))
* **web:** source draft/selection/batch ops from accumulated+flagged view in transactions table ([a0774b5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/a0774b5e6ccbc085706528a4b5708dd3a381971a))

## [0.1.16](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.15...v0.1.16) (2026-09-13)


### Features

* **bonds:** support Indonesian retail bonds/sukuk end to end ([#751](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/751)) ([24116bc](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/24116bc5ea3b9ac8a0d1983158b9be2f41f0afa9))


### Bug Fixes

* **backfill:** chunk force re-run into per-portfolio jobs, guard dead feeds ([#746](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/746)) ([95060f5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/95060f5a5aca21c30bf9df90938dce99e619cccb))
* **core:** value transfers and unpriced holdings correctly ([#747](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/747)) ([9c2d8ed](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9c2d8ed57c825ca3ecbedebc076c0d9988aef809))

## [0.1.15](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.14...v0.1.15) (2026-09-13)


### Bug Fixes

* **insights:** correct aggregate TWR artifacts, per-year XIRR, and stale-price movers ([#738](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/738)) ([5646e08](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5646e08135684508d43b081041739c2e3569b409))
* **nav:** stop dialogs from permanently hiding the mobile bottom nav ([#734](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/734)) ([190b158](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/190b158a704cbfd476d89c6307c582df0b4e0837))
* UI polish — instrument name, sidebar alignment, transactions width, benchmark legend ([#742](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/742)) ([2a6ec3b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2a6ec3bcf364c394145b27c68c5ac6edb3190ae9))

## [0.1.14](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.13...v0.1.14) (2026-09-12)


### Features

* **income:** replace day-grid calendar with rolling 12-month logo strip ([#729](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/729)) ([b974d0b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b974d0b5e4dae5a693522eab9d82075f6a1cea29))


### Bug Fixes

* benchmark chart gaps, tax report holder grouping, activity page alignment ([#733](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/733)) ([f7f044f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f7f044fe023d90ca397c32f3a83bc0cc57682683))
* **income:** responsive stat card grid, yields table threshold, and truncation ([#730](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/730)) ([5e1501b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5e1501bd44d02d390666c5d1635145fe67663570))
* **instrument-detail:** reorganize layout, hero header, and main/sidebar split ([#731](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/731)) ([1e355ae](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1e355aefb36f802d41d456f4f6e1b19509373b34))

## [0.1.13](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.12...v0.1.13) (2026-09-10)


### Features

* **deploy:** pull prod images from GHCR; publish web image from CI ([#728](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/728)) ([bdf0015](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/bdf0015c583a4f0d498689994d0b202067b5f2ac))
* expand seed-demo data to cover 2020-2025 ([#727](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/727)) ([07d48ec](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/07d48ecf861a4cb929a5c318e3f299e2797b4062))


### Bug Fixes

* exclude bot-authored PRs by author, not actor; correct guard comment ([#722](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/722)) ([3ca4cf1](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3ca4cf1d95f9af8667785084b1aa2ca8722c704f))
* resolve remaining UI nits — key warning, centering, portfolio grid, admin heading, toggle layout ([#725](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/725)) ([4f0d709](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4f0d70920ab8a8ffbfd1355dac5f9862ede895c8))
* resolve UI nits across settings, admin, insights, activity, reports, and tax ([#724](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/724)) ([febcb96](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/febcb96d11a825dc0c2a0f3002b50a641b1885ff))
* **ui:** refine sidebar layouts, chart placement, and card styling across pages ([#726](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/726)) ([807dd76](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/807dd765734e325c380fba5bf8347fa5ad566785))
* **ui:** standardize holdings sidebar, banners, and page headers ([#721](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/721)) ([0fb43cd](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0fb43cd53267ac6ecff6710766d47202d2a6398e))

## [0.1.12](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.11...v0.1.12) (2026-09-09)


### Bug Fixes

* **web:** make merger portfolio picker onChange required, add coverage tests ([b829a0d](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b829a0d7b7936bc35f686f102a61f17ea48c3922)), closes [#719](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/719)
* **web:** move alert banners to main column, drop redundant desktop page titles ([#718](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/718)) ([21c031a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/21c031affd42e7f3493ea4b647e173e85d3900ba))
* **web:** move income stat cards + cash interest to sidebar, seasonality full width ([#717](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/717)) ([5eb68dd](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5eb68ddcb68b848828184718cb92343b52b67c9d))
* **web:** standardize add modal visuals — flat fields, merger-only picker, consistent radius ([f2a59f0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f2a59f0dbc637047fb256e2d393b97e2dedeba42))
* **web:** standardize add modal visuals — flat fields, merger-only picker, consistent radius ([8d32e57](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8d32e572d71e66bf8a1935d3ef5da6c7fbd9dd09)), closes [#692](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/692)
* **web:** unify settings/admin visual style — sleeker layout without card boxes ([#715](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/715)) ([3368383](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3368383cabe1e773ff603400b1f479060e6622c1))

## [0.1.11](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.10...v0.1.11) (2026-09-09)


### Bug Fixes

* **web:** container-scope Holdings sidebar cards, standardize table toolbars ([#714](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/714)) ([5c13ea5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5c13ea51836a43d035f3e453027187b86d3113ec))
* **web:** increase sidebar sticky top offset to clear 62px header ([#712](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/712)) ([2423560](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2423560e89b79fd389e500b589a5f4482edef8b7))
* **web:** remove open-trade chevron, adapt detail sheet for open trades ([#711](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/711)) ([0edd2d1](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0edd2d18e9369af971b56bd7821fa535d080d6dd)), closes [#696](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/696)

## [0.1.10](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.9...v0.1.10) (2026-09-08)


### Bug Fixes

* **core,api:** add sanity checks to prevent implausible insights metrics ([#702](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/702)) ([a78893b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/a78893b66835e17785ba60c80027604db50d83cc))
* **infra:** drop Swarm-only external secrets from prod compose ([#688](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/688)) ([21f40bb](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/21f40bb62f3ac13478bb5322b5c4e6f17a254fdf))
* **web:** add overscroll-contain to desktop sidebar ([#708](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/708)) ([b2c0012](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b2c0012c6ab76b096644c501da21e872a626d8ff))
* **web:** improve trades table chevron UX and symbol truncation ([#707](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/707)) ([7cd4db0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7cd4db091ac138cc496a96c7c9ee9dfa25c53a5d))
* **web:** restructure desktop layout — promote holdings hero, widen search, standardize tables ([#705](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/705)) ([cafdbe1](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/cafdbe1a215335ece6cff7cefb6c252704798e52))
* **web:** restructure income report — stat cards as horizontal strip ([#706](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/706)) ([8c6b88e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8c6b88e98d7ee81ffa7309e97e9defc08e90cdc4))
* **web:** revert settings/admin from overlay modals to full-page routes ([#704](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/704)) ([d02c2f3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d02c2f3cb79427ffb7376584529ada9fba97d62d))
* **web:** standardize card border-radius across admin and app ([#709](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/709)) ([6c9b28b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/6c9b28bcc3306e741a46284ae050103a6919ff71))
* **web:** Tax page crash — remove re-render cascade in LossCarryforwardEditor ([#701](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/701)) ([5c1168b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5c1168b75cd497101493cbee6f7c9a1e6d695e9c))
* **web:** unified corporate action form with merger type + add modal visual standardization ([#703](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/703)) ([2b74c93](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2b74c93e87e2aa6b619655158bb31754797ad59c))

## [0.1.9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.8...v0.1.9) (2026-09-08)


### Features

* **api:** populate benchmark fields on single-portfolio history ([#600](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/600)) ([e4c6e9c](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e4c6e9c208ee02420320afe65090101f3247ce2d))
* **auth:** migrate local users to OIDC on email collision ([#680](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/680)) ([64c1e11](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/64c1e1193a4918bc282d0aa6ce708c23d05ac1a5))
* **income:** forward-looking payment calendar with company logos ([#602](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/602)) ([#677](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/677)) ([9bbf810](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9bbf810868ee415fa83895f92a113626ed048cf9))
* **income:** group timeline events by instrument ([#663](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/663)) ([d6237c8](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d6237c83e0aa11a9e7e4f00bd2a042d7005b6fbb))
* **insights:** add composition card with allocation drill-downs ([d17defd](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d17defda52e9de595cc40685dada407265915d0c)), closes [#599](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/599)
* **insights:** per-year returns with multi-benchmark comparison ([#595](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/595)) ([#682](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/682)) ([4ac1839](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4ac18394ff105ecac477010968e9cd12f3aeba34))
* **instrument:** show EPS expected vs. actual history on the instrument card ([#676](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/676)) ([befaa8a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/befaa8a8068c0931aece738133a1eec93620f32f))
* model mergers as first-class corporate actions ([#577](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/577)) ([#681](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/681)) ([063dc9f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/063dc9ff1777cb610588d81254466120db65d5e9))
* overlay benchmark on Holdings wealth chart ([#600](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/600)) ([f283209](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f283209b424e1f001e98a3f7dabe60cba697bb8f))
* responsive sidepanel layout for Holdings, Instruments, Income, Savings ([#667](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/667)) ([11f77d8](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/11f77d82a7847b68050a08a2658ebe44451b8f05))
* **tax:** add per-pot breakdown with netGainLoss, used, carryForwardApplied to CoverageCard ([#547](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/547)) ([#672](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/672)) ([4683362](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4683362565285f63dcc09dd1b24cd1311db6b4e0))
* **tax:** restructure /tax page with Vorabpauschale, coverage card, and loss carry-forward editor ([#668](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/668)) ([03bc925](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/03bc925a152b4a21ca2118f1f59f8e220adc6461))
* **web:** add HeroOverlayChart for two-line benchmark comparison ([66c86e5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/66c86e5e633e5b2ba8c4927dcce9d17ec1b95e7e))
* **web:** merge AddTransactionMenu and DesktopShell into one CSS-switched overlay ([#669](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/669)) ([#678](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/678)) ([4eb7718](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4eb77184349496bb4ce04601c3a36fc6bf63e6a8))
* **web:** overlay chrome migration — single-tree DialogContent, task/refinement/chrome tiers ([#625](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/625)) ([26ed6a5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/26ed6a53051cbfc743cb9b6d750e0dd31cb9080f))
* **web:** render TWR-normalized hero overlay in NetWorthHistoryChart ([52e8414](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/52e84148de7732d6ccd1c2f7c25f20ab1ffedc10))
* **web:** rewire HeroGlanceCard pills to TWR % + benchmark delta ([4f030af](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4f030af779ccc5f429f92f2ae9e17212bfb4a46a))
* **web:** show page title and back-nav in desktop topbar ([#598](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/598)) ([#662](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/662)) ([c02548a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c02548ac841b5b539f59ea0b7052aaf54fd4ec23))
* widescreen sidepanel layout for Activity page ([#665](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/665)) ([8668653](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/8668653aa5cdef804b21edfecedbee7cfc2628e8))
* widescreen sidepanel layout for Trades page ([#666](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/666)) ([53615d9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/53615d9be6a00d6c0101d7fdcca6016d1090d949))


### Bug Fixes

* **api,web:** local auth correctness bugs, first-run admin bootstrap, and change-password UI ([#657](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/657)) ([dd4c241](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/dd4c2419d952c58a11d64bb32e32e88f883378a4))
* **api:** let PATs carry admin in local development only ([#631](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/631)) ([a48c21b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/a48c21b09b85f308a76a9f00e5557b9ad0a86497))
* **api:** pre-release v0.2.0 — concurrent confirm, money-as-decimal, bodyLimit ([#685](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/685)) ([ee393d0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ee393d0403cddc796e83b016bde5fe0f487242e0))
* **core,api:** pre-release v0.2.0 — income track, ID tax regime, forecast seed ([#687](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/687)) ([0e526e2](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0e526e21c7b22b78a3c8bf65b57c50f5365c8311))
* **core,api:** pre-release v0.2.0 — merger-aware engine, cross-currency transfer, income SQL ([#686](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/686)) ([61bd4e6](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/61bd4e6578a65723eadc403dd7d63ab0ea0d8a62))
* **db:** keep non-enum statements transactional in enum-adding migrations ([#655](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/655)) ([ca455c9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ca455c9589fe5833c1b3e1ea254f50df08eda616)), closes [#654](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/654)
* **db:** run enum-adding migrations outside a transaction ([#645](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/645)) ([6e37e8b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/6e37e8b84389b49c334a385863772b18cdc2e239))
* **dev:** wire up the PGlite dev workflow PR [#627](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/627) shipped but never configured ([092656a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/092656ac08d1912e2ecd93a5db8eec7c44e5991a))
* **security,infra:** pre-release v0.2.0 — CVE pin, prod secrets, IDOR cache key, scoped ownership ([#683](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/683)) ([ddabefd](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ddabefdb968d85d70017d2fa92f7a844ab8818b1))
* **web,api:** hero pill math + symbol prop + benchmark cache ([ef1b5b4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ef1b5b4038286644f82029813f5288b6db0407a5))
* **web:** back-press closes only the topmost open Dialog/Sheet/CommandDialog ([#673](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/673)) ([3ccd246](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3ccd246e8ae9baec38b9475d297ee4e596878d4e))
* **web:** break hero snapshot useEffect re-render loop ([a2026c3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/a2026c3ce0b5bcb555df1957945046bf0e347d83))
* **web:** decide submit-button footer chrome by host, not viewport ([#674](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/674)) ([718b819](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/718b819774d2da867bdc0050a28444cf476bac69))
* **web:** make local password auth work end to end ([aaa11e4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/aaa11e46ec4793e9e7623b8800e25078b1c674d1))
* **web:** onboarding inputs now use &lt;Input&gt;, fixing iOS zoom-to-focus ([#624](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/624)) ([5ccb579](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5ccb5796f7019e6f5bfbab687eaa8e08d8c53c23))
* **web:** pre-release v0.2.0 — a11y row keys, kpi-picker CSS-switch, segment loading/error ([#684](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/684)) ([af72f02](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/af72f0263140c98f166881138ca0f2c43b70c3a0))

## [0.1.8](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.7...v0.1.8) (2026-07-25)


### Features

* **api,web:** local password auth + PAT-first auth (issue [#82](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/82)) ([bd3a9f4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/bd3a9f49a180bce8e489a7a2b17182a0216c2fdf))
* dev server tweaks — PGlite, DEV_AUTH_TOKEN, Makefile targets ([65e5f7f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/65e5f7fa1f98370151da6c31f6c04bd3e519278f))

## [0.1.7](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.6...v0.1.7) (2026-07-25)


### Features

* **web:** admin import strategy/storage/stats (PR B2/3) ([#621](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/621)) ([c62fbec](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c62fbecba9bbfce94fafc1607355260c4d01378a))
* **web:** admin providers/vision card-row lists (PR B1/3) ([#620](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/620)) ([4934da3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4934da353a5382c99a95757b7e7a848e26d710ab))
* **web:** admin users/jobs card lists (PR B3/3) ([#622](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/622)) ([b6eac0f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b6eac0f8a5b6cba8e91c13ad350a90df71b3ebe3))
* **web:** faithful Add/Edit/Detail transaction flows matching v2 design ([#623](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/623)) ([c3d923f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/c3d923f992a50e0199e7d504fb40957afac38834))


### Bug Fixes

* **web:** disable Zod JIT to suppress CSP unsafe-eval violation ([463aac3](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/463aac3bd7ce47ddbd7aa6412445e07f420e9415))
* **web:** settings/profile UI bugs from the v2 redesign ([#618](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/618)) ([47a365e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/47a365e1dd98f5724badd8315d0814e6b99201aa))

## [0.1.6](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.5...v0.1.6) (2026-07-24)


### Features

* add .crs/dock.json for mullion dev launcher ([#614](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/614)) ([367a616](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/367a616ece8b3382345644d50bda41959e0627f1))


### Bug Fixes

* **web:** dedupe concurrent Authentik refresh-token rotation ([#616](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/616)) ([3b6a251](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3b6a2515861952de96635fd14407408827115970))

## [0.1.5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.4...v0.1.5) (2026-07-23)


### Features

* Add/Edit Transaction v2 — responsive modal + bucket switcher ([#583](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/583)) ([078ef07](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/078ef07d875d35a1dc3b55b8dc2dccb4959a2097))
* Admin modal — intercepting [@modal](https://github.com/modal) route (Admin Settings v2) ([#608](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/608)) ([e9bfa2c](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e9bfa2c2f9c54df74fcb5de32bf1aeb55dc84cfb))
* Settings modal — intercepting [@modal](https://github.com/modal) route (ProfileSettings v2) ([#606](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/606)) ([b530335](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b53033546e244c03c58431734429c77fbec2f3fa))
* Transaction Detail v2 — desktop Dialog + label/subtitle fidelity ([#605](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/605)) ([1e6e9f5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1e6e9f53ae610f740baa462e4e65acbcade970b0))

## [0.1.4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/compare/v0.1.3...v0.1.4) (2026-07-19)


### Features

* add birth year for adult holders and time-to-retirement forecast target ([#539](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/539)) ([366ae05](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/366ae05fa79ada840e7dbf1a93c92553fd8cd056))
* add birth year for adult holders and time-to-retirement forecast target ([#539](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/539)) ([9fd6bf9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9fd6bf9aed929dc5e090a512593b984750e930f9))
* add the Pocket onboarding flow ([#574](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/574)) ([0b7077e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0b7077e2549c341fc354407ce49d0c383592e4ab))
* **admin:** address PR [#516](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/516) review — rate-limit, self-delete guard, i18n, ConfirmActionDialog ([25e3bc8](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/25e3bc87162a9cb476f64d930611d917f278a4af))
* **admin:** admin Users section with per-user usage ([#486](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/486)) ([fb0d4db](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/fb0d4db25b1c0be979341f976783ecb5bb912869))
* **admin:** admin Users section with per-user usage ([#486](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/486)) ([fb0d4db](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/fb0d4db25b1c0be979341f976783ecb5bb912869))
* **api,web,core:** add drawdown, volatility, streaks, benchmark, concentration insights ([9f817a6](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/9f817a691deb5a0e016d468df141df3167de53f8))
* collapsible year groups + monthly sub-grouping in income timeline ([370431f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/370431fa05e35c5d1c0d94820e5b854ffe8ce8fb))
* collapsible year groups + monthly sub-grouping in income timeline ([19676e0](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/19676e05707278a16df032208046c9b943d4fa4a))
* customizable Insights benchmark reference ([7517c0b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7517c0ba8721911b4171fef13fb9231a4f1afbaa))
* decompose 14 web components into sub-modules ([#571](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/571)) ([88011e6](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/88011e67fd53138b339d584202304b99d2438d5c))
* instrument fundamentals card ([#542](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/542)) ([4f81fbf](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4f81fbf26efa9a5ebeb10bb80a54ba29cba35ec8))
* monthly/yearly best-performer sections on Insights ([0b7b3fe](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0b7b3fecc0b2220d576b47e8914e5ee6fcf9ef4b))
* prefer Yahoo autocomplete for clean instrument displayName ([#395](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/395)) ([#545](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/545)) ([b5bee8e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b5bee8ef766caab9056a9c8ff44a8cc8f0595351))
* show company logos via logo.dev ([04d861a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/04d861a5d808bd374217abbec9f778d16805364e))
* show company logos via logo.dev, fall back to monogram ([d528706](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d528706d8ceaf3b94294f7a1d7977edf656d259e))
* sync Pocket UI components to Claude Design ([#556](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/556)) ([373ed2a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/373ed2ae7b09e80a2b828600cb4aa345dc302f01))
* **web,api:** admin Users section with per-user usage ([#486](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/486)) ([1ffef56](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/1ffef569c48c9ab09402036e4e2e5c3753921b09))
* **web:** add Install App settings page as PWA install fallback ([#475](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/475)) ([#517](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/517)) ([d23e19f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d23e19f28f393b4b18495064e07f02a9777d880a))
* **web:** add portfolio/account-holder shortcuts to the + quick-add menu ([165f8d9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/165f8d984daed6e4d2f7b43176d9fdd8a2c74427))
* **web:** add portfolio/account-holder shortcuts to the + quick-add menu ([3c3048b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/3c3048b22a4c1f99d8270ae82753b1f988987916))
* **web:** add tooltips to the remaining charts ([#478](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/478)) ([#491](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/491)) ([89df449](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/89df449376ae25eca97e476e3ac34f3889cebf2d))
* **web:** custom styled date picker for all date input fields ([#493](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/493)) ([4bb23b8](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4bb23b8db7440c9bad2a59cae6d2ce530e08c2c2))
* **web:** mobile floating + button (FAB) with bottom content clearance ([#532](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/532)) ([79ac9f9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/79ac9f9a9ca1f0f81691101ca8176f69b940ac63)), closes [#474](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/474)
* **web:** mobile theme auto-switch + settings appearance selector ([#474](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/474)) ([#495](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/495)) ([d87e0ac](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/d87e0acd4fecfa1b290dd3af962846fae9537990))
* **web:** mobile-responsive admin pages with iOS-style reorder mode ([#535](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/535)) ([f864e54](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f864e54d3b9ef42d405cb681526b19c43eb846e6))
* **web:** sort the remaining tables (disposal, lots, tax, tax-reports, import, api-tokens) ([#496](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/496)) ([ba97f8c](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ba97f8c6016278c9b2e7d003091da6c618a7f1aa))


### Bug Fixes

* "Show flagged only" fetches flagged rows by id instead of filtering the loaded page ([#567](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/567)) ([65417b9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/65417b9c21f95692bab2fccb52626008d960ac52))
* activity hero stats (Invested/Proceeds) undercount for all-portfolios view, streamline banners ([#592](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/592)) ([63e8483](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/63e8483ada31a5f77e76066e046b1c8e42a908e7))
* activity page cash flow mix, avg order, most bought/sold stats broken ([#579](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/579)) ([#582](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/582)) ([4054fd8](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4054fd82b77ce09845dfadc60044bc484abc2a72))
* address review — crud.ts formatting, enrichRows timing scope ([411f4fa](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/411f4faf2d2997f41ebb552d91f6ab7aa867ce8a))
* address review — stale cache invalidation, forwardRef, tests ([2608f9c](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2608f9ccf3cab94be1d77153db933aecd3a04eb4))
* address review comments - load-more button, auto-expand on filter, aria-expanded, row dividers, dead key ([b9aabf4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b9aabf4f4420956544bd4fae54aa24d5bb302beb))
* address review comments - risk-free rate wipe, unused onSaved prop, currency comment ([f287998](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f2879986b5ab74908cf81a3b761216b3669ab222))
* address review feedback on logo.dev logos (PR [#543](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/543)) ([474b11d](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/474b11d5a22531de76c2158d7fdebfb7c4f7ce2d))
* **caller:** trigger on issue_comment only (drop pull_request_review_comment) ([#528](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/528)) ([4966f30](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4966f30c717cda77e0b3f2c75c362308e807130b))
* carry forward last-known close for held-but-unpriced instruments in daily snapshots ([b50fe02](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/b50fe02d835f7df94a559c04222bd0908c5fe195))
* **ci:** gate [@claude](https://github.com/claude) on author_association; enable real PR reviews ([#554](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/554)) ([dc5a70b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/dc5a70b9332f08ff2ba8d71e2a2553e1f89c27af))
* **ci:** use wildcard Bash allow-rules for the Claude Code action ([#502](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/502)) ([f71a9c5](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/f71a9c57c3f56385ada0d7091d8f7b5a963848e9))
* clicking a flagged 'Needs review' row doesn't open edit modal ([#580](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/580)) ([53d4400](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/53d4400a4242305f3b1db1da3cfd9583ca6b6c49))
* FX-convert the transaction summary across currencies ([#594](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/594)) ([dc12724](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/dc1272436f3ebfe217300747dbcdb319f40f4a6f))
* mobile add-transaction FAB shape and position ([#563](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/563)) ([#566](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/566)) ([59c902a](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/59c902ad14c268c158001f2377426ebd9e6ba900))
* react holdings subtitle to portfolio/display currency instead of hardcoding 'live IDX prices' ([#576](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/576)) ([7734e57](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/7734e57274bc7d3665aa96b42eb117eb973fb14d))
* remove duplicate admin link from desktop settings rail ([#578](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/578)) ([28e0f29](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/28e0f29200c66d2882decc0f5270999cc8bc3870))
* require trusted author for hermes.yml on-demand trigger ([#557](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/557)) ([cee2648](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/cee26487b2d66c1c32403591cde43d6964e6a224))
* reset custom scroll container to top on route change ([#590](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/590)) ([4f74222](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4f74222441b0300370e29176e4869fe17d47cd85))
* resolve 3 open CodeQL code-scanning alerts ([#575](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/575)) ([379b5e8](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/379b5e8b61adf45cfb944c401ebb481262ab3afd))
* restore CI/pre-commit tooling drift regressed since PR [#540](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/540) ([#544](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/544)) ([bb467a4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/bb467a4b3de59ac3ff17ec6a71f6a1c90a1a0f10))
* restore prod logo.dev token inlining and mobile FAB tap target ([#561](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/561)) ([cbc568c](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/cbc568ce5847aea5b05f8a34b98f0765f042c915))
* surface dividend per-share and share count ([#508](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/508)) ([#519](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/519)) ([e9d3672](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e9d3672566056617d4c8bf2a9f3999d037d561d9))
* **web,api,core:** mobile-friendly yields table + clean displayName across income surfaces ([#480](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/480)) ([#494](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/494)) ([4287be8](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/4287be8324f19e5be0105627c7a9775fa613ba49))
* **web,api:** aggregate Activity view year filter + Load more ([#512](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/512)) ([a5976c1](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/a5976c190d46a447a68a50ad29f13357e9b2fa3c))
* **web:** compact yields-table mobile card layout (no badge, two-line) ([#534](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/534)) ([0e8178d](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0e8178d20e7579c111433c289d4ee78b56e036b1))
* **web:** fix broken +-menu import, donut focus outline, uneven mobile stat rows, and landing demo currency ([#489](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/489)) ([ffa8656](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/ffa865682d20656e51aaefc80cb63f583d6498c9))
* **web:** gate corporate-action and instrument editing behind isAdmin ([#441](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/441)) ([#541](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/541)) ([0bc7dc9](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/0bc7dc9d8c9a3b4bf5cc25d52b54ef29e3fb39db))
* **web:** mobile-responsive instrument detail page tables and chart ([#536](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/536)) ([5e93069](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5e93069dbd722d37518c174ec2ac0400edac4c3f))
* **web:** pin manual-entry save button, spread tabs, fix sheet drag-close ([#472](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/472)) ([#490](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/490)) ([831929b](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/831929b68364005c7ec0aca6627d0f6034e7d6ed))
* **web:** resolve iOS PWA display gaps and sheet scroll/keyboard UX ([#472](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/472)) ([#505](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/505)) ([5d021dc](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/5d021dcee9fd3d7ef907770b01becd040a9b050d))
* **web:** resolve PWA force-logout and stale session ([#484](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/484)) ([#506](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/506)) ([40dc26f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/40dc26f73e8fa581db4f5fb0286dc65c11ee9d1e))
* **web:** resolve remaining sheet UX issues ([#472](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/472)) ([#499](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/499)) ([0849445](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/08494453808e59f2d40b0af2bae05e4bb751868d))
* **web:** stash cols in a ref so useTableSort sort callback is never stale ([#498](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/498)) ([#514](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/514)) ([e3f5d7f](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/e3f5d7feea398d0ee32a8840edff2c247cbc36ca))
* **web:** unify favicon/PWA/splash icons with the in-app Layers mark ([#503](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/503)) ([01e1488](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/01e1488a4d72c17e35578cd3d52ec409bd07e63a))
* **web:** wait for font swap before capturing demo screenshots ([#468](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/468)) ([dbbb6ec](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/dbbb6ec2299994faa0089ea9c5ac5abff50107c7))
* **web:** wire toast.success for admin token revoke/delete actions ([6781af4](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/6781af4849f24179e6be199a571c21101918704e))


### Performance Improvements

* add pg_trgm indexes for transaction/instrument search ([2d2d66e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/2d2d66e50c2793a53d3a71cc045d1fc6bd62ba4b))
* tab navigation performance optimization (Phase 1–8) ([#509](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/509)) ([a4ee16e](https://github.com/s3ntin3l8/pocket-portfolio-tracker/commit/a4ee16e2601cd209d3293db7f382791522ae2b1a)), closes [#507](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/507)

## [0.1.3](https://github.com/s3ntin3l8/portfolio-tracker/compare/v0.1.2...v0.1.3) (2026-07-12)


### Features

* **web:** real drag-to-close bottom sheets + mobile/PWA polish ([#463](https://github.com/s3ntin3l8/portfolio-tracker/issues/463)) ([7f338bb](https://github.com/s3ntin3l8/portfolio-tracker/commit/7f338bb541966db2a9ae2fdac980d47c5a60bdd4))


### Bug Fixes

* **web:** repaint bottom nav on PWA resume, add loading transitions ([#451](https://github.com/s3ntin3l8/portfolio-tracker/issues/451)) ([#453](https://github.com/s3ntin3l8/portfolio-tracker/issues/453)) ([8adce32](https://github.com/s3ntin3l8/portfolio-tracker/commit/8adce324ec9909437560557f3b6aea96fd91a549))
* **web:** stop mobile IDR stat rows from overflowing/clipping ([#461](https://github.com/s3ntin3l8/portfolio-tracker/issues/461)) ([#464](https://github.com/s3ntin3l8/portfolio-tracker/issues/464)) ([ac9ea41](https://github.com/s3ntin3l8/portfolio-tracker/commit/ac9ea412df33a22bb432a5561145e595a0319212))
* **web:** unify display-currency scope, stop Activity banners dropping rows ([#465](https://github.com/s3ntin3l8/portfolio-tracker/issues/465)) ([#466](https://github.com/s3ntin3l8/portfolio-tracker/issues/466)) ([f7f2141](https://github.com/s3ntin3l8/portfolio-tracker/commit/f7f2141ff77ef9065f866972fdca925ac065c48c))
* **web:** widen and center desktop layout to reclaim wasted widescreen space ([#462](https://github.com/s3ntin3l8/portfolio-tracker/issues/462)) ([#467](https://github.com/s3ntin3l8/portfolio-tracker/issues/467)) ([6569995](https://github.com/s3ntin3l8/portfolio-tracker/commit/6569995d1123306f506cf523bede0f2596aa86e2))

## [0.1.2](https://github.com/s3ntin3l8/portfolio-tracker/compare/v0.1.1...v0.1.2) (2026-07-12)


### Features

* add data model, zod schemas, and the financial calc engine ([f394681](https://github.com/s3ntin3l8/portfolio-tracker/commit/f3946816c657847677501c2aefd0a6e79fcc18df))
* add manual cash-adjustment transaction type (3b remediation) ([#412](https://github.com/s3ntin3l8/portfolio-tracker/issues/412)) ([82202eb](https://github.com/s3ntin3l8/portfolio-tracker/commit/82202ebc63153ff3b02724c38a8d733ca637064c))
* add tax-reports inbox (TR postbox fetch + user uploads) ([#437](https://github.com/s3ntin3l8/portfolio-tracker/issues/437)) ([5914ba1](https://github.com/s3ntin3l8/portfolio-tracker/commit/5914ba1c6f5d25963b440480570e2e20fd3e355e))
* admin-configurable market-data providers ([#102](https://github.com/s3ntin3l8/portfolio-tracker/issues/102)) ([d30af1f](https://github.com/s3ntin3l8/portfolio-tracker/commit/d30af1fa5f79411cea46594b2295a8486e0c7cb3))
* **allocation:** target drift + rebalancing hint on dashboard ([#125](https://github.com/s3ntin3l8/portfolio-tracker/issues/125) phase 2) ([#284](https://github.com/s3ntin3l8/portfolio-tracker/issues/284)) ([c829eeb](https://github.com/s3ntin3l8/portfolio-tracker/commit/c829eeba46b8f7a099927098b40395318feb8d6f))
* **api,core,web:** record fund mergers (Fondsverschmelzung) as paired sell+buy ([#220](https://github.com/s3ntin3l8/portfolio-tracker/issues/220)) ([0b9b6da](https://github.com/s3ntin3l8/portfolio-tracker/commit/0b9b6da07d2c022dfdc0f94957538bb7bb6ccf43))
* **api,db:** multi-source transaction enrichment — transaction_sources ([#230](https://github.com/s3ntin3l8/portfolio-tracker/issues/230)) ([#251](https://github.com/s3ntin3l8/portfolio-tracker/issues/251)) ([b3e3c38](https://github.com/s3ntin3l8/portfolio-tracker/commit/b3e3c38bef11bb1f2769388209135b657833f9bc))
* **api,web,db:** admin-configurable market-data providers ([f5c7685](https://github.com/s3ntin3l8/portfolio-tracker/commit/f5c768578da34e5d930ae3c3f4943ed73663773d))
* **api,web,db:** systematic PDF/receipt storage for all import sources ([#231](https://github.com/s3ntin3l8/portfolio-tracker/issues/231)) ([#247](https://github.com/s3ntin3l8/portfolio-tracker/issues/247)) ([8c194eb](https://github.com/s3ntin3l8/portfolio-tracker/commit/8c194ebd821fc549dcbd03ad1a4796ffb15aafc3))
* **api,web,market-data:** surface provider API usage/quota in admin ([c1787ae](https://github.com/s3ntin3l8/portfolio-tracker/commit/c1787ae0b6a0256eb25c80ec667a709a05177dce))
* **api,web:** admin provider API keys — DB-encrypted credential management ([#106](https://github.com/s3ntin3l8/portfolio-tracker/issues/106)) ([#184](https://github.com/s3ntin3l8/portfolio-tracker/issues/184)) ([f3c4d09](https://github.com/s3ntin3l8/portfolio-tracker/commit/f3c4d09e96a57196b8a5526d68aa435aedeb04f7))
* **api,web:** aggregate /income and /savings by account holder ([#235](https://github.com/s3ntin3l8/portfolio-tracker/issues/235)) ([#241](https://github.com/s3ntin3l8/portfolio-tracker/issues/241)) ([51d6a24](https://github.com/s3ntin3l8/portfolio-tracker/commit/51d6a240701bd009dc7af42b8c1b9a282f094993))
* **api,web:** background jobs panel + [#105](https://github.com/s3ntin3l8/portfolio-tracker/issues/105) multi-replica doc ([#187](https://github.com/s3ntin3l8/portfolio-tracker/issues/187)) ([07c0fcb](https://github.com/s3ntin3l8/portfolio-tracker/commit/07c0fcb019ca7436234bd66ddab18a0f4439839a))
* **api,web:** bulk-delete imports + group same-step uploads ([#379](https://github.com/s3ntin3l8/portfolio-tracker/issues/379)) ([e0f55c1](https://github.com/s3ntin3l8/portfolio-tracker/commit/e0f55c117bac86d9d596c16fd4a04f490dfa9288))
* **api,web:** clear discarded imports ([#153](https://github.com/s3ntin3l8/portfolio-tracker/issues/153)) ([#170](https://github.com/s3ntin3l8/portfolio-tracker/issues/170)) ([c927e67](https://github.com/s3ntin3l8/portfolio-tracker/commit/c927e67e53544af6a9d200da401cbd3c4c453d0c))
* **api,web:** cross-format dedup + account-mismatch warning on import ([#196](https://github.com/s3ntin3l8/portfolio-tracker/issues/196), [#197](https://github.com/s3ntin3l8/portfolio-tracker/issues/197)) ([#204](https://github.com/s3ntin3l8/portfolio-tracker/issues/204)) ([5f56cbc](https://github.com/s3ntin3l8/portfolio-tracker/commit/5f56cbcc55e7c3a85f8a8bbb6e45fcaabfbb5c50))
* **api,web:** DB statistics card for admin panel ([#140](https://github.com/s3ntin3l8/portfolio-tracker/issues/140)) ([#186](https://github.com/s3ntin3l8/portfolio-tracker/issues/186)) ([f32fc08](https://github.com/s3ntin3l8/portfolio-tracker/commit/f32fc08eeffa9145477dbe3c8bf27bd2e6db5a03))
* **api,web:** DB-backed storage config, folder provider, admin UI ([#240](https://github.com/s3ntin3l8/portfolio-tracker/issues/240)) ([250805a](https://github.com/s3ntin3l8/portfolio-tracker/commit/250805a66e1eee6fc600b91f326a331d20d687a1))
* **api,web:** delete-portfolio confirm modal with transaction count ([#342](https://github.com/s3ntin3l8/portfolio-tracker/issues/342)) ([e17a8b5](https://github.com/s3ntin3l8/portfolio-tracker/commit/e17a8b5a5104f828c73da4bb3f2465a65242119d))
* **api,web:** deterministic file imports materialize draft transactions on account match (Phase 2) ([#355](https://github.com/s3ntin3l8/portfolio-tracker/issues/355)) ([0399bd0](https://github.com/s3ntin3l8/portfolio-tracker/commit/0399bd0ea163aa0356fe82b39f78ca07b7ea05b9))
* **api,web:** import file fingerprint — idempotent re-uploads (L2) ([#173](https://github.com/s3ntin3l8/portfolio-tracker/issues/173)) ([6db7b07](https://github.com/s3ntin3l8/portfolio-tracker/commit/6db7b07ecf2fbf90e3703defe8f48457daed5d32))
* **api,web:** LLM-vision imports materialize on account match + needs-review marker (Phase 3) ([#356](https://github.com/s3ntin3l8/portfolio-tracker/issues/356)) ([d1407f7](https://github.com/s3ntin3l8/portfolio-tracker/commit/d1407f7a9ca022297580612815ed47c10534a223))
* **api,web:** multipart screenshot upload + accurate per-file error reasons ([#180](https://github.com/s3ntin3l8/portfolio-tracker/issues/180)) ([b476bf3](https://github.com/s3ntin3l8/portfolio-tracker/commit/b476bf39088f18b68650c8edc7dbf8f2dbc80bdc))
* **api,web:** personal access tokens for programmatic API access ([#364](https://github.com/s3ntin3l8/portfolio-tracker/issues/364)) ([c52a25a](https://github.com/s3ntin3l8/portfolio-tracker/commit/c52a25ac533ebdd36f9091e099ddf971c4e3432f))
* **api,web:** same-origin API proxy, admin-gated reference data, Docker/Traefik deploy ([#440](https://github.com/s3ntin3l8/portfolio-tracker/issues/440)) ([721d2f2](https://github.com/s3ntin3l8/portfolio-tracker/commit/721d2f29dfb14812ffe7eabe43d2bb8956107b41))
* **api,web:** structured, aligned document naming across all export surfaces ([#254](https://github.com/s3ntin3l8/portfolio-tracker/issues/254)) ([d1cb8eb](https://github.com/s3ntin3l8/portfolio-tracker/commit/d1cb8eb81bf1ed2740b7cf230c0a8cc428e3ace4))
* **api,web:** surface cash interest as a separate income subtotal ([#445](https://github.com/s3ntin3l8/portfolio-tracker/issues/445)) ([0a3b84e](https://github.com/s3ntin3l8/portfolio-tracker/commit/0a3b84e8902d6d3e2e1d6ff8382267d5b3db1020))
* **api,web:** surface per-draft duplicate badges early + enrichment path ([#259](https://github.com/s3ntin3l8/portfolio-tracker/issues/259)) ([#263](https://github.com/s3ntin3l8/portfolio-tracker/issues/263)) ([2f01742](https://github.com/s3ntin3l8/portfolio-tracker/commit/2f01742b90be4062bc4851ff11bb5849bdf4b94c))
* **api,web:** total-return figure for cash-outside Savings view ([#206](https://github.com/s3ntin3l8/portfolio-tracker/issues/206)) ([#214](https://github.com/s3ntin3l8/portfolio-tracker/issues/214)) ([16f8d7a](https://github.com/s3ntin3l8/portfolio-tracker/commit/16f8d7acec7bb07c507a90f0bb9f3ab45bfac6d9))
* **api,web:** Trade Republic ingestion overhaul ([#151](https://github.com/s3ntin3l8/portfolio-tracker/issues/151)) ([6818a66](https://github.com/s3ntin3l8/portfolio-tracker/commit/6818a663fbb3b374cca8f137dee05c13112d38af))
* **api,web:** upload-first import flow, per-user dedup, multi-file screenshots, account-number auto-detect ([#179](https://github.com/s3ntin3l8/portfolio-tracker/issues/179)) ([a9e055f](https://github.com/s3ntin3l8/portfolio-tracker/commit/a9e055f0a10fa2315888cab49fd3124fed3511f7))
* **api,web:** vision LLM provider registry with Ollama parser + admin config UI ([#185](https://github.com/s3ntin3l8/portfolio-tracker/issues/185)) ([6962060](https://github.com/s3ntin3l8/portfolio-tracker/commit/69620606525a632754c54adbf865070c5da0914a))
* **api:** add instruments find-or-create + search endpoint ([#26](https://github.com/s3ntin3l8/portfolio-tracker/issues/26)) ([ab793bb](https://github.com/s3ntin3l8/portfolio-tracker/commit/ab793bb90b48a21b123026b4e67ae89e43732a9b))
* **api:** auto-map TR CSV junior-depot types (transfer-in, Kindergeld/stock-perk, Vorabpauschale) ([532cf6e](https://github.com/s3ntin3l8/portfolio-tracker/commit/532cf6e769343199af292da030c9bb35d0baa07e))
* **api:** capture broker-document fields on DKB imports (tax, externalId, venue, fees) ([#194](https://github.com/s3ntin3l8/portfolio-tracker/issues/194)) ([0157e6c](https://github.com/s3ntin3l8/portfolio-tracker/commit/0157e6c994d6ab381caf37a19ecd728b133b088e))
* **api:** comprehensive import-pipeline logging with secret redaction ([#178](https://github.com/s3ntin3l8/portfolio-tracker/issues/178)) ([6206642](https://github.com/s3ntin3l8/portfolio-tracker/commit/62066422711c6a5bf503285e90be0bf392da9ecf))
* **api:** content-hash externalId for CSV/screenshot dedup ([#171](https://github.com/s3ntin3l8/portfolio-tracker/issues/171)) ([cb1ab87](https://github.com/s3ntin3l8/portfolio-tracker/commit/cb1ab87a2ac35aa9a877935330b3f15986e7879f))
* **api:** derive Authentik JWKS from issuer (OIDC discovery) ([#16](https://github.com/s3ntin3l8/portfolio-tracker/issues/16)) ([0d153b3](https://github.com/s3ntin3l8/portfolio-tracker/commit/0d153b3ba9aeb954ffc835aa35a80cd04b39ae80))
* **api:** FX rates + multi-currency valuation ([#36](https://github.com/s3ntin3l8/portfolio-tracker/issues/36)) ([cab5159](https://github.com/s3ntin3l8/portfolio-tracker/commit/cab51592fa9b34b3139d81ee2a09b98d2cec5328))
* **api:** live vision parsers (Claude/Gemini/OpenRouter) + screenshot import ([#11](https://github.com/s3ntin3l8/portfolio-tracker/issues/11)) ([75f31b9](https://github.com/s3ntin3l8/portfolio-tracker/commit/75f31b90269d5b13a34e8525dda61861f6cd18c6))
* **api:** market-hours-aware price refresh job (pg-boss) ([#32](https://github.com/s3ntin3l8/portfolio-tracker/issues/32)) ([1df1357](https://github.com/s3ntin3l8/portfolio-tracker/commit/1df135750c839eafd071757c74375d0b4512bb1f))
* **api:** model Vorabpauschale accrual + disposal credit in the FSA calculation ([#431](https://github.com/s3ntin3l8/portfolio-tracker/issues/431)) ([fa8498e](https://github.com/s3ntin3l8/portfolio-tracker/commit/fa8498e779768663003d6840d7321aa6f38fad5b))
* **api:** never download/store known-ancillary TR postbox documents ([#423](https://github.com/s3ntin3l8/portfolio-tracker/issues/423)) ([b686a5b](https://github.com/s3ntin3l8/portfolio-tracker/commit/b686a5bcccb67134775cd2e6736fc02799ed22c3))
* **api:** opt-in rotating file logs via LOG_DIR ([#406](https://github.com/s3ntin3l8/portfolio-tracker/issues/406)) ([d5b6bcc](https://github.com/s3ntin3l8/portfolio-tracker/commit/d5b6bcc5681de886e970eceb54f1fd2e228bd0ba))
* **api:** parse DKB Kapitalmaßnahme (Fondsverschmelzung) PDFs into merger drafts ([#223](https://github.com/s3ntin3l8/portfolio-tracker/issues/223)) ([199d3e2](https://github.com/s3ntin3l8/portfolio-tracker/commit/199d3e2893cd531d44c53c938cead2fd64943ae5))
* **api:** parse pre-2024Q3 TR dividend PDFs (Format A backfill) ([f9f6c1f](https://github.com/s3ntin3l8/portfolio-tracker/commit/f9f6c1fbcaa59c4f65e001dae93131f26073e31c))
* **api:** parse pre-2024Q3 TR dividend PDFs (Format A, German locale) ([dd2fbe8](https://github.com/s3ntin3l8/portfolio-tracker/commit/dd2fbe85f00cbdeb5282a58ec7372185402adcf9))
* **api:** pytr rows never link a document; every stored PDF gets its own entry ([#422](https://github.com/s3ntin3l8/portfolio-tracker/issues/422)) ([3111801](https://github.com/s3ntin3l8/portfolio-tracker/commit/31118018ab40190f7a92b764ff393f15883216e3))
* **api:** read-through last-price cache for portfolio valuation ([#31](https://github.com/s3ntin3l8/portfolio-tracker/issues/31)) ([2d469f5](https://github.com/s3ntin3l8/portfolio-tracker/commit/2d469f5d9fe467dd92c6ede3cbdbe280d573fa70))
* **api:** record and apply corporate actions ([#38](https://github.com/s3ntin3l8/portfolio-tracker/issues/38)) ([104eb76](https://github.com/s3ntin3l8/portfolio-tracker/commit/104eb76a2cfce3b20b23542af1ac213803497216))
* **api:** self-healing backfill sweep for pre-existing portfolio history ([#269](https://github.com/s3ntin3l8/portfolio-tracker/issues/269)) ([#276](https://github.com/s3ntin3l8/portfolio-tracker/issues/276)) ([04747c9](https://github.com/s3ntin3l8/portfolio-tracker/commit/04747c91af1617c105b3e2326ba4095c62b7ca72))
* **api:** synthesize human-readable display names for stored documents ([#424](https://github.com/s3ntin3l8/portfolio-tracker/issues/424)) ([8603f66](https://github.com/s3ntin3l8/portfolio-tracker/commit/8603f66d02c0adbab37d5b824fd8ce7e7b249543))
* **api:** TR field-extraction audit + offline Trade Republic CSV import ([#195](https://github.com/s3ntin3l8/portfolio-tracker/issues/195)) ([a0fa2db](https://github.com/s3ntin3l8/portfolio-tracker/commit/a0fa2db3318d95368efe333835cdee0fef8fb618))
* **api:** value bonds at par when no market price exists ([#34](https://github.com/s3ntin3l8/portfolio-tracker/issues/34)) ([12fcc91](https://github.com/s3ntin3l8/portfolio-tracker/commit/12fcc916637a771d19671c3815ff06e62e16c4cb))
* auto-discover instrument details from ticker/name/ISIN on manual entry ([#55](https://github.com/s3ntin3l8/portfolio-tracker/issues/55)) ([56cbb82](https://github.com/s3ntin3l8/portfolio-tracker/commit/56cbb820c04320b13ebef5d803a8ebabc76dc5a1))
* **core,api,web:** allocation decomposition — class/currency/region/sector breakdown + concentration ([#125](https://github.com/s3ntin3l8/portfolio-tracker/issues/125)) ([#268](https://github.com/s3ntin3l8/portfolio-tracker/issues/268)) ([2da00bd](https://github.com/s3ntin3l8/portfolio-tracker/commit/2da00bd23c562e4b0f862be1ed0e38bcccab888c))
* **core,api,web:** dividend forecast overhaul — cadence, growth, accumulation, source labels ([#266](https://github.com/s3ntin3l8/portfolio-tracker/issues/266)) ([d64672f](https://github.com/s3ntin3l8/portfolio-tracker/commit/d64672fa3eb454f9a83fbff39fa6bf1930a7c068))
* **core,api,web:** dividend/income analytics on the income page ([bcc027a](https://github.com/s3ntin3l8/portfolio-tracker/commit/bcc027adcf600c6dc78d7f967d7a2836aa47d952))
* **core,api,web:** first-class `tax` transaction type for Vorabpauschale ([#373](https://github.com/s3ntin3l8/portfolio-tracker/issues/373)) ([e9dad71](https://github.com/s3ntin3l8/portfolio-tracker/commit/e9dad7133f0c18571f01b488042f7f12890ff4a9))
* **core,api,web:** negative-cash guard tooltip, dismiss, per-portfolio toggle + same-day netting ([#377](https://github.com/s3ntin3l8/portfolio-tracker/issues/377)) ([442f7fa](https://github.com/s3ntin3l8/portfolio-tracker/commit/442f7fa68d42a66c8d2de6ac60c12ed788475177))
* **core,api,web:** per-portfolio cash boundary for contributions & performance ([#201](https://github.com/s3ntin3l8/portfolio-tracker/issues/201)) ([#205](https://github.com/s3ntin3l8/portfolio-tracker/issues/205)) ([38addc9](https://github.com/s3ntin3l8/portfolio-tracker/commit/38addc9b960f9c219ac968ccdaa0970ae185ea74))
* **core,api,web:** savings contribution analytics ([#73](https://github.com/s3ntin3l8/portfolio-tracker/issues/73)) ([bb32f08](https://github.com/s3ntin3l8/portfolio-tracker/commit/bb32f0833123ef83fd847fa000fff595a340f21b))
* **core,api,web:** seasonal rest-of-year dividend & coupon forecast ([#137](https://github.com/s3ntin3l8/portfolio-tracker/issues/137)) ([#158](https://github.com/s3ntin3l8/portfolio-tracker/issues/158)) ([25bd933](https://github.com/s3ntin3l8/portfolio-tracker/commit/25bd9338e067bfd1a9767818d85ca2212eb76c40))
* **core,api,web:** Sparplan detection — recurring investment plans on /savings ([#267](https://github.com/s3ntin3l8/portfolio-tracker/issues/267)) ([59c26dc](https://github.com/s3ntin3l8/portfolio-tracker/commit/59c26dc6b9e079e3ebdc541c97a1e273be8e8e1d))
* **core,api,web:** sync writes draft transactions to the main table (migration 0050) ([#354](https://github.com/s3ntin3l8/portfolio-tracker/issues/354)) ([d28436d](https://github.com/s3ntin3l8/portfolio-tracker/commit/d28436d71dd1d8202ba814ab9b68409c25c4902b))
* **core,api,web:** trade log — per-trade performance with dividends + tax lens ([#211](https://github.com/s3ntin3l8/portfolio-tracker/issues/211)) ([6c4e54e](https://github.com/s3ntin3l8/portfolio-tracker/commit/6c4e54e61a01880ad02df9423b137cbcf9dfcc68))
* **core,api,web:** transaction search + global search groundwork ([#273](https://github.com/s3ntin3l8/portfolio-tracker/issues/273)) ([c9190d2](https://github.com/s3ntin3l8/portfolio-tracker/commit/c9190d272077d2dca04c9588374daed2eae1126e))
* **core,api,web:** transaction status — archived / cash_neutral (migration 0049) ([#338](https://github.com/s3ntin3l8/portfolio-tracker/issues/338)) ([622f079](https://github.com/s3ntin3l8/portfolio-tracker/commit/622f07966a207fafc55d339785a14ae41778522b))
* **core,api,web:** TWR performance chart with full history backfill ([#183](https://github.com/s3ntin3l8/portfolio-tracker/issues/183)) ([12c9b5b](https://github.com/s3ntin3l8/portfolio-tracker/commit/12c9b5bd5f898e397701229a33ec8fbc1ed3526b)), closes [#144](https://github.com/s3ntin3l8/portfolio-tracker/issues/144)
* **core,db,api,web:** Pegadaian/Galeri 24 MULIA financed gold import (cicilan emas) ([#165](https://github.com/s3ntin3l8/portfolio-tracker/issues/165)) ([efef569](https://github.com/s3ntin3l8/portfolio-tracker/commit/efef5693b17d7009368b6571a8e7e432160be666))
* **core,pytr:** incremental reconciliation drift guard ([#340](https://github.com/s3ntin3l8/portfolio-tracker/issues/340)) ([9389a24](https://github.com/s3ntin3l8/portfolio-tracker/commit/9389a24c822353e880df197ed118fd1d8c96f62e))
* **core,web:** bonuses-by-year lens, elapsed-month avg, red negative income ([#238](https://github.com/s3ntin3l8/portfolio-tracker/issues/238)) ([f3f4fa5](https://github.com/s3ntin3l8/portfolio-tracker/commit/f3f4fa5c54b81439d977f3deb481ed61cd39337d))
* **core,web:** savings forecast what-if ([#74](https://github.com/s3ntin3l8/portfolio-tracker/issues/74)) ([bac1263](https://github.com/s3ntin3l8/portfolio-tracker/commit/bac1263ccfaa49f4e13c4713c4241f317ee59f44))
* **core:** add Indonesian final-tax module ([0b1b1a3](https://github.com/s3ntin3l8/portfolio-tracker/commit/0b1b1a366b078a661d838b009ebf49a68ccbc932))
* **core:** data-integrity anomaly detection + four UI surfaces (#PR-E) ([#315](https://github.com/s3ntin3l8/portfolio-tracker/issues/315)) ([61133d2](https://github.com/s3ntin3l8/portfolio-tracker/commit/61133d2d22f1c502eb761d4feeb6c0d28e637883))
* **core:** ETF country allocation via JustETF + region drill-down ([#306](https://github.com/s3ntin3l8/portfolio-tracker/issues/306)) ([22db0da](https://github.com/s3ntin3l8/portfolio-tracker/commit/22db0dace317d568f7b33649bd040a4739ab8cfa))
* **core:** first-class transfer_in / transfer_out transaction types ([#309](https://github.com/s3ntin3l8/portfolio-tracker/issues/309)) ([#311](https://github.com/s3ntin3l8/portfolio-tracker/issues/311)) ([8fcebf5](https://github.com/s3ntin3l8/portfolio-tracker/commit/8fcebf558bd64407647de938c0201bee88f17a70))
* **core:** two-pot Verlustverrechnung + loss carry-forward for FSA usage ([#432](https://github.com/s3ntin3l8/portfolio-tracker/issues/432)) ([d6dcf25](https://github.com/s3ntin3l8/portfolio-tracker/commit/d6dcf25ad101d49a9dcef846ec2ac5964061c7d6))
* CSV import + ScreenshotParser interface + draft/confirm flow ([b783582](https://github.com/s3ntin3l8/portfolio-tracker/commit/b783582c20e7ff7c99ea147a3f94271e69a102aa))
* currency-exposure breakdown on the dashboard ([#67](https://github.com/s3ntin3l8/portfolio-tracker/issues/67)) ([3bfd20f](https://github.com/s3ntin3l8/portfolio-tracker/commit/3bfd20f9bc1a5e5f549368c42678fea35f537ce1))
* **dashboard:** configurable KPI cards + period-scoped XIRR (Phase E) ([#288](https://github.com/s3ntin3l8/portfolio-tracker/issues/288)) ([1f3bce2](https://github.com/s3ntin3l8/portfolio-tracker/commit/1f3bce29a1e288626cdc16602a15884e7696947f))
* day change and top movers on the dashboard ([#50](https://github.com/s3ntin3l8/portfolio-tracker/issues/50)) ([4d08ae3](https://github.com/s3ntin3l8/portfolio-tracker/commit/4d08ae3543bf46ed03fc0ddd6fd752e1ad8b1ba7))
* **db,api,market-data,web:** add WKN support — capture, resolve, and instrument editing ([#193](https://github.com/s3ntin3l8/portfolio-tracker/issues/193)) ([89a4432](https://github.com/s3ntin3l8/portfolio-tracker/commit/89a4432ef251360c0d40201ac115bea8a582c24a))
* **db,api,web:** add account holder field to portfolios ([#135](https://github.com/s3ntin3l8/portfolio-tracker/issues/135)) ([40e3527](https://github.com/s3ntin3l8/portfolio-tracker/commit/40e3527e48c157ef0cf7cc2e4be0e4b2d6446034))
* **db,api,web:** admin-configurable import strategy (parser vs vision-LLM) ([#203](https://github.com/s3ntin3l8/portfolio-tracker/issues/203)) ([e1ab52f](https://github.com/s3ntin3l8/portfolio-tracker/commit/e1ab52f8c128ececb2964b40612859db404bfeb1))
* **db,api,web:** centralize account holders (name/birth-year/type) ([#207](https://github.com/s3ntin3l8/portfolio-tracker/issues/207)) ([#210](https://github.com/s3ntin3l8/portfolio-tracker/issues/210)) ([3edb3f9](https://github.com/s3ntin3l8/portfolio-tracker/commit/3edb3f90463822b63e0e6c7dc1ab4dc465c39a1a))
* **db,api,web:** per-portfolio birth year and age-18 forecast target ([#75](https://github.com/s3ntin3l8/portfolio-tracker/issues/75)) ([2cde44c](https://github.com/s3ntin3l8/portfolio-tracker/commit/2cde44c1912195d142b0206ef3d5e5950ee0cd88))
* **db,market-data,api,web:** dividend data lifecycle — announced & paid ([#138](https://github.com/s3ntin3l8/portfolio-tracker/issues/138)) ([#159](https://github.com/s3ntin3l8/portfolio-tracker/issues/159)) ([484d360](https://github.com/s3ntin3l8/portfolio-tracker/commit/484d360e5c8bcffcb8f1d30cff6762e4f92317d4))
* **db:** add costBasisMode and taxRegime to user_preferences ([590b3c0](https://github.com/s3ntin3l8/portfolio-tracker/commit/590b3c07f3bff47dcd14cf2eb6786bdece5c4449))
* **db:** enable RLS with deny-all default across all tables ([#402](https://github.com/s3ntin3l8/portfolio-tracker/issues/402)) ([f029185](https://github.com/s3ntin3l8/portfolio-tracker/commit/f0291854e14504b2fb22899178876e205d5edeec))
* delete transactions ([#28](https://github.com/s3ntin3l8/portfolio-tracker/issues/28)) ([b349675](https://github.com/s3ntin3l8/portfolio-tracker/commit/b349675c97108bb9c6b35c4cf30026f553ed3dee))
* deterministic DKB-PDF import + per-portfolio contribution mode ([#198](https://github.com/s3ntin3l8/portfolio-tracker/issues/198)) ([5f3c326](https://github.com/s3ntin3l8/portfolio-tracker/commit/5f3c3269cfe453004a41bcd9749cfd8f98cac81f))
* dividend yield and forward income calendar ([#69](https://github.com/s3ntin3l8/portfolio-tracker/issues/69)) ([ae697eb](https://github.com/s3ntin3l8/portfolio-tracker/commit/ae697ebdcbf0fb7595b189936716c0fa5a04d118))
* dividend/income analytics on the income page ([#81](https://github.com/s3ntin3l8/portfolio-tracker/issues/81)) ([1f36934](https://github.com/s3ntin3l8/portfolio-tracker/commit/1f3693478c13196bd350201bf9ef039681b3b125))
* **dividends:** capture per-share, native currency and FX for TR dividends ([5e5a19d](https://github.com/s3ntin3l8/portfolio-tracker/commit/5e5a19d70e247110727c7d98b5dcfb3f84ceecdc))
* edit and delete corporate actions ([#65](https://github.com/s3ntin3l8/portfolio-tracker/issues/65)) ([d6be99a](https://github.com/s3ntin3l8/portfolio-tracker/commit/d6be99ae57eedcfc17d69b75429bb4f0f5602e2f))
* edit transactions ([#29](https://github.com/s3ntin3l8/portfolio-tracker/issues/29)) ([0cadbcf](https://github.com/s3ntin3l8/portfolio-tracker/commit/0cadbcfcd9997755e0d85827654ceec87ae440ac))
* **ibkr:** Interactive Brokers Flex Web Service integration ([#319](https://github.com/s3ntin3l8/portfolio-tracker/issues/319)) ([b530f99](https://github.com/s3ntin3l8/portfolio-tracker/commit/b530f996a0fdb85725b30e8765714830eca282ab))
* import history with discard and undo ([#66](https://github.com/s3ntin3l8/portfolio-tracker/issues/66)) ([3227d1f](https://github.com/s3ntin3l8/portfolio-tracker/commit/3227d1f1e54a294d391760d9ae1bfd266745a3ae))
* import Interactive Brokers and Coinbase CSVs ([#70](https://github.com/s3ntin3l8/portfolio-tracker/issues/70)) ([21d36ea](https://github.com/s3ntin3l8/portfolio-tracker/commit/21d36eab321d65e11fee0ec2641b65e3dc0b2e5e))
* import PDF statements via the vision parser ([#71](https://github.com/s3ntin3l8/portfolio-tracker/issues/71)) ([06e0386](https://github.com/s3ntin3l8/portfolio-tracker/commit/06e0386d253b41adb9d37f1ac171bcac208bf96b))
* **imports:** pick portfolio at upload + reassignment; retire review table for uploads ([#365](https://github.com/s3ntin3l8/portfolio-tracker/issues/365)) ([ce2925d](https://github.com/s3ntin3l8/portfolio-tracker/commit/ce2925daef38fac51976a1556a8eb36ae858f3e8))
* **imports:** surface unmapped TR event types as a safety-net alert ([#328](https://github.com/s3ntin3l8/portfolio-tracker/issues/328)) ([92b724b](https://github.com/s3ntin3l8/portfolio-tracker/commit/92b724bdddcba61afbd4cb650e976138b2eefa75))
* Indonesian tax regime + Investing settings section ([5143bbf](https://github.com/s3ntin3l8/portfolio-tracker/commit/5143bbf20aadf59dfca3f5d73f5eb4d68b272a9c))
* instrument detail page with price history ([#44](https://github.com/s3ntin3l8/portfolio-tracker/issues/44)) ([9c7341e](https://github.com/s3ntin3l8/portfolio-tracker/commit/9c7341e8ba73023708cdf718899812e1de595bed))
* live gold spot ticker (phase 2) ([#30](https://github.com/s3ntin3l8/portfolio-tracker/issues/30)) ([a55b6cc](https://github.com/s3ntin3l8/portfolio-tracker/commit/a55b6cc6acaa38e0ed28ddb78ef250e7f81af2e1))
* live market-data providers (Twelve Data + GoldAPI) + Supabase SSL ([#10](https://github.com/s3ntin3l8/portfolio-tracker/issues/10)) ([21a8b12](https://github.com/s3ntin3l8/portfolio-tracker/commit/21a8b128f7a8d7c38f3343470f24326166c2f5aa))
* market-data abstraction, portfolio valuation, and summary endpoint ([19910c6](https://github.com/s3ntin3l8/portfolio-tracker/commit/19910c6bee538e0ac15fcac052945c400e2ecf8a))
* **market-data,api:** classify IDX KIK ETFs as etf by ticker heuristic ([#120](https://github.com/s3ntin3l8/portfolio-tracker/issues/120)) ([#192](https://github.com/s3ntin3l8/portfolio-tracker/issues/192)) ([b5d3250](https://github.com/s3ntin3l8/portfolio-tracker/commit/b5d32507e70722bda691040abafba3e697bb60f5))
* **market-data,api:** Galeri24 gold buyback source ([#121](https://github.com/s3ntin3l8/portfolio-tracker/issues/121)) ([#127](https://github.com/s3ntin3l8/portfolio-tracker/issues/127)) ([eba2a8b](https://github.com/s3ntin3l8/portfolio-tracker/commit/eba2a8b63283717f5ac530d7f2abb2476e2c43db))
* **market-data:** Antam buyback + reksa-dana NAV scrapers ([#109](https://github.com/s3ntin3l8/portfolio-tracker/issues/109), [#110](https://github.com/s3ntin3l8/portfolio-tracker/issues/110)) ([#116](https://github.com/s3ntin3l8/portfolio-tracker/issues/116)) ([f660128](https://github.com/s3ntin3l8/portfolio-tracker/commit/f660128e1698ad53799ee9cff5986b5c7f89e3f2))
* **market-data:** Antam gold buyback + reksa-dana NAV providers ([#33](https://github.com/s3ntin3l8/portfolio-tracker/issues/33)) ([cf22b8b](https://github.com/s3ntin3l8/portfolio-tracker/commit/cf22b8b23eaacd98193e0b09180489417b00d457))
* **market-data:** assume GoldAPI free-tier 100/month limit for usage ([c1db056](https://github.com/s3ntin3l8/portfolio-tracker/commit/c1db05600c6e6dba5f14c907a97a95e6a9408bff))
* **market-data:** crypto pricing + history via CoinGecko (+ Yahoo fallback) ([#129](https://github.com/s3ntin3l8/portfolio-tracker/issues/129)) ([4f38885](https://github.com/s3ntin3l8/portfolio-tracker/commit/4f388855e6eb2735a1723ec069c4e852cfd8da48))
* **market-data:** keyless Yahoo Finance IDX fallback + provider fallthrough ([#12](https://github.com/s3ntin3l8/portfolio-tracker/issues/12)) ([847f30b](https://github.com/s3ntin3l8/portfolio-tracker/commit/847f30bfe81d8a7feca28161e3f2049e2ed3e731))
* **market-data:** live CoinGecko quota in the admin providers view ([#131](https://github.com/s3ntin3l8/portfolio-tracker/issues/131)) ([774b7db](https://github.com/s3ntin3l8/portfolio-tracker/commit/774b7db6401ac2264377441f77bec84ad4c242ec))
* **market-data:** Yahoo gold-spot fallback behind Twelve Data/GoldAPI ([#132](https://github.com/s3ntin3l8/portfolio-tracker/issues/132)) ([759c705](https://github.com/s3ntin3l8/portfolio-tracker/commit/759c705dcac867661335f6865d75ebc447d442e6))
* merge duplicate transactions from missed cross-source dedup ([#403](https://github.com/s3ntin3l8/portfolio-tracker/issues/403)) ([cd2b3bc](https://github.com/s3ntin3l8/portfolio-tracker/commit/cd2b3bc0b71c9c52e7118d63e047e03a05b18c00))
* net worth aggregated across portfolios ([#40](https://github.com/s3ntin3l8/portfolio-tracker/issues/40)) ([a3e8ae3](https://github.com/s3ntin3l8/portfolio-tracker/commit/a3e8ae3702fad1fbc33736b22b709f6cdf9fc8f2))
* per-lot FIFO cost-basis lots + intraday 1D/7D value snapshots ([#386](https://github.com/s3ntin3l8/portfolio-tracker/issues/386)) ([10184cb](https://github.com/s3ntin3l8/portfolio-tracker/commit/10184cbebf9160c5c9f3654d05cba88591252a32))
* portfolio brokerage field + brokerage logos ([#87](https://github.com/s3ntin3l8/portfolio-tracker/issues/87), [#88](https://github.com/s3ntin3l8/portfolio-tracker/issues/88)) ([b9e8f68](https://github.com/s3ntin3l8/portfolio-tracker/commit/b9e8f68a952a10fcec015a6a71923790e91891ab))
* portfolio performance (XIRR) endpoint ([a6b1351](https://github.com/s3ntin3l8/portfolio-tracker/commit/a6b1351a484ab95831ef67a314c641eebb62deab))
* portfolio switcher, CSV auto-detect, portfolio/transaction management ([#61](https://github.com/s3ntin3l8/portfolio-tracker/issues/61)) ([d06320d](https://github.com/s3ntin3l8/portfolio-tracker/commit/d06320d5f0f0ddd905697b70084abfe25596116a))
* portfolio value-over-time chart from daily snapshots ([#51](https://github.com/s3ntin3l8/portfolio-tracker/issues/51)) ([04c44f7](https://github.com/s3ntin3l8/portfolio-tracker/commit/04c44f7c32686eb2dc1ed8e9f1eae40aa22e38af))
* **portfolios:** dedicated IBAN field, matched alongside account number on import ([#367](https://github.com/s3ntin3l8/portfolio-tracker/issues/367)) ([081d527](https://github.com/s3ntin3l8/portfolio-tracker/commit/081d5276cbee648559b487b97f11c96207e7c4f4))
* **pytr:** bump to compactPortfolioByType, add multi-feed event census ([#327](https://github.com/s3ntin3l8/portfolio-tracker/issues/327)) ([335b471](https://github.com/s3ntin3l8/portfolio-tracker/commit/335b471b8b4a0ec273caf1abdb88dae9f2608040))
* **pytr:** fetch postbox document bytes during TR sync ([#243](https://github.com/s3ntin3l8/portfolio-tracker/issues/243)) ([#248](https://github.com/s3ntin3l8/portfolio-tracker/issues/248)) ([9fec002](https://github.com/s3ntin3l8/portfolio-tracker/commit/9fec002598a93198a73a3af943d49a36efba08cf))
* **pytr:** import securities transfers from the activity-log feed ([#330](https://github.com/s3ntin3l8/portfolio-tracker/issues/330)) ([c0fdea0](https://github.com/s3ntin3l8/portfolio-tracker/commit/c0fdea0c2e0b72f5684c00cdc06c951b33d27b8b))
* **pytr:** map delegated transfer events to deposit/withdrawal ([#331](https://github.com/s3ntin3l8/portfolio-tracker/issues/331)) ([3313a55](https://github.com/s3ntin3l8/portfolio-tracker/commit/3313a55dc831a1035b545f637275643b9e46bdac))
* **pytr:** skip informational TR events to surface only real gaps ([#329](https://github.com/s3ntin3l8/portfolio-tracker/issues/329)) ([c5e2c4d](https://github.com/s3ntin3l8/portfolio-tracker/commit/c5e2c4db6e156ad6151edc739f78cf151417522b))
* **rebalancing:** tax-aware sales toggle in Sparplan rebalance dialog (Phase D) ([#287](https://github.com/s3ntin3l8/portfolio-tracker/issues/287)) ([dae9d03](https://github.com/s3ntin3l8/portfolio-tracker/commit/dae9d031d077241ad3cbf685cd8ca02ff0dc3be5))
* **savings:** Sparplan target-split rebalancing + drift badge ([#125](https://github.com/s3ntin3l8/portfolio-tracker/issues/125) phase B) ([#285](https://github.com/s3ntin3l8/portfolio-tracker/issues/285)) ([c33a2ad](https://github.com/s3ntin3l8/portfolio-tracker/commit/c33a2ade1fe917ffee5af5f0abc5aa117776e043))
* **schema,api,web:** expand edit-transaction form to full type list + sub-type + provenance fix ([#271](https://github.com/s3ntin3l8/portfolio-tracker/issues/271)) ([45653b3](https://github.com/s3ntin3l8/portfolio-tracker/commit/45653b3c954651b7b17f5388a95fe8d627526411))
* **sector:** ETF proportional look-through + self-heal on dashboard load ([#281](https://github.com/s3ntin3l8/portfolio-tracker/issues/281)) ([7422fb0](https://github.com/s3ntin3l8/portfolio-tracker/commit/7422fb067d8b8f3a73870e4d4ce7989dc0112808))
* selectable chart ranges and CSV export ([#68](https://github.com/s3ntin3l8/portfolio-tracker/issues/68)) ([d137b67](https://github.com/s3ntin3l8/portfolio-tracker/commit/d137b670194762fdc182b3ac18650d875b0426d1))
* **shell:** hide portfolio switcher on portfolios/settings/admin pages ([67a047a](https://github.com/s3ntin3l8/portfolio-tracker/commit/67a047af7988d7376c78630c8bb3e61c37311419))
* support DKB depot imports (CSV) ([#57](https://github.com/s3ntin3l8/portfolio-tracker/issues/57)) ([fd08f6c](https://github.com/s3ntin3l8/portfolio-tracker/commit/fd08f6c2ad2de5eb82b6f4047db60ba6e25fc588))
* surface income (dividends + coupons) and cash on the dashboard ([#46](https://github.com/s3ntin3l8/portfolio-tracker/issues/46)) ([15ee63b](https://github.com/s3ntin3l8/portfolio-tracker/commit/15ee63b15483d506cff8c202c32f310fe4023838))
* surface market-data provider API usage/quota in admin ([b2bcdbf](https://github.com/s3ntin3l8/portfolio-tracker/commit/b2bcdbf980e9705d3ebf222bd9b79de5c78d9edf))
* **tax:** factor rest-of-year dividend & coupon forecast into Sparerpauschbetrag ([#291](https://github.com/s3ntin3l8/portfolio-tracker/issues/291)) ([8f6c675](https://github.com/s3ntin3l8/portfolio-tracker/commit/8f6c6759c592e5a68ca9587ad233e452ca93491a))
* **tax:** German Sparerpauschbetrag headroom + harvest suggestions (Phase C) ([#286](https://github.com/s3ntin3l8/portfolio-tracker/issues/286)) ([83bf9f6](https://github.com/s3ntin3l8/portfolio-tracker/commit/83bf9f6697a02ed32d1cc8f9f852e695344bb2ad))
* **tax:** move Freistellungsauftrag allocation to portfolio level — closes [#300](https://github.com/s3ntin3l8/portfolio-tracker/issues/300) ([#318](https://github.com/s3ntin3l8/portfolio-tracker/issues/318)) ([3e35cd2](https://github.com/s3ntin3l8/portfolio-tracker/commit/3e35cd2152360965526f2f0d824d5b4b49c6fb3f))
* Trade Republic live sync (pytr) + EU/ISIN price resolution ([#56](https://github.com/s3ntin3l8/portfolio-tracker/issues/56)) ([4eeb5c7](https://github.com/s3ntin3l8/portfolio-tracker/commit/4eeb5c795fe434f730283ab38396de6326eafbd6))
* Trade Republic v2 push-approval login + real event taxonomy ([#83](https://github.com/s3ntin3l8/portfolio-tracker/issues/83)) ([5825764](https://github.com/s3ntin3l8/portfolio-tracker/commit/5825764fde65f4adfb97d075fdedc624ba70a93b))
* **transactions:** expand form with tax, FX rate, notes & tags ([#142](https://github.com/s3ntin3l8/portfolio-tracker/issues/142)) ([#167](https://github.com/s3ntin3l8/portfolio-tracker/issues/167)) ([db09702](https://github.com/s3ntin3l8/portfolio-tracker/commit/db09702ce4038e72d6385aeae2921dfbb535ad78))
* **transactions:** surface fees, tax, net amount & FX rate ([#147](https://github.com/s3ntin3l8/portfolio-tracker/issues/147)) ([#166](https://github.com/s3ntin3l8/portfolio-tracker/issues/166)) ([e1bb122](https://github.com/s3ntin3l8/portfolio-tracker/commit/e1bb1222b267c5312b3efbdc5a3a7c3c8d4f1c13))
* **tr:** background sync via pg-boss + syncing indicator ([#307](https://github.com/s3ntin3l8/portfolio-tracker/issues/307)) ([#313](https://github.com/s3ntin3l8/portfolio-tracker/issues/313)) ([fec9246](https://github.com/s3ntin3l8/portfolio-tracker/commit/fec9246e80eeb737916f1a9995de994ae71b19d8))
* **tr:** derive import scope from portfolio cash boundary ([#326](https://github.com/s3ntin3l8/portfolio-tracker/issues/326)) ([#341](https://github.com/s3ntin3l8/portfolio-tracker/issues/341)) ([4204c60](https://github.com/s3ntin3l8/portfolio-tracker/commit/4204c6011e2eef339c326cf29a7741a28dccf8bc))
* **tr:** diagnose, de-swallow & backfill TR postbox PDF storage ([#325](https://github.com/s3ntin3l8/portfolio-tracker/issues/325)) ([c9ac9ac](https://github.com/s3ntin3l8/portfolio-tracker/commit/c9ac9ac40eb0b2c11258f1c4d4d2545355769608))
* **tr:** position snapshot reconciliation — PR F ([#316](https://github.com/s3ntin3l8/portfolio-tracker/issues/316)) ([97b99f5](https://github.com/s3ntin3l8/portfolio-tracker/commit/97b99f520b076fed0594e3cbba34ddc75fbe43a5))
* **tr:** re-process retained PDFs endpoint + UI (PR D) ([#314](https://github.com/s3ntin3l8/portfolio-tracker/issues/314)) ([965b7c2](https://github.com/s3ntin3l8/portfolio-tracker/commit/965b7c247173f27df6f8212c1594e83a9366621b))
* **tr:** validate sync JSON boundaries and surface failures ([#345](https://github.com/s3ntin3l8/portfolio-tracker/issues/345)) ([d5ed3f4](https://github.com/s3ntin3l8/portfolio-tracker/commit/d5ed3f4c08872485eab592e7c17b762262c40322))
* typed api-client package ([1c15063](https://github.com/s3ntin3l8/portfolio-tracker/commit/1c15063e4954be9aa04633607253ab921696d9db))
* **web,api,db:** add portfolio brokerage field and brokerage logos ([e6a59a6](https://github.com/s3ntin3l8/portfolio-tracker/commit/e6a59a6aaae86c2f380ddc7fde312b819c5bab49)), closes [#87](https://github.com/s3ntin3l8/portfolio-tracker/issues/87) [#88](https://github.com/s3ntin3l8/portfolio-tracker/issues/88)
* **web,api,db:** portfolio create/edit modal + child-portfolio classifier ([#85](https://github.com/s3ntin3l8/portfolio-tracker/issues/85)) ([330b783](https://github.com/s3ntin3l8/portfolio-tracker/commit/330b7834d418447f25af196e3f0c4f93ca153d1d))
* **web,api:** de-dup transaction provenance + unified per-source download ([#380](https://github.com/s3ntin3l8/portfolio-tracker/issues/380)) ([c299731](https://github.com/s3ntin3l8/portfolio-tracker/commit/c2997313d49f3cf4f96dd160cf4f7a717eedbe38))
* **web,api:** dedicated gold-entry flow with a per-source picker ([#124](https://github.com/s3ntin3l8/portfolio-tracker/issues/124)) ([2dd0f68](https://github.com/s3ntin3l8/portfolio-tracker/commit/2dd0f68ab30324e8da31a58c784c3461fcb5f254))
* **web,api:** drag-reorder handles, icon Switch, and "from .env" key badges on admin provider forms ([#188](https://github.com/s3ntin3l8/portfolio-tracker/issues/188)) ([5f99ffd](https://github.com/s3ntin3l8/portfolio-tracker/commit/5f99ffd06297184e7a0bff08a9e9b6b1c736f726))
* **web,api:** resilient batch imports — survive token expiry, clearer failures, compact multi-file confirm ([#378](https://github.com/s3ntin3l8/portfolio-tracker/issues/378)) ([9eac76c](https://github.com/s3ntin3l8/portfolio-tracker/commit/9eac76cd1832df7bcb0094e891dccae66c420d60))
* **web,api:** surface account-holder filter globally across all pages ([#255](https://github.com/s3ntin3l8/portfolio-tracker/issues/255)) ([#264](https://github.com/s3ntin3l8/portfolio-tracker/issues/264)) ([8b83b2a](https://github.com/s3ntin3l8/portfolio-tracker/commit/8b83b2acd2c502acb9ccf163499a1dfda5f03242))
* **web,api:** surface account-mismatch warning in the import modal at confirm time ([#376](https://github.com/s3ntin3l8/portfolio-tracker/issues/376)) ([c28081a](https://github.com/s3ntin3l8/portfolio-tracker/commit/c28081a3b56ef6f9a207c43059658c98cb274aa5))
* **web,api:** surface saveback/round-up/crypto-bonus sub-type in the activity list ([#419](https://github.com/s3ntin3l8/portfolio-tracker/issues/419)) ([39a2fa3](https://github.com/s3ntin3l8/portfolio-tracker/commit/39a2fa3d6bb6d64e309be7e2ed6f289d551e9aab))
* **web:** /import becomes history-only page; done step links to it ([9ca91fe](https://github.com/s3ntin3l8/portfolio-tracker/commit/9ca91fe5285f7ebee28988bc1217e02117ef3e50))
* **web:** Activity screen filter-scoped summary banners (Pocket Phase-2 PR 2B) ([a1c9f5c](https://github.com/s3ntin3l8/portfolio-tracker/commit/a1c9f5c7c9927a0d82a1c69f81d5362e82d4412b))
* **web:** add 'Show flagged only' filter to anomaly banner on transactions screen ([#317](https://github.com/s3ntin3l8/portfolio-tracker/issues/317)) ([c3893a6](https://github.com/s3ntin3l8/portfolio-tracker/commit/c3893a6381d4c3449eb4e780438f44af9aa324b8))
* **web:** add Crypto tab to holdings asset-class filter ([93ca578](https://github.com/s3ntin3l8/portfolio-tracker/commit/93ca578be3f22e6abb62746523bafac73ca1dae4))
* **web:** add the settings page ([#39](https://github.com/s3ntin3l8/portfolio-tracker/issues/39)) ([e7060ec](https://github.com/s3ntin3l8/portfolio-tracker/commit/e7060ec756a79a52baa61e87e132ddbf6011c114))
* **web:** admin layout — provider tables + iOS-Settings mobile drill-in ([#189](https://github.com/s3ntin3l8/portfolio-tracker/issues/189)) ([7b4cfd6](https://github.com/s3ntin3l8/portfolio-tracker/commit/7b4cfd6fca178e1a5f4500f6b90318f76d73965f))
* **web:** allocation donut center label + dimension drill-down ([#305](https://github.com/s3ntin3l8/portfolio-tracker/issues/305)) ([58708f6](https://github.com/s3ntin3l8/portfolio-tracker/commit/58708f6164a905662e6f36a7fbe40024efc27439))
* **web:** Authentik OIDC auth via Auth.js v5 ([#17](https://github.com/s3ntin3l8/portfolio-tracker/issues/17)) ([33dc585](https://github.com/s3ntin3l8/portfolio-tracker/commit/33dc58513e61d391791b9f73f9beaf6e630c353b))
* **web:** auto-detect screenshot/CSV by file type, remove manual toggle ([#234](https://github.com/s3ntin3l8/portfolio-tracker/issues/234)) ([5a77df9](https://github.com/s3ntin3l8/portfolio-tracker/commit/5a77df9e74175295c103b64e50da6d3171b2d34f))
* **web:** background the import write with a status toast ([#368](https://github.com/s3ntin3l8/portfolio-tracker/issues/368)) ([67cffc4](https://github.com/s3ntin3l8/portfolio-tracker/commit/67cffc449d09fae5d4ceb68d144b74427f15433e))
* **web:** caveat the savings "Annualised return" for portfolios under a year ([#375](https://github.com/s3ntin3l8/portfolio-tracker/issues/375)) ([6d8612b](https://github.com/s3ntin3l8/portfolio-tracker/commit/6d8612b50e9cc5877baa327aec30ce2b2747ab00))
* **web:** Cmd-K global command palette — search instruments & transactions ([#275](https://github.com/s3ntin3l8/portfolio-tracker/issues/275)) ([2586630](https://github.com/s3ntin3l8/portfolio-tracker/commit/258663094d5f1ade672cb78a4fb4c0f8b2094793))
* **web:** convert scope toggle to dropdown, matching other filters ([#278](https://github.com/s3ntin3l8/portfolio-tracker/issues/278)) ([9285aff](https://github.com/s3ntin3l8/portfolio-tracker/commit/9285aff06a437fece63be7485fcf2d5e8cc58cfd))
* **web:** corporate-action recording UI ([#43](https://github.com/s3ntin3l8/portfolio-tracker/issues/43)) ([2eeaf39](https://github.com/s3ntin3l8/portfolio-tracker/commit/2eeaf39cae6641243858c75c672fbe1f5a8874b0))
* **web:** design system + key screens (dashboard, holdings, import, settings, login) ([d950afa](https://github.com/s3ntin3l8/portfolio-tracker/commit/d950afa2b87cf2fefb9917446216ccf3669e34c0))
* **web:** dividends/income overview screen ([#52](https://github.com/s3ntin3l8/portfolio-tracker/issues/52)) ([9ca6a70](https://github.com/s3ntin3l8/portfolio-tracker/commit/9ca6a70c5d9171540f5de4be863b50e26bf85d1b))
* **web:** editable profile in settings (name + display currency) ([#49](https://github.com/s3ntin3l8/portfolio-tracker/issues/49)) ([6301916](https://github.com/s3ntin3l8/portfolio-tracker/commit/6301916b35b817f2700b6f112758778a600bcedd))
* **web:** embed import history in transactions, retire /import route ([#182](https://github.com/s3ntin3l8/portfolio-tracker/issues/182)) ([#213](https://github.com/s3ntin3l8/portfolio-tracker/issues/213)) ([71ff553](https://github.com/s3ntin3l8/portfolio-tracker/commit/71ff55357338a352ea6219f7a243b1d715624b6e))
* **web:** extend savings projection horizon to 50 years ([#136](https://github.com/s3ntin3l8/portfolio-tracker/issues/136)) ([d7d85e1](https://github.com/s3ntin3l8/portfolio-tracker/commit/d7d85e11e12b7d83186b2afeb99915bd64ba21e3))
* **web:** filter chips + search on /trades and /income, grouped tax lots ([#428](https://github.com/s3ntin3l8/portfolio-tracker/issues/428)) ([57e3428](https://github.com/s3ntin3l8/portfolio-tracker/commit/57e3428c5e0f23820700c22ba0d255c2b989b3d9))
* **web:** frontend journey hardening — global add, instrument drill-down, scoping, boundaries ([#225](https://github.com/s3ntin3l8/portfolio-tracker/issues/225)) ([5a26c42](https://github.com/s3ntin3l8/portfolio-tracker/commit/5a26c423c1faba82a6e4b4d05152fb39c53ceca5))
* **web:** hero-chart variant, StatCard caption + Reports hub (Pocket Phase-2 PR 2A) ([0f74d1e](https://github.com/s3ntin3l8/portfolio-tracker/commit/0f74d1ef423f30539b6397b0a7646ddaabb7b172))
* **web:** Holdings screen — hero glance chart, allocation, region/currency (Pocket Phase-2 PR 2A) ([55406d5](https://github.com/s3ntin3l8/portfolio-tracker/commit/55406d50fb1df80c53d5c1c58b7c4acb615202ab))
* **web:** import UI redesign — dropdown entry, sheet, grouped review table ([#181](https://github.com/s3ntin3l8/portfolio-tracker/issues/181)) ([2c83ea5](https://github.com/s3ntin3l8/portfolio-tracker/commit/2c83ea5be71070c119aac6a2b01de194d93ebb42))
* **web:** Income screen interaction gaps (Pocket Phase-2 PR 2C) ([4ed24f9](https://github.com/s3ntin3l8/portfolio-tracker/commit/4ed24f9f4875b5dcf2b74cd7bf5ee1150d460c85))
* **web:** Indonesian tax regime view + regime toggle ([40ecfcf](https://github.com/s3ntin3l8/portfolio-tracker/commit/40ecfcf5d8b8f26d5cb1020fd12f6ff0e290325b))
* **web:** Insights screen — XIRR hero, rebalancing, concentration, best/worst (Pocket Phase-2 PR 2A) ([8db793d](https://github.com/s3ntin3l8/portfolio-tracker/commit/8db793d68a62046c306bce21a9392508df9e8dcb))
* **web:** Instrument-detail price ranging, portfolio weight, income card (Pocket Phase-2 PR 2B) ([9d0f8bc](https://github.com/s3ntin3l8/portfolio-tracker/commit/9d0f8bcb93a20640c82abec44c71d43f60509aba))
* **web:** make data tables sortable by column header ([#133](https://github.com/s3ntin3l8/portfolio-tracker/issues/133)) ([#163](https://github.com/s3ntin3l8/portfolio-tracker/issues/163)) ([a8df25c](https://github.com/s3ntin3l8/portfolio-tracker/commit/a8df25cc29f55a78b2ac68c7de93fd0996d9c8e6))
* **web:** make the PWA installable (serwist service worker + icons) ([#53](https://github.com/s3ntin3l8/portfolio-tracker/issues/53)) ([0fe3181](https://github.com/s3ntin3l8/portfolio-tracker/commit/0fe3181b889e9a6a51529d46e4c2ec982e2297fe))
* **web:** manual entry — create portfolio & add transaction ([#27](https://github.com/s3ntin3l8/portfolio-tracker/issues/27)) ([59a04a8](https://github.com/s3ntin3l8/portfolio-tracker/commit/59a04a851047d90d8e0ac5c11724fa71fc391157))
* **web:** move corporate-action entry into the Add menu ([#176](https://github.com/s3ntin3l8/portfolio-tracker/issues/176)) ([#212](https://github.com/s3ntin3l8/portfolio-tracker/issues/212)) ([7a632aa](https://github.com/s3ntin3l8/portfolio-tracker/commit/7a632aaee21a4c07a04adde7a47e7040058da3e2))
* **web:** move portfolio picker to header with icon-capable dropdown ([#76](https://github.com/s3ntin3l8/portfolio-tracker/issues/76)) ([#108](https://github.com/s3ntin3l8/portfolio-tracker/issues/108)) ([c743c6b](https://github.com/s3ntin3l8/portfolio-tracker/commit/c743c6b0e1ad10d790d8471e7eda510cd5df88b7))
* **web:** move TR connection into portfolio setup ([#139](https://github.com/s3ntin3l8/portfolio-tracker/issues/139)) ([#152](https://github.com/s3ntin3l8/portfolio-tracker/issues/152)) ([bc4a346](https://github.com/s3ntin3l8/portfolio-tracker/commit/bc4a346b820212a33689796427c137de469b439b))
* **web:** multi-file CSV import ([#154](https://github.com/s3ntin3l8/portfolio-tracker/issues/154)) ([#174](https://github.com/s3ntin3l8/portfolio-tracker/issues/174)) ([25dbf22](https://github.com/s3ntin3l8/portfolio-tracker/commit/25dbf22cbf4545cc5324f51f984095ac8cf7aa19))
* **web:** overlay portfolio value on /savings contributions chart ([#270](https://github.com/s3ntin3l8/portfolio-tracker/issues/270)) ([#277](https://github.com/s3ntin3l8/portfolio-tracker/issues/277)) ([fe7e26e](https://github.com/s3ntin3l8/portfolio-tracker/commit/fe7e26e54e561b8ec2237ac11abf8aa7936e3e2b))
* **web:** persist cost-basis and tax-regime as global settings ([fba1077](https://github.com/s3ntin3l8/portfolio-tracker/commit/fba1077b8817e78a0640caba1a6a769eeeaef888))
* **web:** Pocket Phase 2 — Activity, Instrument detail (PR 2B) ([6c60305](https://github.com/s3ntin3l8/portfolio-tracker/commit/6c60305795e85f51f97138ce8584b9dbbc005bb4))
* **web:** Pocket Phase 2 — Holdings, Reports, Insights (PR 2A) ([e5e4701](https://github.com/s3ntin3l8/portfolio-tracker/commit/e5e470105dacda0e4de46745fe01be44dc367732))
* **web:** Pocket Phase 2 — Income, Savings (PR 2C) ([c35a578](https://github.com/s3ntin3l8/portfolio-tracker/commit/c35a5785a1fe92feb72d30cbc674746e1065b8b6))
* **web:** Pocket Phase 2 — Portfolios, Settings, Admin (PR 2E) ([cfbf523](https://github.com/s3ntin3l8/portfolio-tracker/commit/cfbf5231d09282b1890d931d1a6e063211a0dc30))
* **web:** Pocket Phase 2 — Trades, Tax (PR 2D) ([ab75b8f](https://github.com/s3ntin3l8/portfolio-tracker/commit/ab75b8f773733befd647d856ba787c21aca50aef))
* **web:** Pocket redesign foundation — design system, 5-tab shell, login, error states ([#385](https://github.com/s3ntin3l8/portfolio-tracker/issues/385)) ([9c0eb27](https://github.com/s3ntin3l8/portfolio-tracker/commit/9c0eb2776ebc3ddc637149dc23febe7fe263e081))
* **web:** polish PWA install/offline UX and add screenshot share target ([7bea9c8](https://github.com/s3ntin3l8/portfolio-tracker/commit/7bea9c83459ea1a9da229c2be76bdf850b8a4b7c))
* **web:** polish PWA install/offline UX and add screenshot share target ([784973e](https://github.com/s3ntin3l8/portfolio-tracker/commit/784973ebfac13cd4eed5c7601727ca99d97149b8))
* **web:** portfolio card polish — delete/sync in menu, Saved flag, sticky footer ([#321](https://github.com/s3ntin3l8/portfolio-tracker/issues/321)) ([a24f955](https://github.com/s3ntin3l8/portfolio-tracker/commit/a24f9550752e9f7fbbc8686ab4aa87aab30aa53c))
* **web:** portfolio cards redesign — flag strip, whole-card link, transient drill-in ([#320](https://github.com/s3ntin3l8/portfolio-tracker/issues/320)) ([cd042df](https://github.com/s3ntin3l8/portfolio-tracker/commit/cd042dfcbae320d27c8e3f657c7228b366165716))
* **web:** portfolio management page ([#42](https://github.com/s3ntin3l8/portfolio-tracker/issues/42)) ([cc9fbb5](https://github.com/s3ntin3l8/portfolio-tracker/commit/cc9fbb547580622b86b68197805025e34148ee2e))
* **web:** portfolio picker on import review + sheet close-outside fix ([67e8676](https://github.com/s3ntin3l8/portfolio-tracker/commit/67e8676e849f1b497a6b908b113658e0707adbf0))
* **web:** Portfolios screen reskin (Pocket Phase-2 PR 2E) ([d805d18](https://github.com/s3ntin3l8/portfolio-tracker/commit/d805d1831418dc66228bc7583b9af4ad9489fbf6))
* **web:** real import/confirmation flow + api-client importScreenshot ([#15](https://github.com/s3ntin3l8/portfolio-tracker/issues/15)) ([5975688](https://github.com/s3ntin3l8/portfolio-tracker/commit/597568877fdf592274e628699f797593965d9489))
* **web:** record bond coupons and fees in the manual form ([#41](https://github.com/s3ntin3l8/portfolio-tracker/issues/41)) ([092f826](https://github.com/s3ntin3l8/portfolio-tracker/commit/092f82680a69399a3ab9bb16cf509dc7c68caf25))
* **web:** redesign import review step with bulk actions, filters, full-width table ([#91](https://github.com/s3ntin3l8/portfolio-tracker/issues/91)) ([80f1ee0](https://github.com/s3ntin3l8/portfolio-tracker/commit/80f1ee039d3d05dc49bc70d870a714d7894f2f26)), closes [#80](https://github.com/s3ntin3l8/portfolio-tracker/issues/80)
* **web:** remove birth year from portfolio card subheader ([597f2c5](https://github.com/s3ntin3l8/portfolio-tracker/commit/597f2c5af29f3cfd25816b0ab63fbbda3b35b8dc))
* **web:** reuse the rich portfolio picker across all entry points ([#228](https://github.com/s3ntin3l8/portfolio-tracker/issues/228)) ([b052dd8](https://github.com/s3ntin3l8/portfolio-tracker/commit/b052dd8cc28700b14db5a7e5a81df75424533a18))
* **web:** review & confirm staged draft imports (e.g. Trade Republic sync) ([#118](https://github.com/s3ntin3l8/portfolio-tracker/issues/118)) ([e148262](https://github.com/s3ntin3l8/portfolio-tracker/commit/e148262f6c1e5d0ef9696f604900e43724c1d3ab))
* **web:** Savings scenario chips + cash-on-hand card (Pocket Phase-2 PR 2C) ([beebb14](https://github.com/s3ntin3l8/portfolio-tracker/commit/beebb144d3d8bdcacb3cf5431dece6b7a026d44f))
* **web:** scope dashboard to the selected portfolio ([#141](https://github.com/s3ntin3l8/portfolio-tracker/issues/141)) ([fe25bd9](https://github.com/s3ntin3l8/portfolio-tracker/commit/fe25bd9c43e00cae8fbdbbc68189083f523f9eea))
* **web:** Settings + Admin shared master-detail shell (Pocket Phase-2 PR 2E) ([cd5e4eb](https://github.com/s3ntin3l8/portfolio-tracker/commit/cd5e4ebceb3fc09731a23b4d716d0939c39b8f3d))
* **web:** show both abs+% in all P&L cells, shared formatSignedMoney ([#145](https://github.com/s3ntin3l8/portfolio-tracker/issues/145)) ([#242](https://github.com/s3ntin3l8/portfolio-tracker/issues/242)) ([cfc99ba](https://github.com/s3ntin3l8/portfolio-tracker/commit/cfc99ba86692737cfb49bcbb0e37425557a235a8))
* **web:** show column totals on the holdings table ([4d956e4](https://github.com/s3ntin3l8/portfolio-tracker/commit/4d956e4f181a8ce3f787cccd71cd6bd6b207a3e9))
* **web:** surface app version + PWA update-available toast ([#449](https://github.com/s3ntin3l8/portfolio-tracker/issues/449)) ([665fc51](https://github.com/s3ntin3l8/portfolio-tracker/commit/665fc517039b93d0b106ae6094fd9568dc0ede3b))
* **web:** surface cash row in /holdings for cash-inclusive portfolios ([#239](https://github.com/s3ntin3l8/portfolio-tracker/issues/239)) ([0d78337](https://github.com/s3ntin3l8/portfolio-tracker/commit/0d7833784c62261d4fcee81cc8b785177996eaa7))
* **web:** surface FSA used on /tax hero and by-year table ([#435](https://github.com/s3ntin3l8/portfolio-tracker/issues/435)) ([b8e2d49](https://github.com/s3ntin3l8/portfolio-tracker/commit/b8e2d49212ff93fad91ef04eff193332761178cd))
* **web:** surface portfolio return (XIRR) on the dashboard ([#37](https://github.com/s3ntin3l8/portfolio-tracker/issues/37)) ([abcf69f](https://github.com/s3ntin3l8/portfolio-tracker/commit/abcf69f5167142c424474e0c5884b006d9230e0e))
* **web:** surface tax column on the activity table (desktop) ([#414](https://github.com/s3ntin3l8/portfolio-tracker/issues/414)) ([42878b2](https://github.com/s3ntin3l8/portfolio-tracker/commit/42878b2d1ae4f0f2091135f769eb71d9207740a8))
* **web:** surface Tf-adjusted gain per disposal row; reorder hero cards ([b8e2d49](https://github.com/s3ntin3l8/portfolio-tracker/commit/b8e2d49212ff93fad91ef04eff193332761178cd))
* **web:** synchronize duplicate-conflict UX across both import flows ([#251](https://github.com/s3ntin3l8/portfolio-tracker/issues/251)) ([#252](https://github.com/s3ntin3l8/portfolio-tracker/issues/252)) ([f2ec4f3](https://github.com/s3ntin3l8/portfolio-tracker/commit/f2ec4f316a8af2c6c529b227e6ed17e2ee33cb09))
* **web:** Tax screen harvest-action buttons ([3fea7bc](https://github.com/s3ntin3l8/portfolio-tracker/commit/3fea7bcbbeb379d48e8e0b186491e3977f364c0e))
* **web:** Tax screen hero card, disposal/dividend tables, by-year breakdown ([04789e3](https://github.com/s3ntin3l8/portfolio-tracker/commit/04789e36f89f13b74dd9aec05d6c312fd698edfb))
* **web:** thread global cost-basis preference into holdings/trades/net-worth/instrument ([87fc085](https://github.com/s3ntin3l8/portfolio-tracker/commit/87fc0853a8bfd6266066a28d3171977f3c466c8e))
* **web:** Trades detail sheet (Pocket Phase-2 PR 2D) ([824d31e](https://github.com/s3ntin3l8/portfolio-tracker/commit/824d31e7d5e3dea7d378d43a19796d35be73d05d))
* **web:** transaction detail sheet for row click ([#244](https://github.com/s3ntin3l8/portfolio-tracker/issues/244)) ([#265](https://github.com/s3ntin3l8/portfolio-tracker/issues/265)) ([1ce65dd](https://github.com/s3ntin3l8/portfolio-tracker/commit/1ce65dd9066d67064e6cd4aadc2455a1e6fbd3ea))
* **web:** transactions list filters — by type, instrument, year ([#272](https://github.com/s3ntin3l8/portfolio-tracker/issues/272)) ([89abb61](https://github.com/s3ntin3l8/portfolio-tracker/commit/89abb61b4e7faf0c5e6fb7206d59486950701345))
* **web:** unify manual entry with Transaction / Corporate action tabs ([#215](https://github.com/s3ntin3l8/portfolio-tracker/issues/215)) ([53560a7](https://github.com/s3ntin3l8/portfolio-tracker/commit/53560a77431289d34316938560138b1a6ed1d157))
* **web:** wire dashboard, holdings & transactions to live API (server-side) ([#25](https://github.com/s3ntin3l8/portfolio-tracker/issues/25)) ([8010a9a](https://github.com/s3ntin3l8/portfolio-tracker/commit/8010a9a5309074322bcc657b5f4e9f6797cc46a0))
* **web:** wire import flow to the real API (CSV + screenshot) ([#35](https://github.com/s3ntin3l8/portfolio-tracker/issues/35)) ([d8d063b](https://github.com/s3ntin3l8/portfolio-tracker/commit/d8d063b9347213731073c522ca54d5237246e16b))
* wire shared packages into the API with Authentik auth + CRUD ([4d265fc](https://github.com/s3ntin3l8/portfolio-tracker/commit/4d265fc1112caae11e42383756bf80c39122ff82))


### Bug Fixes

* **admin:** job panel last-run/status + Yahoo sector backfill + force re-run ([#282](https://github.com/s3ntin3l8/portfolio-tracker/issues/282)) ([d18fe59](https://github.com/s3ntin3l8/portfolio-tracker/commit/d18fe59ba96c8f6122f31ce4860fded3446ef147))
* **admin:** replace ANY(array) with IN array in raw pgboss query ([#290](https://github.com/s3ntin3l8/portfolio-tracker/issues/290)) ([66290c9](https://github.com/s3ntin3l8/portfolio-tracker/commit/66290c95af9bfbbbd0246a4b7dd6688e7a24bc23))
* **api-client,api:** stop bodyless DELETE from 400ing on empty JSON body ([#90](https://github.com/s3ntin3l8/portfolio-tracker/issues/90)) ([a713044](https://github.com/s3ntin3l8/portfolio-tracker/commit/a71304437e192dfe79f6e71f0c36679f588244e5))
* **api,core,web:** close currency-conversion gaps in the [#93](https://github.com/s3ntin3l8/portfolio-tracker/issues/93)/[#94](https://github.com/s3ntin3l8/portfolio-tracker/issues/94) class ([f7a0f4e](https://github.com/s3ntin3l8/portfolio-tracker/commit/f7a0f4e99ee2521beb0e1301b6619a6445a5f1ba))
* **api,core:** TR dividend reclassification dating + forecast fragmentation ([#436](https://github.com/s3ntin3l8/portfolio-tracker/issues/436)) ([7262cd9](https://github.com/s3ntin3l8/portfolio-tracker/commit/7262cd9dbb95da37cf6b5845b782a1b8034ecc0d))
* **api,web:** allow re-import after deleting a confirmed import's transactions ([#229](https://github.com/s3ntin3l8/portfolio-tracker/issues/229)) ([7111077](https://github.com/s3ntin3l8/portfolio-tracker/commit/71110775481bbe3ee206df7e34321b42351b37c9))
* **api,web:** batch import "clear all" into one request ([#227](https://github.com/s3ntin3l8/portfolio-tracker/issues/227)) ([a5a462a](https://github.com/s3ntin3l8/portfolio-tracker/commit/a5a462ad631deaefdffe2c05b971016333ab7f40))
* **api,web:** bonus_cash type, signed dividend reversals, gross amount display ([#233](https://github.com/s3ntin3l8/portfolio-tracker/issues/233)) ([182a2d4](https://github.com/s3ntin3l8/portfolio-tracker/commit/182a2d4d21f3db4b1af8a0368596813aede82d7b))
* **api,web:** harden cross-source import dedup into a real backstop ([#217](https://github.com/s3ntin3l8/portfolio-tracker/issues/217)) ([#226](https://github.com/s3ntin3l8/portfolio-tracker/issues/226)) ([25b38af](https://github.com/s3ntin3l8/portfolio-tracker/commit/25b38af1a366d42e6e70c2a541c5aca8cf1d95b2))
* **api,web:** portfolio-delete ordering, error masking, security headers, SW open-redirect ([#439](https://github.com/s3ntin3l8/portfolio-tracker/issues/439)) ([7db1d0a](https://github.com/s3ntin3l8/portfolio-tracker/commit/7db1d0ab7eb214e11d088ff02fccdfb59518e4e6))
* **api,web:** require auth on internal market-data routes, trust-proxy CIDR allowlist, web host guard ([#438](https://github.com/s3ntin3l8/portfolio-tracker/issues/438)) ([5a48749](https://github.com/s3ntin3l8/portfolio-tracker/commit/5a487493f4f6d774d21b8fb28226fd332dbce204))
* **api:** allow PATCH/PUT/DELETE in CORS config ([#62](https://github.com/s3ntin3l8/portfolio-tracker/issues/62)) ([9324766](https://github.com/s3ntin3l8/portfolio-tracker/commit/9324766c8d133b3b28e7df86b33a189cba877a10))
* **api:** backdate TR dividend reclassification corrections to their true distribution year ([#430](https://github.com/s3ntin3l8/portfolio-tracker/issues/430)) ([0eeb101](https://github.com/s3ntin3l8/portfolio-tracker/commit/0eeb101cfeb59fadb5ff8add2c1e68eda63a8ef2))
* **api:** cap pg-boss connection pool to prevent Supabase pooler exhaustion ([#401](https://github.com/s3ntin3l8/portfolio-tracker/issues/401)) ([532ce7b](https://github.com/s3ntin3l8/portfolio-tracker/commit/532ce7bba2f1e7dc76a6bbfa096722a8edc7b7f1))
* **api:** collapse saveback-funded buys (BENEFITS_SAVEBACK) into one bonus row ([#370](https://github.com/s3ntin3l8/portfolio-tracker/issues/370)) ([f24567b](https://github.com/s3ntin3l8/portfolio-tracker/commit/f24567be64301820ba0522f622d804a91e015b8d))
* **api:** copy @portfolio/market-data into the production image, enable IPv6 egress for direct DB connections ([#443](https://github.com/s3ntin3l8/portfolio-tracker/issues/443)) ([7fba93d](https://github.com/s3ntin3l8/portfolio-tracker/commit/7fba93da5740c7abcbb695582c5ca74e5f46fa65))
* **api:** dedup PDF re-exports via text-layer content hash ([#216](https://github.com/s3ntin3l8/portfolio-tracker/issues/216)) ([#222](https://github.com/s3ntin3l8/portfolio-tracker/issues/222)) ([aff6cc3](https://github.com/s3ntin3l8/portfolio-tracker/commit/aff6cc34fb300fb1d720b6b8db6132cfb6aaf472))
* **api:** delete orphaned S3 objects when the TR reimport route wipes transactions ([d0e0978](https://github.com/s3ntin3l8/portfolio-tracker/commit/d0e09782b967d4ded77f40c10af73c767468c625))
* **api:** delete orphaned S3 objects when TR reimport wipes transactions ([05e110a](https://github.com/s3ntin3l8/portfolio-tracker/commit/05e110a0369e5ec5cc169686ac589b2862728b17))
* **api:** derive a synced sell's tax from net proceeds, not the feed's preliminary estimate ([#427](https://github.com/s3ntin3l8/portfolio-tracker/issues/427)) ([b1b6e20](https://github.com/s3ntin3l8/portfolio-tracker/commit/b1b6e208a419355a4dd9ada786eccc4745b57665))
* **api:** enforce JWT audience/issuer at boot; sanitize download filename ([#358](https://github.com/s3ntin3l8/portfolio-tracker/issues/358)) ([e885457](https://github.com/s3ntin3l8/portfolio-tracker/commit/e885457c33526a6575f2d5110c6b484c35dd9158))
* **api:** exclude TR dividend cancellations/reclassifications from parsing ([0082f5d](https://github.com/s3ntin3l8/portfolio-tracker/commit/0082f5dbdf3060b1e7ba849f3febbcc02c7476ca))
* **api:** forward-fill weekend/holiday prices in backfill to eliminate zero-value snapshots ([#279](https://github.com/s3ntin3l8/portfolio-tracker/issues/279)) ([#279](https://github.com/s3ntin3l8/portfolio-tracker/issues/279)) ([d13ed33](https://github.com/s3ntin3l8/portfolio-tracker/commit/d13ed3316aab05a880f79b560bfc9111e15eddeb))
* **api:** gate sparplan harvest cap on tax regime ([99b461e](https://github.com/s3ntin3l8/portfolio-tracker/commit/99b461e2ca308f6e3b40af97142a55b56bbb5f52))
* **api:** handle one activity-log event settling across multiple PDFs ([0daf794](https://github.com/s3ntin3l8/portfolio-tracker/commit/0daf794f38759f3c67d99b3c29900f81544eeeae))
* **api:** handle one activity-log event settling across multiple PDFs ([eebc47e](https://github.com/s3ntin3l8/portfolio-tracker/commit/eebc47eccb37f9845673e3a1f60b3106039b4e5f))
* **api:** make the instrument-history 404 test deterministic ([#45](https://github.com/s3ntin3l8/portfolio-tracker/issues/45)) ([2b58e2d](https://github.com/s3ntin3l8/portfolio-tracker/commit/2b58e2d2f21b97fa56ba76147e436f2de374cc80))
* **api:** normalize income yields to the display currency ([#93](https://github.com/s3ntin3l8/portfolio-tracker/issues/93)) ([c7faf0b](https://github.com/s3ntin3l8/portfolio-tracker/commit/c7faf0b6520799004dc3fa22d1ecef0783659730))
* **api:** pair TR perk credits with savings-plan buys a few days later ([#369](https://github.com/s3ntin3l8/portfolio-tracker/issues/369)) ([9ab3e11](https://github.com/s3ntin3l8/portfolio-tracker/commit/9ab3e115671b7e94611d18504e126ca1bf1a9f30))
* **api:** parse hand-curated DKB Umsatzliste rows (Stueck + collapsed spacing) ([#219](https://github.com/s3ntin3l8/portfolio-tracker/issues/219)) ([df9765a](https://github.com/s3ntin3l8/portfolio-tracker/commit/df9765a1befc60b937ba0d32076e0f7cfdd5b548))
* **api:** per-day historical FX for net-worth history ([#97](https://github.com/s3ntin3l8/portfolio-tracker/issues/97)) ([#103](https://github.com/s3ntin3l8/portfolio-tracker/issues/103)) ([1d57dd2](https://github.com/s3ntin3l8/portfolio-tracker/commit/1d57dd21be85eb8e5074387a141eb134e533b699))
* **api:** pin a TR sell's price to executedPrice, not tax-derived reconstruction ([#426](https://github.com/s3ntin3l8/portfolio-tracker/issues/426)) ([9f2195a](https://github.com/s3ntin3l8/portfolio-tracker/commit/9f2195a056e5a25cb03f1f43acc3e1231a1c6d7f))
* **api:** pin pytr to 0.4.9 (0.4.10 was never published) ([#72](https://github.com/s3ntin3l8/portfolio-tracker/issues/72)) ([e11e2c7](https://github.com/s3ntin3l8/portfolio-tracker/commit/e11e2c76ad0a1a286c4b6ae24a59523dd343d8f8))
* **api:** reap stale tr/ibkr syncing flags so a killed worker doesn't wedge sync forever ([0918901](https://github.com/s3ntin3l8/portfolio-tracker/commit/0918901e49aa25f68e872d17196604fb3e64a13d))
* **api:** reap stale TR/IBKR syncing flags so a killed worker doesn't wedge sync forever ([fb9d74c](https://github.com/s3ntin3l8/portfolio-tracker/commit/fb9d74c7bbcca3c05de98c4579b4596a1d374d46))
* **api:** recognise legacy DKB "Fondssparplan" savings-plan label ([#224](https://github.com/s3ntin3l8/portfolio-tracker/issues/224)) ([595e20d](https://github.com/s3ntin3l8/portfolio-tracker/commit/595e20d1a5738e93f03ef9aa4f287475bb632405))
* **api:** reject compound Zinskonto PDFs and stop TR source-doc leakage ([#421](https://github.com/s3ntin3l8/portfolio-tracker/issues/421)) ([5572891](https://github.com/s3ntin3l8/portfolio-tracker/commit/5572891477bd7eed5ff14ccbe73ab026c146cf5e))
* **api:** resolve reclassification true date by earliest document, not array position ([#434](https://github.com/s3ntin3l8/portfolio-tracker/issues/434)) ([347868a](https://github.com/s3ntin3l8/portfolio-tracker/commit/347868a25468ac8877ebaab97876de6cf1f3b847))
* **api:** robustness — confirm-before-finalize, atomic sync claim, guarded boot ([#359](https://github.com/s3ntin3l8/portfolio-tracker/issues/359)) ([be97ba5](https://github.com/s3ntin3l8/portfolio-tracker/commit/be97ba5d39b6cb305ad02b6d992d3230bc149e75))
* **api:** run each migration in its own transaction to unblock ALTER TYPE + backfill ([ca173c4](https://github.com/s3ntin3l8/portfolio-tracker/commit/ca173c46f8f05e12cdc8e62b3efd5b121ae4cf43))
* **api:** stop double-counting withholding tax on IBKR dividends ([#433](https://github.com/s3ntin3l8/portfolio-tracker/issues/433)) ([2547cda](https://github.com/s3ntin3l8/portfolio-tracker/commit/2547cda6e8dc61b168387d6881d188d03ee9f6c0))
* **api:** stop duplicate/mislabeled transaction sources after PDF enrichment ([4bd0e05](https://github.com/s3ntin3l8/portfolio-tracker/commit/4bd0e0544f0863b220c4f4eb7585245eba69a456))
* **api:** stop duplicate/mislabeled transaction sources after PDF enrichment ([65f6a78](https://github.com/s3ntin3l8/portfolio-tracker/commit/65f6a782a829e690958f2e6e35e568a606f5f583))
* **api:** tag IBKR provenance rows sourceType='ibkr' not 'pytr' ([#397](https://github.com/s3ntin3l8/portfolio-tracker/issues/397)) ([82da959](https://github.com/s3ntin3l8/portfolio-tracker/commit/82da9593b97cc8b123ac240ff9872ef2186fab91))
* **api:** track applied migrations by hash, not timestamp watermark ([0133bf8](https://github.com/s3ntin3l8/portfolio-tracker/commit/0133bf88e951cd5770c525aa65655e33df4db802))
* **api:** use Decimal for DKB price back-out and fee math (money never a float) ([#361](https://github.com/s3ntin3l8/portfolio-tracker/issues/361)) ([9688db0](https://github.com/s3ntin3l8/portfolio-tracker/commit/9688db00a1f0466d1b7f6e49fb35f716acf4ceca))
* baseline 52 detect-secrets false positives, enable strict-checks ([#448](https://github.com/s3ntin3l8/portfolio-tracker/issues/448)) ([1de0bbd](https://github.com/s3ntin3l8/portfolio-tracker/commit/1de0bbd7ae5130d9f4a0a7370f59d57b78a5b6b7))
* close currency-conversion gaps in the [#93](https://github.com/s3ntin3l8/portfolio-tracker/issues/93)/[#94](https://github.com/s3ntin3l8/portfolio-tracker/issues/94) class ([ed93567](https://github.com/s3ntin3l8/portfolio-tracker/commit/ed93567c3968d7614ca1bffc467126d3b9e06b8a))
* **core,api:** collapse TR perk-funded buys into one bonus row; count bonus in holdings ([#363](https://github.com/s3ntin3l8/portfolio-tracker/issues/363)) ([1e16e06](https://github.com/s3ntin3l8/portfolio-tracker/commit/1e16e067cfb375313552b9d8d953f3bd27d19b8e))
* **core,api:** restrict tax-free trades flag to gold and crypto ([#260](https://github.com/s3ntin3l8/portfolio-tracker/issues/260)) ([a472c5e](https://github.com/s3ntin3l8/portfolio-tracker/commit/a472c5e5ad8517edb5080d6182e0fb1e75ccf535))
* **core,api:** scale TTM dividends by current quantity for next-year forecast ([#257](https://github.com/s3ntin3l8/portfolio-tracker/issues/257)) ([#262](https://github.com/s3ntin3l8/portfolio-tracker/issues/262)) ([060cb58](https://github.com/s3ntin3l8/portfolio-tracker/commit/060cb5870a38638da4713574325408d124a1eb4d))
* **core,web,api:** value holdings in the display currency ([#94](https://github.com/s3ntin3l8/portfolio-tracker/issues/94)) ([9c32f3b](https://github.com/s3ntin3l8/portfolio-tracker/commit/9c32f3bfcf76e66414d2b60cfc88bdb5b18b7267))
* **core,web:** date contribution chart steps on the actual day, not start-of-month ([#374](https://github.com/s3ntin3l8/portfolio-tracker/issues/374)) ([d0d167b](https://github.com/s3ntin3l8/portfolio-tracker/commit/d0d167b61ea4a8a320513d8c82d5ebffd328fa9a))
* **core:** anchor income forecast to trailing-12mo run-rate, gate growth on ≥2 payments/window ([#280](https://github.com/s3ntin3l8/portfolio-tracker/issues/280)) ([cf37a52](https://github.com/s3ntin3l8/portfolio-tracker/commit/cf37a52345ea7e7782e84666541895ed01cfa411))
* **core:** cash correctness — gross sell price, sell-tax cashFlow, interest net ([#312](https://github.com/s3ntin3l8/portfolio-tracker/issues/312)) ([#312](https://github.com/s3ntin3l8/portfolio-tracker/issues/312)) ([df32713](https://github.com/s3ntin3l8/portfolio-tracker/commit/df327134534194a477368f5059433e6418f339d5))
* **core:** don't count phantom negative cash in net worth ([fb9be66](https://github.com/s3ntin3l8/portfolio-tracker/commit/fb9be66baee59556a0cb1c975a89dcda8aeda92d))
* **core:** separate cost currency from quote currency in holdings, valuation, and trade-log ([#237](https://github.com/s3ntin3l8/portfolio-tracker/issues/237)) ([e34f8f5](https://github.com/s3ntin3l8/portfolio-tracker/commit/e34f8f5857ab9c3394f52d4e921ffb429bfbc851))
* **core:** tolerate sub-euro TR cash-reconstruction drift (GAP_THRESHOLD 0.01→1.00) ([#333](https://github.com/s3ntin3l8/portfolio-tracker/issues/333)) ([749e821](https://github.com/s3ntin3l8/portfolio-tracker/commit/749e821c34bd1355da806cfbdfb5d47904d300b4))
* **core:** treat saveback purchases as cash-neutral (TR's reward funds them) ([#336](https://github.com/s3ntin3l8/portfolio-tracker/issues/336)) ([111634b](https://github.com/s3ntin3l8/portfolio-tracker/commit/111634b717c73791a29e08dbeb8f3dd8ab318c16))
* **db:** add missing rollup columns to transaction_sources (migration 0036) ([aa983ed](https://github.com/s3ntin3l8/portfolio-tracker/commit/aa983ed892fcbc401e6246d4982860df5614b235))
* **deps:** pin esbuild + postcss via overrides to clear audit advisories ([#86](https://github.com/s3ntin3l8/portfolio-tracker/issues/86)) ([67b3f53](https://github.com/s3ntin3l8/portfolio-tracker/commit/67b3f53b3d113ee3c4813b73e2bd666a1cc0cb08))
* **ibkr:** book standing/opening cash as an anchored deposit draft ([#343](https://github.com/s3ntin3l8/portfolio-tracker/issues/343)) ([e8c4e4c](https://github.com/s3ntin3l8/portfolio-tracker/commit/e8c4e4ce57ce05b58fe90891f69c43efb5b88787))
* **import:** resolve instrument market via OpenFIGI at find-or-create time ([#283](https://github.com/s3ntin3l8/portfolio-tracker/issues/283)) ([#289](https://github.com/s3ntin3l8/portfolio-tracker/issues/289)) ([12a9d63](https://github.com/s3ntin3l8/portfolio-tracker/commit/12a9d63846de0e2b17a96287fc434d9068afc4cd))
* **imports:** classify upload-time dkb-pdf/tr-pdf vs pdf as duplicate ([#353](https://github.com/s3ntin3l8/portfolio-tracker/issues/353)) ([fbdb329](https://github.com/s3ntin3l8/portfolio-tracker/commit/fbdb3294408da43536204013a6347c6d0c6d8925))
* **imports:** PDF imports show source=pdf, surface provenance + download in detail modal ([#301](https://github.com/s3ntin3l8/portfolio-tracker/issues/301)) ([4666aef](https://github.com/s3ntin3l8/portfolio-tracker/commit/4666aef1d08daf156dc76c525c75bd11c4cdc547))
* isolate market-data provider errors and anomaly-detail interpolation ([#405](https://github.com/s3ntin3l8/portfolio-tracker/issues/405)) ([8d78034](https://github.com/s3ntin3l8/portfolio-tracker/commit/8d78034af262eae4cb0133e14f42958966edc451))
* keep the Authentik session alive past access-token expiry ([#48](https://github.com/s3ntin3l8/portfolio-tracker/issues/48)) ([bc8be4e](https://github.com/s3ntin3l8/portfolio-tracker/commit/bc8be4e7945c62171e01683e6009e837b575fdd1))
* keep workspace package builds fresh during dev ([#59](https://github.com/s3ntin3l8/portfolio-tracker/issues/59)) ([638a954](https://github.com/s3ntin3l8/portfolio-tracker/commit/638a95463702e5c8e74f15c246f0c2c37fcea381))
* **market-data,api,web:** classify UCITS ETFs correctly so EU ETFs get priced ([#119](https://github.com/s3ntin3l8/portfolio-tracker/issues/119)) ([f45785f](https://github.com/s3ntin3l8/portfolio-tracker/commit/f45785fb8c8f679db7a33d43d7514127062fa27e)), closes [#112](https://github.com/s3ntin3l8/portfolio-tracker/issues/112) [#111](https://github.com/s3ntin3l8/portfolio-tracker/issues/111)
* **market-data,web:** reliable gold spot price via CoinGecko PAXG ([1e19763](https://github.com/s3ntin3l8/portfolio-tracker/commit/1e19763ba1990b4bdef66f66fa9d9cd2a95bd806))
* **market-data,web:** reliable gold spot price via CoinGecko PAXG ([aa82436](https://github.com/s3ntin3l8/portfolio-tracker/commit/aa82436e0911022768bcc8b208f45ab0101b4299))
* **market-data:** adopt real quote currency instead of declaring instrument currency ([#299](https://github.com/s3ntin3l8/portfolio-tracker/issues/299)) ([d436d3d](https://github.com/s3ntin3l8/portfolio-tracker/commit/d436d3d872a12bc671b4a019a7664099a2bcf9e3))
* **market-data:** price EU ISINs in the holding's currency, not a USD London line ([#130](https://github.com/s3ntin3l8/portfolio-tracker/issues/130)) ([79d9701](https://github.com/s3ntin3l8/portfolio-tracker/commit/79d9701a423b036ca30432034a36327218cd69b6))
* **market-data:** price EU/Trade Republic ETFs via EODHD + Yahoo ([#101](https://github.com/s3ntin3l8/portfolio-tracker/issues/101)) ([ced8340](https://github.com/s3ntin3l8/portfolio-tracker/commit/ced8340d2177da993e5dea199a3bae7c0848424c)), closes [#89](https://github.com/s3ntin3l8/portfolio-tracker/issues/89)
* **market-data:** price TR crypto + US stocks held on EU brokers ([#134](https://github.com/s3ntin3l8/portfolio-tracker/issues/134)) ([d30ce53](https://github.com/s3ntin3l8/portfolio-tracker/commit/d30ce535c2496edc22f986be4c0f2224ac9730fd))
* **market-data:** resolve EU/UK ISINs to Xetra listing, not US cross-listing ([#302](https://github.com/s3ntin3l8/portfolio-tracker/issues/302)) ([ab5f391](https://github.com/s3ntin3l8/portfolio-tracker/commit/ab5f391a9b5cba434b8d7d2c56babd4153610dbc))
* negative_cash rounding tolerance, sync-anchor label + visibility fix ([#411](https://github.com/s3ntin3l8/portfolio-tracker/issues/411)) ([51d20be](https://github.com/s3ntin3l8/portfolio-tracker/commit/51d20be23a3401477326a22be9157b3f6340b666))
* **pytr:** book crypto "1% bonus" trades as cash-neutral reward-funded buys ([#337](https://github.com/s3ntin3l8/portfolio-tracker/issues/337)) ([2485860](https://github.com/s3ntin3l8/portfolio-tracker/commit/2485860d35b146a5dde544994c8d2c90e700c203))
* **pytr:** book dividend reinvestment as a cash-out buy, not a €0 bonus ([#335](https://github.com/s3ntin3l8/portfolio-tracker/issues/335)) ([1ec6069](https://github.com/s3ntin3l8/portfolio-tracker/commit/1ec6069905c64a1a591b5ccd8e150c27d928422b))
* **pytr:** detect securities transfers served as ACCOUNT_TRANSFER_*/Wertpapiertransfer ([#332](https://github.com/s3ntin3l8/portfolio-tracker/issues/332)) ([f32d73f](https://github.com/s3ntin3l8/portfolio-tracker/commit/f32d73f240d0a456301ef162a838d89584953c33))
* **pytr:** harden crypto "1% bonus" detection (badge-based, locale-independent) ([#339](https://github.com/s3ntin3l8/portfolio-tracker/issues/339)) ([ed7cf23](https://github.com/s3ntin3l8/portfolio-tracker/commit/ed7cf236209dcd47d8d54748ecaf7770e77125af))
* **pytr:** map INTEREST_PAYOUT_CREATED as interest + carry tax in reconcileCash ([#323](https://github.com/s3ntin3l8/portfolio-tracker/issues/323)) ([#323](https://github.com/s3ntin3l8/portfolio-tracker/issues/323)) ([98c4886](https://github.com/s3ntin3l8/portfolio-tracker/commit/98c4886c4db4ff731f8d1e2e860aac1bae5b4177))
* **pytr:** replace concurrent recv() with single-reader dispatcher in _attach_details ([#322](https://github.com/s3ntin3l8/portfolio-tracker/issues/322)) ([62b1a35](https://github.com/s3ntin3l8/portfolio-tracker/commit/62b1a3559b611131267b69b52538d6cc12cc8433))
* **pytr:** self-heal discarded events when mapper is updated ([#324](https://github.com/s3ntin3l8/portfolio-tracker/issues/324)) ([#324](https://github.com/s3ntin3l8/portfolio-tracker/issues/324)) ([5ded198](https://github.com/s3ntin3l8/portfolio-tracker/commit/5ded19803c1459aadc58587a96d16891bc815819))
* resync detect-secrets baseline after i18n string additions ([#450](https://github.com/s3ntin3l8/portfolio-tracker/issues/450)) ([7d059c0](https://github.com/s3ntin3l8/portfolio-tracker/commit/7d059c0d6ca6905c39a44b2bec95c65bcbbca270))
* **storage:** sanitise Content-Disposition filenames to prevent S3 signature mismatch ([7d30fcd](https://github.com/s3ntin3l8/portfolio-tracker/commit/7d30fcdba9b59e5533c50d883c91dcd293813205))
* **storage:** sanitise Content-Disposition filenames to prevent S3 signature mismatch ([9e9f4c7](https://github.com/s3ntin3l8/portfolio-tracker/commit/9e9f4c7a3138f86307b826c388555234995fcf0c))
* **tax:** add forecast-path integration tests and clarify gross vs net in UI ([#298](https://github.com/s3ntin3l8/portfolio-tracker/issues/298)) ([d9fc022](https://github.com/s3ntin3l8/portfolio-tracker/commit/d9fc022f18e85d96fe33373f81c87385a0b3556a))
* TR sync anomaly banner, crypto transfer ingest, cash reconciliation, import counts ([#410](https://github.com/s3ntin3l8/portfolio-tracker/issues/410)) ([d85f0e0](https://github.com/s3ntin3l8/portfolio-tracker/commit/d85f0e06e7f3b1579083425ad0dfd5cba86d59ed))
* **trades:** surface avg holding period to reconcile IRR with total return ([#308](https://github.com/s3ntin3l8/portfolio-tracker/issues/308)) ([#310](https://github.com/s3ntin3l8/portfolio-tracker/issues/310)) ([c4a48f3](https://github.com/s3ntin3l8/portfolio-tracker/commit/c4a48f3ea9e5ab29bc921163527b91809c427c84))
* **tr:** harden sync against overlap, isolate cleanup, surface stderr ([#344](https://github.com/s3ntin3l8/portfolio-tracker/issues/344)) ([16c4552](https://github.com/s3ntin3l8/portfolio-tracker/commit/16c4552d51492fbb264a6d29bdb3689dfdf83b9d))
* **tr:** import review UX fixes + reconciliation + stock-dividend auto-map ([34fdad3](https://github.com/s3ntin3l8/portfolio-tracker/commit/34fdad339f298c38247bb012e31c4f3a15b52860))
* **tr:** import review UX fixes, reconciliation, stock-dividend auto-map ([da6d1c3](https://github.com/s3ntin3l8/portfolio-tracker/commit/da6d1c322ebdcbc17badac4bb62f261a9ceb07da))
* **tr:** make local pytr setup reproducible and surface real connect errors ([#115](https://github.com/s3ntin3l8/portfolio-tracker/issues/115)) ([b3be5a5](https://github.com/s3ntin3l8/portfolio-tracker/commit/b3be5a579f22d42f249ce738f2bd9b82fd197ce3))
* use jose KeyLike types instead of CryptoKey for auth keys ([5d93674](https://github.com/s3ntin3l8/portfolio-tracker/commit/5d93674b7a4455db32dc1e7d28d3ebb71f811029))
* value holdings in the display currency ([#94](https://github.com/s3ntin3l8/portfolio-tracker/issues/94)) ([25f5a80](https://github.com/s3ntin3l8/portfolio-tracker/commit/25f5a803c07c54bc77d934029dec0d6e63698b0a))
* **web,api,db:** import pipeline hardening — Tier 1–4 ([#253](https://github.com/s3ntin3l8/portfolio-tracker/issues/253)) ([648e6f3](https://github.com/s3ntin3l8/portfolio-tracker/commit/648e6f3d57c67aa2d9680f36f7a0719e0b405ccb))
* **web,api:** close residual gaps from dividend lifecycle ([#138](https://github.com/s3ntin3l8/portfolio-tracker/issues/138)) ([#169](https://github.com/s3ntin3l8/portfolio-tracker/issues/169)) ([8594e2e](https://github.com/s3ntin3l8/portfolio-tracker/commit/8594e2ea0b8e0c13eac8e0e9c623166d9dc1b390))
* **web,api:** don't offer TR sync for child accounts (Kinderdepot) ([#202](https://github.com/s3ntin3l8/portfolio-tracker/issues/202)) ([4a713a0](https://github.com/s3ntin3l8/portfolio-tracker/commit/4a713a0af3af60e3d4efb99339c3455e22495f69)), closes [#199](https://github.com/s3ntin3l8/portfolio-tracker/issues/199)
* **web,api:** rich portfolio picker on import + flag unknown TR CSV types for review ([e86aad3](https://github.com/s3ntin3l8/portfolio-tracker/commit/e86aad3a058941f12f7727ca9ae6d10b6c5d208d))
* **web,core:** income UX — collapsible years, forecast-to-top, aligned headers, rolling growth factor ([#274](https://github.com/s3ntin3l8/portfolio-tracker/issues/274)) ([0234405](https://github.com/s3ntin3l8/portfolio-tracker/commit/0234405b76425fcc1785ad0fa8fe18146a4e5abd))
* **web:** add missing i18n namespaces so all screens render cleanly ([#20](https://github.com/s3ntin3l8/portfolio-tracker/issues/20)) ([d6b2b6c](https://github.com/s3ntin3l8/portfolio-tracker/commit/d6b2b6cbcc4ab7dffacbad552c1373bb6a64aec7))
* **web:** align expanded leg row cells with trade table headers ([#304](https://github.com/s3ntin3l8/portfolio-tracker/issues/304)) ([3fc04df](https://github.com/s3ntin3l8/portfolio-tracker/commit/3fc04df43f0bc814c9fb6c17cce7ec62c41a8e5c))
* **web:** auto-clear draft filter when last draft is confirmed ([#382](https://github.com/s3ntin3l8/portfolio-tracker/issues/382)) ([fe2c244](https://github.com/s3ntin3l8/portfolio-tracker/commit/fe2c244644e8d26f9ea11a39174ecd9b600b547b))
* **web:** auto-clear flagged filter when last warning is dismissed ([#381](https://github.com/s3ntin3l8/portfolio-tracker/issues/381)) ([2ed70e2](https://github.com/s3ntin3l8/portfolio-tracker/commit/2ed70e2ab5b098fc0afe6cd544d2d271c6eee2df))
* **web:** close edit modal on save for TR child portfolios ([#208](https://github.com/s3ntin3l8/portfolio-tracker/issues/208)) ([28670c3](https://github.com/s3ntin3l8/portfolio-tracker/commit/28670c34144d42b71e48871b93165a3f7562035b))
* **web:** coherent savings forecast metrics on /savings ([#256](https://github.com/s3ntin3l8/portfolio-tracker/issues/256)) ([#261](https://github.com/s3ntin3l8/portfolio-tracker/issues/261)) ([7136a9d](https://github.com/s3ntin3l8/portfolio-tracker/commit/7136a9d5c7f2cfcdf230d052b83eef83b60e66a6))
* **web:** configure allowedDevOrigins for LAN dev host ([#60](https://github.com/s3ntin3l8/portfolio-tracker/issues/60)) ([1c30ea9](https://github.com/s3ntin3l8/portfolio-tracker/commit/1c30ea93385da9b1dc205a4fa3cb149fc45e4e37))
* **web:** dashboard add-transaction opens import/manual selector ([58177f1](https://github.com/s3ntin3l8/portfolio-tracker/commit/58177f19a5bb7230675f66d6c078c2832d7f85db))
* **web:** default the Holdings hero chart to 1Y, not 7D, on first paint ([a5fb868](https://github.com/s3ntin3l8/portfolio-tracker/commit/a5fb8688f326a5d31d7008f9238363c7563ec83c))
* **web:** force dynamic rendering for the authed app segment ([#442](https://github.com/s3ntin3l8/portfolio-tracker/issues/442)) ([8d24b99](https://github.com/s3ntin3l8/portfolio-tracker/commit/8d24b99b3e73f3c0cc83b9d77b706890ece1f371))
* **web:** holdings table polish — header alignment, empty tabs, P&L %, mobile layout ([#175](https://github.com/s3ntin3l8/portfolio-tracker/issues/175)) ([af5167f](https://github.com/s3ntin3l8/portfolio-tracker/commit/af5167fd2c2fd45b803da6583c9c348a0cd4918b))
* **web:** keep transaction detail sheet in sync after confirm/discard ([#399](https://github.com/s3ntin3l8/portfolio-tracker/issues/399)) ([e390d94](https://github.com/s3ntin3l8/portfolio-tracker/commit/e390d94113d4379856d3042381573e3d4bd3b45b))
* **web:** make anomaly headline counts match what users can actually find ([#413](https://github.com/s3ntin3l8/portfolio-tracker/issues/413)) ([e39ebef](https://github.com/s3ntin3l8/portfolio-tracker/commit/e39ebefe35f66e577d4f1debd360cf48c195bfe4))
* **web:** make dropdown selectors readable in dark mode ([#58](https://github.com/s3ntin3l8/portfolio-tracker/issues/58)) ([85cd306](https://github.com/s3ntin3l8/portfolio-tracker/commit/85cd306fee4b3b1f54d425b8e7518487a655eb45))
* **web:** make token copy button work in insecure contexts + confirm on click ([#366](https://github.com/s3ntin3l8/portfolio-tracker/issues/366)) ([59aecbd](https://github.com/s3ntin3l8/portfolio-tracker/commit/59aecbd0226ce9df9da0cde063920ac2a7af3c7a))
* **web:** offer import on empty /transactions add button ([#209](https://github.com/s3ntin3l8/portfolio-tracker/issues/209)) ([6a78d8b](https://github.com/s3ntin3l8/portfolio-tracker/commit/6a78d8b24933ad9b82db7ccdaf5e1fc71385e80b))
* **web:** pin navrail to viewport, scroll only the content pane ([0e12f59](https://github.com/s3ntin3l8/portfolio-tracker/commit/0e12f5909646f3199f8a7235d01e2e5bd21e997b))
* **web:** portfolio dialog TR section stuck on "Waiting for approval…" ([#155](https://github.com/s3ntin3l8/portfolio-tracker/issues/155)) ([be64bf3](https://github.com/s3ntin3l8/portfolio-tracker/commit/be64bf3c77e3b241f5b4d8f8608bdc5ac8097884))
* **web:** preserve tax-saving figure and stop mislabeling multi-currency dividends ([acf4a8d](https://github.com/s3ntin3l8/portfolio-tracker/commit/acf4a8d25d708b48a79636c630f04805c8a0fc42))
* **web:** reconcile TR pairing via status poll instead of a fragile long-poll ([#117](https://github.com/s3ntin3l8/portfolio-tracker/issues/117)) ([2c4d3e0](https://github.com/s3ntin3l8/portfolio-tracker/commit/2c4d3e09c83518d7c1ac7e14cd6152cffcab33e6))
* **web:** rename middleware.ts → proxy.ts for Next 16, document dev flake ([#190](https://github.com/s3ntin3l8/portfolio-tracker/issues/190)) ([55e5215](https://github.com/s3ntin3l8/portfolio-tracker/commit/55e52153c7eda3d9e7cbd41d0b6db73f3dea0d2f))
* **web:** render ShellNavItem icons as elements, not component refs ([c20372f](https://github.com/s3ntin3l8/portfolio-tracker/commit/c20372f24bc83f2571c7f252893a95e9594a5df9))
* **web:** self-heal failed OAuth callback instead of dead-end 500 ([#383](https://github.com/s3ntin3l8/portfolio-tracker/issues/383)) ([d5045c2](https://github.com/s3ntin3l8/portfolio-tracker/commit/d5045c275a6d8420701dac626687fe30fd512476))
* **web:** show a spinner on import Confirm/Discard while the write is in flight ([#122](https://github.com/s3ntin3l8/portfolio-tracker/issues/122)) ([d215714](https://github.com/s3ntin3l8/portfolio-tracker/commit/d21571416a8764b46d323d57f75f5a2d838a4543))
* **web:** show draft rows' real net amount in the transactions table ([#372](https://github.com/s3ntin3l8/portfolio-tracker/issues/372)) ([e901a82](https://github.com/s3ntin3l8/portfolio-tracker/commit/e901a827fd1e545040768e1ae2af1928cd2c6b53))
* **web:** stop disposal-table columns shifting when a lot row expands ([b8e2d49](https://github.com/s3ntin3l8/portfolio-tracker/commit/b8e2d49212ff93fad91ef04eff193332761178cd))
* **web:** suppress date hydration mismatch on import history, doc next-themes warning ([#191](https://github.com/s3ntin3l8/portfolio-tracker/issues/191)) ([4cb8c9e](https://github.com/s3ntin3l8/portfolio-tracker/commit/4cb8c9e4bfde705749f3a22047cd7731d495f49e))


### Performance Improvements

* **api:** batch document-naming + N+1 reads; extract pure naming logic ([#360](https://github.com/s3ntin3l8/portfolio-tracker/issues/360)) ([ec710aa](https://github.com/s3ntin3l8/portfolio-tracker/commit/ec710aac62ff53133a553f5c0437b180040479ed))
* **api:** seed test PGlite instances from a pre-migrated template ([66de8bc](https://github.com/s3ntin3l8/portfolio-tracker/commit/66de8bcd201af2bc63119aab06be21e4fbbb38c1))
* **api:** seed test PGlite instances from a pre-migrated template ([8c028da](https://github.com/s3ntin3l8/portfolio-tracker/commit/8c028da589ba9778e320554b1a4cccd9d3dcda51))
* **web,api:** dedup RSC data fetches, parallelize per-portfolio loops, cache valuations ([#444](https://github.com/s3ntin3l8/portfolio-tracker/issues/444)) ([50d50cb](https://github.com/s3ntin3l8/portfolio-tracker/commit/50d50cb92050b8cdf718b74d9953ab9d3f1f0768))

## [0.1.1](https://github.com/s3ntin3l8/node-backend-template/compare/node-backend-template-v0.1.0...node-backend-template-v0.1.1) (2026-06-10)


### Features

* add app factory, plugins, services, routes, and tests ([711e62e](https://github.com/s3ntin3l8/node-backend-template/commit/711e62e1a59c5337f4c0f5466152d402c9852390))
* add Drizzle schema, client, seed, and migration config ([fc4563e](https://github.com/s3ntin3l8/node-backend-template/commit/fc4563ed0179973a59256e55b2274188ab3505e1))
* **db:** wire database and encryption with example users route ([6daf0c1](https://github.com/s3ntin3l8/node-backend-template/commit/6daf0c1c5d8c4a43be90bfa49d9e1951b971b541))
* **security:** add helmet, rate-limit, and env-driven CORS ([105d6d2](https://github.com/s3ntin3l8/node-backend-template/commit/105d6d2151d340deb6ac70c77979a8c8c9c5d3d6))


### Bug Fixes

* **ci:** add permissions blocks so CodeQL/Release Please run ([5a5e285](https://github.com/s3ntin3l8/node-backend-template/commit/5a5e285355596ee23c843d8b4760d99a7045d725))
* **docker:** repair build stage and harden the image ([0495f08](https://github.com/s3ntin3l8/node-backend-template/commit/0495f08327dc56ec416f4105d825ef8e97173561))
* **docker:** retry npm installs on transient network errors ([516a8c8](https://github.com/s3ntin3l8/node-backend-template/commit/516a8c828922b8804f1d543acfe0e650ff111a14))
* **server:** shut down gracefully on SIGINT/SIGTERM ([fe3fce4](https://github.com/s3ntin3l8/node-backend-template/commit/fe3fce487a16cdd0eb7bd24a09d89a184e7d7795))
* switch env plugin to JSON Schema, fix tsconfig for build, remove unused zod deps ([fd885a1](https://github.com/s3ntin3l8/node-backend-template/commit/fd885a1f2d225a1ef0ecfec3f00bb1084162dda5))
