"""Transfer and reclassification tests for tr_export (split from test_tr_export.py)."""

import asyncio

import tr_export as tx
from tr_export_fakes import (
    DIV_DETAIL,
    DIV_CORRECTION_DETAIL,
    DIV_CORRECTION_ORIGINAL_DETAIL,
    FakeFeedTr,
)


class TestReclassification:
    """The 'Dividend correction' detection + resolution used to split a reclassification
    event into an original-portion (backdated) and correction-delta booking — see
    mapper.ts's buildReclassificationSplit, which consumes these normalized fields."""

    def test_parse_doc_date_sortkey_orders_chronologically_not_lexically(self):
        jan = tx._parse_doc_date_sortkey("15.01.2025")
        feb = tx._parse_doc_date_sortkey("14.02.2025")
        nov = tx._parse_doc_date_sortkey("30.11.2025")
        jan_2026 = tx._parse_doc_date_sortkey("28.01.2026")
        assert jan < feb  # chronological, even though "15..." > "14..." lexically
        assert nov < jan_2026  # chronological, even though "30..." > "28..." lexically

    def test_parse_doc_date_sortkey_none_for_unparseable(self):
        assert tx._parse_doc_date_sortkey("not-a-date") is None
        assert tx._parse_doc_date_sortkey(None) is None
        assert tx._parse_doc_date_sortkey("") is None

    def test_is_reclassification_correction_true_for_banner_plus_subtitle(self):
        ev = {
            "status": "EXECUTED",
            "subtitle": "Bardividende korrigiert",
            "details": DIV_CORRECTION_DETAIL,
        }
        assert tx._is_reclassification_correction(ev) is True

    def test_is_reclassification_correction_true_for_english_subtitle(self):
        ev = {
            "status": "EXECUTED",
            "subtitle": "Cash dividend corrected",
            "details": DIV_CORRECTION_DETAIL,
        }
        assert tx._is_reclassification_correction(ev) is True

    def test_is_reclassification_correction_false_without_banner(self):
        # Structural signal absent (no banner section at all) — an ordinary dividend must
        # never be mistaken for a reclassification even with a coincidentally similar
        # subtitle.
        ev = {
            "status": "EXECUTED",
            "subtitle": "Bardividende korrigiert",
            "details": DIV_DETAIL,
        }
        assert tx._is_reclassification_correction(ev) is False

    def test_is_reclassification_correction_false_wrong_subtitle(self):
        ev = {"status": "EXECUTED", "subtitle": "Bardividende", "details": DIV_CORRECTION_DETAIL}
        assert tx._is_reclassification_correction(ev) is False

    def test_is_reclassification_correction_false_when_not_executed(self):
        ev = {
            "status": "CANCELED",
            "subtitle": "Bardividende korrigiert",
            "details": DIV_CORRECTION_DETAIL,
        }
        assert tx._is_reclassification_correction(ev) is False

    def test_extract_correction_components(self):
        original, correction = tx._extract_correction_components(DIV_CORRECTION_DETAIL)
        assert original == 8.27
        assert correction == 0.49

    def test_extract_correction_components_absent_on_ordinary_dividend(self):
        assert tx._extract_correction_components(DIV_DETAIL) == (None, None)

    def test_extract_original_dividend_id(self):
        assert (
            tx._extract_original_dividend_id(DIV_CORRECTION_DETAIL)
            == "7a4d4516-0291-33b8-8f92-19d09d242d90"
        )

    def test_extract_original_dividend_id_rejects_non_uuid_payload(self):
        # A row titled "Original dividend" whose payload isn't UUID-shaped is not trusted
        # as a real event reference (defensive against a future TR shape change).
        details = {"sections": [{"type": "table", "data": [
            {"title": "Original dividend", "detail": {
                "text": "8,27 €", "action": {"payload": "not-a-uuid"}}},
        ]}]}
        assert tx._extract_original_dividend_id(details) is None

    def test_extract_original_dividend_id_none_when_absent(self):
        assert tx._extract_original_dividend_id(DIV_DETAIL) is None

    def test_extract_reclassification_resolves_true_date(self):
        correction_ev = {
            "id": "corr-evt",
            "status": "EXECUTED",
            "subtitle": "Bardividende korrigiert",
            "details": DIV_CORRECTION_DETAIL,
        }
        original_ev = {
            "id": "7a4d4516-0291-33b8-8f92-19d09d242d90",
            "status": "CANCELED",
            "details": DIV_CORRECTION_ORIGINAL_DETAIL,
        }
        events_by_id = {original_ev["id"]: original_ev}
        assert tx._extract_reclassification(correction_ev, events_by_id) == {
            "trueDistributionDate": "15.01.2025",
            "originalAmount": 8.27,
            "correctionAmount": 0.49,
            "dateResolutionFailed": None,
        }

    def test_extract_reclassification_picks_earliest_date_regardless_of_array_order(self):
        # Same two documents as DIV_CORRECTION_ORIGINAL_DETAIL but in the OPPOSITE array
        # order (true date first, reissue second). If the resolution logic picked
        # array-index-0 (the bug this fix replaces) it would now wrongly return the
        # reissue date instead of the true one — proving the fix keys off the parsed date,
        # not position.
        original_ev = {
            "id": "7a4d4516-0291-33b8-8f92-19d09d242d90",
            "status": "CANCELED",
            "details": {"sections": [{"type": "documents", "data": [
                {"id": "orig-doc-1", "postboxType": "CA_INCOME_INVOICE", "detail": "15.01.2025"},
                {"id": "reissue-doc", "postboxType": "CA_INCOME_INVOICE", "detail": "27.03.2026"},
            ]}]},
        }
        correction_ev = {
            "id": "corr-evt",
            "status": "EXECUTED",
            "subtitle": "Bardividende korrigiert",
            "details": DIV_CORRECTION_DETAIL,
        }
        out = tx._extract_reclassification(correction_ev, {original_ev["id"]: original_ev})
        assert out["trueDistributionDate"] == "15.01.2025"
        assert out["dateResolutionFailed"] is None

    def test_extract_reclassification_string_sort_would_get_this_wrong(self):
        # A regression guard for the specific trap noted in review: naive string comparison
        # of "DD.MM.YYYY" gets Jan-vs-Feb backwards ("15.01.2025" < "14.02.2025" lexically,
        # but Jan 15 is chronologically BEFORE Feb 14 — so string-min would coincidentally
        # still pick the right one here). Use a pair where string order and chronological
        # order actually disagree: "05.12.2025" (Dec 5) vs "28.01.2026" (Jan 28) — as
        # strings "05.12.2025" < "28.01.2026", but Jan 28 2026 is chronologically AFTER
        # Dec 5 2025, so the true earliest date is "05.12.2025" either way here; the real
        # trap is the reverse pairing below where string order picks the LATER date.
        original_ev = {
            "id": "7a4d4516-0291-33b8-8f92-19d09d242d90",
            "status": "CANCELED",
            "details": {"sections": [{"type": "documents", "data": [
                # String-min of these two would pick "28.01.2026" ('2' < '3' at the tens-
                # of-day digit is irrelevant here — compare day-first: "28.01.2026" vs
                # "30.11.2025": lexically "28..." < "30..." even though Nov 30 2025 is
                # chronologically BEFORE Jan 28 2026.
                {"id": "reissue-doc", "postboxType": "CA_INCOME_INVOICE", "detail": "28.01.2026"},
                {"id": "orig-doc-1", "postboxType": "CA_INCOME_INVOICE", "detail": "30.11.2025"},
            ]}]},
        }
        correction_ev = {
            "id": "corr-evt",
            "status": "EXECUTED",
            "subtitle": "Bardividende korrigiert",
            "details": DIV_CORRECTION_DETAIL,
        }
        out = tx._extract_reclassification(correction_ev, {original_ev["id"]: original_ev})
        # Chronologically earliest is 30.11.2025; a plain string min() would wrongly
        # return 28.01.2026 ("2" < "3" as the first character).
        assert out["trueDistributionDate"] == "30.11.2025"

    def test_extract_reclassification_ignores_unparseable_document_dates(self):
        # A malformed/unexpected date string among the documents must be skipped, not
        # crash the comparison or get silently treated as "earliest".
        original_ev = {
            "id": "7a4d4516-0291-33b8-8f92-19d09d242d90",
            "status": "CANCELED",
            "details": {"sections": [{"type": "documents", "data": [
                {"id": "bad-doc", "postboxType": "CA_INCOME_INVOICE", "detail": "not-a-date"},
                {"id": "orig-doc-1", "postboxType": "CA_INCOME_INVOICE", "detail": "15.01.2025"},
            ]}]},
        }
        correction_ev = {
            "id": "corr-evt",
            "status": "EXECUTED",
            "subtitle": "Bardividende korrigiert",
            "details": DIV_CORRECTION_DETAIL,
        }
        out = tx._extract_reclassification(correction_ev, {original_ev["id"]: original_ev})
        assert out["trueDistributionDate"] == "15.01.2025"
        assert out["dateResolutionFailed"] is None

    def test_extract_reclassification_none_for_ordinary_dividend(self):
        ev = {"id": "x", "status": "EXECUTED", "subtitle": "Bardividende", "details": DIV_DETAIL}
        assert tx._extract_reclassification(ev, {}) is None

    def test_extract_reclassification_flags_failure_when_original_not_collected(self):
        # The referenced original isn't in this account's collected event set at all (e.g.
        # older than what the paginated feed returned) — must not silently guess a date.
        correction_ev = {
            "id": "corr-evt",
            "status": "EXECUTED",
            "subtitle": "Bardividende korrigiert",
            "details": DIV_CORRECTION_DETAIL,
        }
        out = tx._extract_reclassification(correction_ev, {})
        assert out == {
            "trueDistributionDate": None,
            "originalAmount": 8.27,
            "correctionAmount": 0.49,
            "dateResolutionFailed": True,
        }

    def test_extract_reclassification_flags_failure_when_original_has_no_document_date(self):
        correction_ev = {
            "id": "corr-evt",
            "status": "EXECUTED",
            "subtitle": "Bardividende korrigiert",
            "details": DIV_CORRECTION_DETAIL,
        }
        original_ev = {
            "id": "7a4d4516-0291-33b8-8f92-19d09d242d90",
            "status": "CANCELED",
            "details": {"sections": []},
        }
        out = tx._extract_reclassification(correction_ev, {original_ev["id"]: original_ev})
        assert out["dateResolutionFailed"] is True
        assert out["trueDistributionDate"] is None
        # Amount components still come from the correction event's own detail regardless
        # of whether the date resolved — the caller's fallback needs the full total either
        # way (see mapper.ts's dateResolutionFailed handling).
        assert out["originalAmount"] == 8.27
        assert out["correctionAmount"] == 0.49

    def test_extract_reclassification_follows_correction_of_correction_chain(self):
        # corr-evt references mid-evt (itself unresolved — no document date — but has its
        # own "Original dividend" reference), which references true-orig-evt (the real
        # original, carrying the true date). Resolution must follow the full chain.
        # (Ids must be UUID-shaped — _extract_original_dividend_id rejects anything else.)
        true_orig_id = "11111111-1111-1111-1111-111111111111"
        mid_detail = {
            "sections": [{"type": "table", "data": [
                {"title": "Original dividend", "detail": {
                    "text": "8,27 €",
                    "action": {"payload": true_orig_id},
                }},
            ]}],
        }
        true_orig_detail = {
            "sections": [{"type": "documents", "data": [
                {"id": "d1", "postboxType": "CA_INCOME_INVOICE", "detail": "15.06.2024"},
            ]}],
        }
        correction_ev = {
            "id": "corr-evt",
            "status": "EXECUTED",
            "subtitle": "Bardividende korrigiert",
            "details": DIV_CORRECTION_DETAIL,  # references 7a4d4516... (= "mid-evt" here)
        }
        mid_ev = {
            "id": "7a4d4516-0291-33b8-8f92-19d09d242d90",
            "status": "CANCELED",
            "details": mid_detail,
        }
        true_orig_ev = {"id": true_orig_id, "status": "CANCELED", "details": true_orig_detail}
        events_by_id = {mid_ev["id"]: mid_ev, true_orig_ev["id"]: true_orig_ev}
        out = tx._extract_reclassification(correction_ev, events_by_id)
        assert out["trueDistributionDate"] == "15.06.2024"
        assert out["dateResolutionFailed"] is None

    def test_extract_reclassification_recursion_capped(self):
        # A pathological self-referencing chain must terminate, not loop forever.
        loop_id = "22222222-2222-2222-2222-222222222222"
        loop_detail = {
            "sections": [{"type": "table", "data": [
                {"title": "Original dividend", "detail": {
                    "text": "1,00 €", "action": {"payload": loop_id}}},
            ]}],
        }
        correction_ev = {
            "id": "corr-evt",
            "status": "EXECUTED",
            "subtitle": "Bardividende korrigiert",
            "details": DIV_CORRECTION_DETAIL,
        }
        loop_ev = {
            "id": "7a4d4516-0291-33b8-8f92-19d09d242d90",
            "status": "CANCELED",
            "details": loop_detail,  # references a DIFFERENT id (below) which loops back
        }
        loop_ev_2 = {
            "id": loop_id,
            "status": "CANCELED",
            "details": {"sections": [{"type": "table", "data": [
                {"title": "Original dividend", "detail": {
                    "text": "1,00 €",
                    "action": {"payload": "7a4d4516-0291-33b8-8f92-19d09d242d90"},
                }},
            ]}]},
        }
        events_by_id = {loop_ev["id"]: loop_ev, loop_ev_2["id"]: loop_ev_2}
        out = tx._extract_reclassification(correction_ev, events_by_id)
        assert out["dateResolutionFailed"] is True
        assert out["trueDistributionDate"] is None


class TestTransfers:
    def test_transfer_event_type_recognition(self):
        assert tx._transfer_event_type({"eventType": "TRANSFER_OUT"}) == "TRANSFER_OUT"
        # #359's incoming-transfer type normalises to TRANSFER_IN.
        assert tx._transfer_event_type({"eventType": "SSP_SECURITIES_TRANSFER_INCOMING"}) == "TRANSFER_IN"
        # eventType-less subtitle form (the shape TR actually serves on the activity log).
        assert tx._transfer_event_type({"eventType": None, "subtitle": "Aktien erhalten"}) == "TRANSFER_IN"
        assert tx._transfer_event_type({"eventType": None, "subtitle": "Aktien übertragen"}) == "TRANSFER_OUT"
        # The form TR actually serves: ACCOUNT_TRANSFER_{INCOMING,OUTGOING} + "Wertpapiertransfer"
        # (eventType also used for cash transfers, so only the subtitle marks a securities one).
        assert tx._transfer_event_type(
            {"eventType": "ACCOUNT_TRANSFER_INCOMING", "subtitle": "Wertpapiertransfer"}
        ) == "TRANSFER_IN"
        assert tx._transfer_event_type(
            {"eventType": "ACCOUNT_TRANSFER_OUTGOING", "subtitle": "Wertpapiertransfer"}
        ) == "TRANSFER_OUT"
        # A *cash* ACCOUNT_TRANSFER_INCOMING (other subtitle) is NOT a securities transfer.
        assert tx._transfer_event_type(
            {"eventType": "ACCOUNT_TRANSFER_INCOMING", "subtitle": "Fertig"}
        ) is None
        # Non-transfers are not matched.
        assert tx._transfer_event_type({"eventType": None, "subtitle": "Zinsen"}) is None
        assert tx._transfer_event_type({"eventType": "ORDER_EXECUTED"}) is None
        # In-kind crypto transfers: an unambiguous, already-explicit eventType (no subtitle
        # disambiguation needed, unlike the securities-transfer forms above).
        assert tx._transfer_event_type({"eventType": "CRYPTO_TRANSACTION_INCOMING"}) == "TRANSFER_IN"
        assert tx._transfer_event_type({"eventType": "CRYPTO_TRANSACTION_OUTGOING"}) == "TRANSFER_OUT"

    def test_crypto_transfer_qty_and_ticker_parses_subtitle(self):
        # Checked against the POST-MERGE eventType (TRANSFER_IN/TRANSFER_OUT) — by the time
        # _normalize runs, _collect_transactions has already overwritten the raw
        # CRYPTO_TRANSACTION_INCOMING/_OUTGOING type with the synthetic transfer type.
        event = {"eventType": "TRANSFER_IN", "subtitle": "0.026242 BTC"}
        assert tx._crypto_transfer_qty_and_ticker(event) == (0.026242, "BTC")
        assert tx._crypto_transfer_qty_and_ticker({"eventType": "TRANSFER_OUT", "subtitle": "1.5 ETH"}) == (1.5, "ETH")
        # A securities transfer's subtitle never matches "<number> <letters>" → no match.
        assert tx._crypto_transfer_qty_and_ticker(
            {"eventType": "TRANSFER_IN", "subtitle": "Aktien erhalten"}
        ) is None
        # Not a transfer at all → no match, even with a similarly-shaped subtitle.
        assert tx._crypto_transfer_qty_and_ticker({"eventType": "ORDER_EXECUTED", "subtitle": "0.5 BTC"}) is None
        # Malformed/missing subtitle → no match (never guesses).
        assert tx._crypto_transfer_qty_and_ticker(
            {"eventType": "TRANSFER_IN", "subtitle": "Some notification"}
        ) is None
        assert tx._crypto_transfer_qty_and_ticker({"eventType": "TRANSFER_IN"}) is None

    def test_crypto_isin_by_ticker_derived_from_own_crypto_trades(self):
        # Real crypto trades carry a resolvable isin (via icon) + a known display title —
        # cross-reference those to build ticker->isin, without hardcoding TR's ISIN digits.
        events = [
            {"icon": "logos/XF000BTC0017/v2", "title": "Bitcoin"},
            {"icon": "logos/XF000ETH0019/v2", "title": "Ethereum"},
            {"icon": "logos/DE0007236101/v2", "title": "Siemens"},  # non-crypto, ignored
            {"icon": "logos/bank_traderepublic/v2", "title": "Incoming crypto transaction"},  # no isin
        ]
        by_ticker = tx._crypto_isin_by_ticker(events)
        assert by_ticker == {"BTC": "XF000BTC0017", "ETH": "XF000ETH0019"}

    def test_extract_status_from_detail_header(self):
        executed = {"sections": [{"type": "header", "data": {"status": "executed"}}]}
        canceled = {"sections": [{"type": "header", "data": {"status": "canceled"}}]}
        assert tx._extract_status(executed) == "EXECUTED"
        assert tx._extract_status(canceled) == "CANCELED"
        assert tx._extract_status({"sections": []}) is None
        assert tx._extract_status(None) is None

    def test_collect_transactions_merges_only_transfers_from_activity_log(self):
        feeds = {
            "timelineTransactions": [{"items": [{"id": "t1", "eventType": "ORDER_EXECUTED"}]}],
            "timelineActivityLog": [
                {"items": [
                    {"id": "tr1", "eventType": None, "subtitle": "Aktien erhalten", "title": "BAT"},
                    {"id": "tr2", "eventType": "SSP_SECURITIES_TRANSFER_INCOMING"},
                    {"id": "tr3", "eventType": "ACCOUNT_TRANSFER_INCOMING", "subtitle": "Wertpapiertransfer"},
                    {"id": "noise", "eventType": None, "subtitle": "Some notification"},
                    {"id": "cash", "eventType": "ACCOUNT_TRANSFER_INCOMING", "subtitle": "Fertig"},
                    {"id": "t1", "eventType": None, "subtitle": "Aktien erhalten"},  # dup id
                ]},
            ],
        }
        tr = FakeFeedTr(feeds=feeds)
        out = asyncio.run(tx._collect_transactions(tr))
        by_id = {e["id"]: e for e in out}
        # Transfers merged with a synthesised eventType the mapper understands.
        assert by_id["tr1"]["eventType"] == "TRANSFER_IN"
        assert by_id["tr2"]["eventType"] == "TRANSFER_IN"
        # The real TR form (ACCOUNT_TRANSFER_INCOMING + Wertpapiertransfer) is merged too.
        assert by_id["tr3"]["eventType"] == "TRANSFER_IN"
        # Non-transfer activity-log noise + a *cash* ACCOUNT_TRANSFER_INCOMING are NOT merged.
        assert "noise" not in by_id
        assert "cash" not in by_id
        # A dup id keeps the richer transactions-feed copy (activity-log copy ignored).
        assert by_id["t1"]["eventType"] == "ORDER_EXECUTED"

    def test_collect_transactions_merges_crypto_transfers(self):
        # Crypto transfers live on the activity-log feed too (like securities transfers),
        # identified by their own unambiguous eventType (#PR — closes the position_gap for
        # in-kind crypto deposits, e.g. an external-wallet transfer TR never emits a trade
        # event for).
        feeds = {
            "timelineTransactions": [{"items": [{"id": "t1", "eventType": "ORDER_EXECUTED"}]}],
            "timelineActivityLog": [
                {"items": [
                    {
                        "id": "crypto1",
                        "eventType": "CRYPTO_TRANSACTION_INCOMING",
                        "subtitle": "0.026242 BTC",
                        "title": "Incoming crypto transaction",
                    },
                ]},
            ],
        }
        tr = FakeFeedTr(feeds=feeds)
        out = asyncio.run(tx._collect_transactions(tr))
        by_id = {e["id"]: e for e in out}
        assert by_id["crypto1"]["eventType"] == "TRANSFER_IN"
        assert by_id["crypto1"]["subtitle"] == "0.026242 BTC"

    def test_is_report_event(self):
        assert tx._is_report_event({"eventType": "TAX_YEAR_END_REPORT"}) is True
        assert tx._is_report_event({"eventType": "TAX_YEAR_END_REPORT_CREATED"}) is True
        assert tx._is_report_event({"eventType": "YEAR_END_TAX_REPORT"}) is True
        assert tx._is_report_event({"eventType": None, "title": "Jährlicher Steuerreport"}) is True
        # Case-insensitive title match (legacy events carry no eventType at all).
        assert tx._is_report_event({"eventType": None, "title": "JÄHRLICHER STEUERREPORT"}) is True
        # Real observed shape (validated live): a year suffix — must be a prefix match, not
        # exact equality, or every real title would silently fail to match.
        assert tx._is_report_event({"eventType": None, "title": "Jährlicher Steuerbericht 2021"}) is True
        assert tx._is_report_event({"eventType": "ORDER_EXECUTED", "title": "Kauforder"}) is False
        assert tx._is_report_event({"eventType": None, "title": None}) is False
        assert tx._is_report_event({}) is False

    def test_collect_transactions_merges_report_events_from_activity_log(self):
        # Report events (e.g. the annual tax report) may live on the activity-log feed
        # instead of timelineTransactions — merged verbatim (eventType/title untouched,
        # unlike a transfer's synthesised override) so the Node mapper's
        # extractReportDocuments can match them regardless of which feed TR actually
        # serves them on (see _collect_transactions' doc comment).
        feeds = {
            "timelineTransactions": [{"items": [{"id": "t1", "eventType": "ORDER_EXECUTED"}]}],
            "timelineActivityLog": [
                # Real observed shape (validated live against a captured account).
                {"items": [
                    {"id": "rep1", "eventType": "YEAR_END_TAX_REPORT", "title": "Jährlicher Steuerbericht 2021"},
                    {"id": "rep2", "eventType": None, "title": "Jährlicher Steuerreport"},  # legacy, title-only
                    {"id": "noise", "eventType": None, "subtitle": "Some notification"},
                ]},
            ],
        }
        tr = FakeFeedTr(feeds=feeds)
        out = asyncio.run(tx._collect_transactions(tr))
        by_id = {e["id"]: e for e in out}
        assert by_id["rep1"]["eventType"] == "YEAR_END_TAX_REPORT"  # unchanged, unlike a transfer
        assert by_id["rep2"]["title"] == "Jährlicher Steuerreport"
        assert "noise" not in by_id

    def test_normalize_crypto_transfer_resolves_isin_and_shares_from_subtitle(self):
        # Unlike a securities transfer, a crypto transfer carries NEITHER an isin (icon is
        # just the generic TR logo, not ISIN-shaped) NOR a shares row in its detail — only
        # the "<qty> <TICKER>" subtitle. The ISIN is resolved by cross-referencing this
        # account's own crypto trades (passed in via crypto_isin_by_ticker), never guessed.
        event = {
            "id": "crypto1",
            "timestamp": "2025-12-11T16:56:34.866+0000",
            "eventType": "TRANSFER_IN",  # synthesised by _collect_transactions
            "title": "Incoming crypto transaction",
            "icon": "logos/bank_traderepublic/v2",
            "subtitle": "0.026242 BTC",
            "details": None,
        }
        out = tx._normalize(event, {}, {"BTC": "XF000BTC0017", "ETH": "XF000ETH0019"})
        assert out["eventType"] == "TRANSFER_IN"
        assert out["isin"] == "XF000BTC0017"
        assert out["shares"] == 0.026242
        assert out["amount"] == 0  # no top-level amount field at all → cash-neutral

    def test_normalize_crypto_transfer_with_unresolvable_ticker_leaves_isin_unset(self):
        # A coin transferred in that was never separately traded on this account can't be
        # resolved — leave isin unset so the Node mapper surfaces a "without an ISIN"
        # attention gap instead of a wrong guess.
        event = {
            "id": "crypto2",
            "eventType": "TRANSFER_IN",
            "title": "Incoming crypto transaction",
            "icon": "logos/bank_traderepublic/v2",
            "subtitle": "1.5 SOL",
            "details": None,
        }
        out = tx._normalize(event, {}, {"BTC": "XF000BTC0017"})
        assert out["isin"] is None
        assert out["shares"] == 1.5

    def test_normalize_transfer_extracts_isin_shares_status_and_is_cash_neutral(self):
        # Shaped to the real transfer_in payload: ISIN in `icon`, shares in the "Aktien" row,
        # status in the header; no top-level amount → cash-neutral.
        event = {
            "id": "c511",
            "timestamp": "2024-06-14T16:40:07.424+0000",
            "eventType": "TRANSFER_IN",  # synthesised by _collect_transactions
            "title": "British American Tobacco",
            "icon": "logos/GB0002875804/v2",
            "details": {
                "sections": [
                    {"type": "header", "title": "Du hast Aktien erhalten", "data": {"status": "executed"}},
                    {"type": "table", "title": "Übersicht", "data": [
                        {"title": "Aktien", "detail": {"text": "1.0"}},
                    ]},
                ],
            },
        }
        out = tx._normalize(event, {})
        assert out["eventType"] == "TRANSFER_IN"
        assert out["isin"] == "GB0002875804"
        assert out["shares"] == 1.0
        assert out["status"] == "EXECUTED"
        assert out["amount"] == 0  # cash-neutral

    def test_is_crypto_bonus_detection(self):
        # A crypto "1% bonus" buy: synthetic crypto ISIN + a "1% Bonus" marker in the detail.
        bonus = {
            "icon": "logos/XF000BTC0017/v2",
            "details": {"sections": [{"type": "table", "data": [{"title": "1% Bonus"}]}]},
        }
        # An ordinary crypto trade carries "1%" (e.g. a fee/quote) but never "Bonus".
        normal = {
            "icon": "logos/XF000BTC0017/v2",
            "details": {"sections": [{"type": "table", "data": [{"title": "1%"}]}]},
        }
        # A non-crypto (stock) trade is never a crypto bonus, even if "Bonus" appears.
        stock = {
            "icon": "logos/DE0007236101/v2",
            "details": {"sections": [{"data": [{"title": "1% Bonus"}]}]},
        }
        assert tx._is_crypto_bonus(bonus) is True
        assert tx._is_crypto_bonus(normal) is False
        assert tx._is_crypto_bonus(stock) is False
        # And it surfaces as kind on the normalized event.
        assert tx._normalize(bonus, {})["kind"] == "crypto_bonus"
        assert tx._normalize(normal, {})["kind"] is None

    def test_is_crypto_bonus_real_nested_structure(self):
        # Faithful to the LIVE event (verified 2026-06): the ISIN is only in a NESTED detail
        # icon asset (no top-level `icon`), the bonus is flagged by a bronze one-percent badge
        # plus a "1% Bonus" row and a "Du hast … € … erhalten" header. A naive fixture that
        # puts the ISIN elsewhere silently fails — so pin the real shape here.
        real_bonus = {
            "id": "x",
            "eventType": "TRADING_TRADE_EXECUTED",
            "title": "Bitcoin",
            "amount": {"value": -20.11},
            "details": {
                "sections": [
                    {
                        "type": "header",
                        "title": "Du hast 20,11 € erhalten",
                        "data": {
                            "icon": {
                                "asset": "logos/XF000BTC0017/v2",
                                "badge": {"asset": "logos/timeline_one_percent_bronze/v2"},
                            }
                        },
                    },
                    {
                        "type": "table",
                        "title": "Übersicht",
                        "data": [
                            {"title": "1% Bonus", "detail": {"text": "Ausgeführt"}},
                            {"title": "Gebühr", "detail": {"text": "Kostenlos"}},
                        ],
                    },
                ]
            },
        }
        assert tx._extract_isin(real_bonus) == "XF000BTC0017"
        assert tx._is_crypto_bonus(real_bonus) is True
        assert tx._normalize(real_bonus, {})["kind"] == "crypto_bonus"

        # Locale-independence: even with English text, the bronze one-percent badge alone
        # is enough to recognise the reward buy.
        english = {
            "details": {
                "sections": [
                    {
                        "type": "header",
                        "title": "You received €20.11",
                        "data": {
                            "icon": {
                                "asset": "logos/XF000ETH0019/v2",
                                "badge": {"asset": "logos/timeline_one_percent_bronze/v2"},
                            }
                        },
                    }
                ]
            }
        }
        assert tx._is_crypto_bonus(english) is True

        # An ordinary crypto buy (no badge, no bonus row) stays a normal buy.
        ordinary = {
            "details": {
                "sections": [
                    {
                        "type": "header",
                        "data": {"icon": {"asset": "logos/XF000ETH0019/v2"}},
                    },
                    {"type": "table", "data": [{"title": "Gebühr", "detail": {"text": "1,00 €"}}]},
                ]
            }
        }
        assert tx._is_crypto_bonus(ordinary) is False

    def test_normalize_reads_cancelled_status_from_header(self):
        event = {
            "id": "x",
            "eventType": "TRANSFER_OUT",
            "details": {"sections": [{"type": "header", "data": {"status": "canceled"}}]},
        }
        # A cancelled transfer carries no top-level status — must come from the header so the
        # Node mapper skips it (and un-imports it if a prior sync confirmed it).
        assert tx._normalize(event, {})["status"] == "CANCELED"
