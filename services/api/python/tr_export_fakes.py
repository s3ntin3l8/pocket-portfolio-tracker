"""Shared fakes and payload fixtures for the tr_export tests."""

import asyncio


class _ErrorPayload:
    """Sentinel that makes FakeTr.recv() raise an exception for a specific subscription."""
    def __init__(self, sub_id: str):
        self.sub_id = sub_id


class FakeTr:
    """Minimal TR WebSocket stub for _attach_details tests.

    Works entirely without a live websocket or pytr installation.  Responses are
    delivered via an asyncio.Queue; call enqueue_response()/enqueue_error() *after*
    all subscriptions have been registered (use the event returned by expect_count()).
    """

    def __init__(self):
        self._next_sub_id = 0
        self._sub_to_event: dict = {}
        self._queue: asyncio.Queue = asyncio.Queue()
        self._ready: "asyncio.Event | None" = None
        self._ready_at: int = 0

    def expect_count(self, n: int) -> "asyncio.Event":
        """Return an asyncio.Event that fires once n subscriptions have been registered."""
        self._ready_at = n
        self._ready = asyncio.Event()
        return self._ready

    async def timeline_detail_v2(self, event_id: str) -> str:
        sub_id = str(self._next_sub_id)
        self._next_sub_id += 1
        self._sub_to_event[sub_id] = event_id
        if self._ready is not None and len(self._sub_to_event) == self._ready_at:
            self._ready.set()
        return sub_id

    async def unsubscribe(self, sub_id: str) -> None:  # noqa: ARG002
        pass

    async def recv(self) -> tuple:
        item = await self._queue.get()
        if isinstance(item, _ErrorPayload):
            # Mimics pytr.TradeRepublicError: first arg is the subscription_id string.
            raise Exception(item.sub_id, "simulated subscription error")
        sub_id, payload = item
        return sub_id, {"type": "timelineDetailV2"}, payload

    def enqueue_response(self, sub_id: str, payload: dict) -> None:
        self._queue.put_nowait((sub_id, payload))

    def enqueue_error(self, sub_id: str) -> None:
        self._queue.put_nowait(_ErrorPayload(sub_id))


# A foreign (USD) dividend: per-share payout, FX rate, withheld tax.
DIV_DETAIL = {
    "sections": [
        {"type": "table", "title": "Geschäft", "data": [
            {"title": "Dividende je Aktie", "detail": {"text": "0,25 $"}},
            {"title": "Anteile", "detail": {"text": "9,826228"}},
            {"title": "Wechselkurs", "detail": {"text": "1 $ 0,84492 €"}},
            {"title": "Steuern", "detail": {"text": "-0,37 €"}},
            {"title": "Gesamt", "detail": {"text": "1,71 €"}},
        ]},
    ],
}


# A TR "Dividend correction" event — same-day cancel+reissue restating a prior period's
# distribution (observed live for Realty Income, March 2026: a year-later REIT 1099-DIV
# recharacterization). Shape verbatim from a real captured payload: a `type: "banner"`
# section (present ONLY on this event shape, never an ordinary dividend) plus a table row
# titled "Original dividend" whose `action.payload` references the canceled original event.
DIV_CORRECTION_DETAIL = {
    "sections": [
        {"type": "header", "data": {"status": "executed"}},
        {
            "type": "banner",
            "title": "Learn more about tax reclassification",
            "description": (
                "This is not a new dividend payment but a tax reclassification of a "
                "prior distribution"
            ),
        },
        {"type": "table", "title": "Overview", "data": [
            {"title": "Status", "detail": {"text": "Executed", "type": "status"}},
            {"title": "Event", "detail": {"text": "Dividend correction"}},
        ]},
        {"type": "table", "title": "Transaction", "data": [
            {"title": "Original dividend", "detail": {
                "text": "8,27 €",
                "action": {"type": "timelineDetail", "payload": "7a4d4516-0291-33b8-8f92-19d09d242d90"},
            }},
            {"title": "Correction", "detail": {"text": "0,49 €"}},
            {"title": "Total", "detail": {"text": "8,76 €"}},
        ]},
    ],
}


# The canceled original the correction above references: status CANCELED. Shape verbatim
# from a real captured payload (confirmed live across all 12 Realty Income correction
# events, March 2026): its "Dokumente" section carries TWO documents — a reissue TR
# generates at cancellation time (dated the SAME day as the correction, always listed
# FIRST) and the original distribution's own document (the true date, here 15.01.2025,
# always listed SECOND). Taking the array's first entry silently picks the reissue date —
# the same day as the correction, zero backdating benefit; the true date must be resolved
# by earliest-date, not array position (see _parse_doc_date_sortkey).
DIV_CORRECTION_ORIGINAL_DETAIL = {
    "sections": [
        {"type": "header", "data": {"status": "canceled"}},
        {"type": "table", "title": "Übersicht", "data": [
            {"title": "Status", "detail": {"text": "Storniert", "type": "status"}},
        ]},
        {"type": "documents", "data": [
            {"id": "reissue-doc", "postboxType": "CA_INCOME_INVOICE", "detail": "27.03.2026"},
            {"id": "orig-doc-1", "postboxType": "CA_INCOME_INVOICE", "detail": "15.01.2025"},
        ]},
    ],
}


class FakeFeedTr:
    """Stub for the feed-paging + subscription helpers (no websocket / pytr needed).

    `feeds` maps a subscription type to an ordered list of page responses; a page with a
    `cursors.after` value triggers another fetch, a page without one ends the feed. `snapshots`
    maps a one-shot subscription type (e.g. compactPortfolioByType) to its single response.
    Each feed/snapshot call enqueues a `(sub_id, {"type": ...}, response)` tuple that recv()
    then returns FIFO — exactly what `_await_subscription` consumes.
    """

    def __init__(self, feeds=None, snapshots=None):
        self._feeds = feeds or {}
        self._snapshots = snapshots or {}
        self._queue: list = []
        self._next = 0
        self._cursor: dict = {}

    def _enqueue(self, sub_type, response):
        sub_id = str(self._next)
        self._next += 1
        self._queue.append((sub_id, {"type": sub_type}, response))

    async def _page(self, sub_type):
        idx = self._cursor.get(sub_type, 0)
        pages = self._feeds.get(sub_type, [])
        self._cursor[sub_type] = idx + 1
        self._enqueue(sub_type, pages[idx] if idx < len(pages) else {"items": []})

    async def timeline_transactions(self, after=None):  # noqa: ARG002
        await self._page("timelineTransactions")

    async def timeline_activity_log(self, after=None):  # noqa: ARG002
        await self._page("timelineActivityLog")

    async def timeline(self, after=None):  # noqa: ARG002
        await self._page("timeline")

    async def compact_portfolio(self):
        self._enqueue("compactPortfolioByType", self._snapshots.get("compactPortfolioByType", {}))

    async def recv(self):
        return self._queue.pop(0)

    async def unsubscribe(self, sub_id):  # noqa: ARG002
        pass

    async def _get_ws(self):
        class _WS:
            async def close(self):
                pass

        return _WS()


class _Resp:
    def __init__(self, status_code):
        self.status_code = status_code


class _HttpErr(Exception):
    def __init__(self, status_code):
        super().__init__(f"{status_code} error")
        self.response = _Resp(status_code)


class _TrErr(ValueError):
    def __init__(self, error):
        super().__init__(str(error))
        self.error = error
