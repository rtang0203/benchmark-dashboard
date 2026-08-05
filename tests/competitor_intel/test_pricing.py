import hashlib
import json
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

import pytest

from competitor_intel.pricing import (
    MAX_BODY_BYTES,
    OfferingCandidate,
    PageDocument,
    _needs_render,
    canonical_url,
    catalog_name_maps,
    crawl_competitor,
    crawl_is_fresh,
    discover_urls,
    extract_candidates,
    fetch_page,
    keyword_target_name,
    normalize_classification_text,
    normalize_text,
    read_all_pricing_rows,
    unique_observations,
    validate_candidate,
    validate_keyword_rules,
)

FIXTURES = Path(__file__).parent / "fixtures" / "pricing"


def fixture_document(filename: str, *, url: str = "https://example.com/pricing") -> PageDocument:
    html = (FIXTURES / filename).read_text()
    return PageDocument(url, url, "Example", html, " ".join(extract_candidates.__module__ and []), hashlib.sha256(html.encode()).hexdigest(), 200, "http")


def candidates(filename: str):
    return extract_candidates(fixture_document(filename))


def test_static_menu_extracts_fixed_from_range_and_units():
    observed = candidates("static-menu.html")
    assert [(item.display_name, item.price_type, item.amount_min, item.amount_max, item.price_unit) for item in observed] == [
        ("Botox/Dysport", "fixed", Decimal("12"), None, "unit"),
        ("Microneedling", "from", Decimal("299"), None, "session"),
        ("IPL Photofacial", "range", Decimal("250"), Decimal("450"), "session"),
    ]


def test_membership_and_multi_session_package_are_exact():
    observed = candidates("membership-package.html")
    assert [(item.offering_type, item.price_unit, item.package_quantity) for item in observed] == [
        ("membership", "month", None),
        ("package", "package", 3),
    ]


def test_offer_dates_and_crossed_out_current_price_are_preserved():
    observed = candidates("offer.html")
    assert observed[0].valid_through == date(2026, 8, 31)
    assert observed[1].amount_min == Decimal("299")
    assert observed[1].original_amount == Decimal("399")
    assert observed[1].price_display == "now $299"


def test_json_ld_offer_is_extracted():
    html = '''<script type="application/ld+json">{"@type":"Product","name":"Chemical Peel","offers":{"@type":"Offer","price":"199","priceCurrency":"USD"}}</script>'''
    doc = PageDocument("https://example.com", "https://example.com", None, html, "", "x", 200, "http")
    found = extract_candidates(doc)
    assert [(item.display_name, item.amount_min, item.currency) for item in found] == [("Chemical Peel", Decimal("199"), "USD")]




def test_duplicate_observations_share_a_single_crawl_fingerprint():
    first = validate_candidate(candidate(), "competitor", "Chicago, IL")
    duplicate = validate_candidate(candidate(), "competitor", "Chicago, IL")
    distinct = validate_candidate(candidate(display_name="Xeomin", evidence_text="Xeomin - $12 per unit"), "competitor", "Chicago, IL")
    seen: set[str] = set()

    assert unique_observations([first, duplicate, distinct], seen) == [first, distinct]
    assert unique_observations([first], seen) == []
def candidate(**changes):
    base = dict(offering_type="service", display_name="Botox/Dysport", qualifier=None, price_type="fixed", amount_min=Decimal("12"), amount_max=None, currency="USD", price_unit="unit", package_quantity=None, original_amount=None, valid_from=None, valid_through=None, price_display="$12", evidence_text="Botox/Dysport - $12 per unit", source_url="https://example.com/pricing")
    base.update(changes)
    return OfferingCandidate(**base)


def test_validated_price_publishes_only_with_source_evidence():
    validated = validate_candidate(candidate(), "competitor", "Chicago, IL")
    assert validated.publication_status == "published"
    assert validated.review_reason is None


@pytest.mark.parametrize(("changes", "reason"), [
    ({"price_display": "$13"}, "amount_not_in_evidence"),
    ({"display_name": "Xeomin"}, "name_not_in_evidence"),
    ({"currency": None}, "unknown_currency"),
    ({"price_type": "range", "amount_max": None}, "ambiguous_price_semantics"),
])
def test_invalid_evidence_stays_pending_with_exact_reason(changes, reason):
    validated = validate_candidate(candidate(**changes), "competitor", None)
    assert (validated.publication_status, validated.review_reason) == ("pending", reason)


def test_priceless_service_requires_catalog_mapping():
    availability = candidate(price_type="none", amount_min=None, currency=None, price_unit=None, price_display=None, evidence_text="Botox/Dysport available")
    pending = validate_candidate(availability, "competitor", "Chicago, IL")
    published = validate_candidate(availability, "competitor", "Chicago, IL", {normalize_text("Botox/Dysport"): "catalog"})
    assert pending.review_reason == "service_mapping_needed"
    assert (published.publication_status, published.service_catalog_id) == ("published", "catalog")


def test_unbranded_booking_candidate_remains_pending():
    validated = validate_candidate(candidate(source_url="https://booksy.com/example"), "competitor", "Chicago, IL", booking_branded=False)
    assert validated.review_reason == "unverified_booking_brand"


def test_url_discovery_caps_depth_one_and_strips_tracking():
    html = "".join(f'<a href="/services/{i}?utm_source=x">Pricing {i}</a>' for i in range(20))
    home = PageDocument("https://example.com", "https://example.com", None, html, "", "x", 200, "http")
    urls = discover_urls(home)
    assert len(urls) == 12
    assert all("utm_" not in url for url in urls)
    assert canonical_url("https://x.test/a#b?ignored") == "https://x.test/a"


def test_sparse_high_signal_page_selects_browser_fallback():
    sparse = PageDocument("https://example.com/pricing", "https://example.com/pricing", None, '<div id="root"></div>', "", "x", 200, "http")
    assert _needs_render(sparse)


class FakeResponse:
    def __init__(self, status=200, content_type="text/html", chunks=(b"<html>ok</html>",)):
        self.status_code = status
        self.headers = {"content-type": content_type}
        self.encoding = "utf-8"
        self.url = "https://example.com/final"
        self._chunks = chunks
        self.ok = status < 400
        self.text = "User-agent: *\nAllow: /"

    def iter_content(self, chunk_size):
        return iter(self._chunks)


class FakeSession:
    def __init__(self, response):
        self.response = response

    def get(self, url, **kwargs):
        return FakeResponse() if url.endswith("robots.txt") else self.response


@pytest.mark.parametrize(("response", "error"), [
    (FakeResponse(content_type="application/pdf"), "non_html"),
    (FakeResponse(chunks=(b"x" * (MAX_BODY_BYTES + 1),)), "oversized_body"),
    (FakeResponse(status=503), "http_503"),
])
def test_fetch_rejects_non_html_oversized_and_http_errors(response, error):
    with pytest.raises(RuntimeError, match=error):
        fetch_page("https://example.com/pricing", FakeSession(response))


def test_fetch_honors_robots_denial(monkeypatch):
    monkeypatch.setattr("competitor_intel.pricing._request_allowed", lambda url, session: False)
    with pytest.raises(RuntimeError, match="robots_denied"):
        fetch_page("https://example.com/pricing", FakeSession(FakeResponse()))



class FakeCrawlRunQuery:
    def __init__(self, rows):
        self.rows = rows

    def table(self, name):
        assert name == "competitor_crawl_runs"
        return self

    def select(self, columns):
        assert columns == "status, completed_at"
        return self

    def eq(self, column, value):
        assert (column, value) == ("competitor_id", "competitor")
        return self

    def order(self, column, desc):
        assert (column, desc) == ("created_at", True)
        return self

    def limit(self, value):
        assert value == 1
        return self

    def execute(self):
        return SimpleNamespace(data=self.rows)


@pytest.mark.parametrize(("status", "expected"), [
    ("complete", True),
    ("partial", False),
    ("failed", False),
    ("processing", False),
    (None, False),
])
def test_only_latest_complete_crawl_is_fresh(status, expected):
    completed_at = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    rows = [] if status is None else [{"status": status, "completed_at": completed_at}]
    assert crawl_is_fresh(FakeCrawlRunQuery(rows), "competitor") is expected


CLASSIFICATION_FIXTURES = Path(__file__).parent / "fixtures" / "market-intel-classification.json"
RULES_PATH = Path(__file__).parents[2] / "lib" / "marketIntelClassificationRules.json"


def classification_cases():
    return json.loads(CLASSIFICATION_FIXTURES.read_text())


def active_catalog_rows():
    targets = sorted({rule["target"] for rule in json.loads(RULES_PATH.read_text())})
    return [
        {"id": f"catalog-{index}", "name": target, "active": True}
        for index, target in enumerate(targets)
    ]


def test_shared_keyword_classification_matrix_matches_and_validates_candidates():
    _, keyword_catalog = catalog_name_maps(active_catalog_rows())
    target_ids = {
        row["name"]: row["id"]
        for row in active_catalog_rows()
    }
    for case in classification_cases():
        assert keyword_target_name(case["name"]) == case["expectedTarget"]
        observed = validate_candidate(
            candidate(
                display_name=case["name"],
                evidence_text=f"{case['name']} - $12",
            ),
            "competitor",
            "Chicago, IL",
            keyword_catalog_names=keyword_catalog,
        )
        expected_id = target_ids.get(case["expectedTarget"])
        assert observed.service_catalog_id == expected_id


@pytest.mark.parametrize("rules", [
    {},
    [{"target": "Facial", "required": ["facial"], "excluded": [], "extra": True}],
    [{"target": " ", "required": ["facial"], "excluded": []}],
    [{"target": "Facial", "required": [], "excluded": []}],
    [{"target": "Facial", "required": [" Facial "], "excluded": []}],
    [
        {"target": "Facial", "required": ["facial", "spa"], "excluded": []},
        {"target": "Facial", "required": ["spa", "facial"], "excluded": []},
    ],
])
def test_malformed_keyword_rules_are_rejected(rules):
    with pytest.raises(ValueError):
        validate_keyword_rules(rules)


@pytest.mark.parametrize("mutation", ["missing", "inactive", "duplicate"])
def test_catalog_rule_targets_must_be_unique_and_active(mutation):
    rows = active_catalog_rows()
    facial = next(row for row in rows if row["name"] == "Facial")
    if mutation == "missing":
        rows.remove(facial)
    elif mutation == "inactive":
        facial["active"] = False
    else:
        rows.append({**facial, "id": "duplicate-facial"})
    with pytest.raises(
        RuntimeError,
        match="Market classification target is missing from active service catalog: Facial",
    ):
        catalog_name_maps(rows)


def test_candidate_mapping_precedence_is_alias_then_exact_then_keyword():
    aliases = {normalize_text("HydraFacial"): "alias-id"}
    exact = {normalize_text("HydraFacial"): "exact-id"}
    keyword = {normalize_classification_text("HydraFacial"): "keyword-id"}
    exact_name = candidate(display_name="HydraFacial", evidence_text="HydraFacial - $12")
    branded_name = candidate(display_name="Deluxe HydraFacial", evidence_text="Deluxe HydraFacial - $12")

    assert validate_candidate(
        exact_name, "competitor", "Chicago, IL", aliases, exact, True, keyword
    ).service_catalog_id == "alias-id"
    assert validate_candidate(
        exact_name, "competitor", "Chicago, IL", {}, exact, True, keyword
    ).service_catalog_id == "exact-id"
    assert validate_candidate(
        branded_name, "competitor", "Chicago, IL", {}, exact, True, keyword
    ).service_catalog_id == "keyword-id"


def test_keyword_mapping_preserves_review_reasons_authored_fields_and_priceless_publication():
    keyword = {normalize_classification_text("HydraFacial"): "hydrafacial-id"}
    invalid = candidate(display_name="Deluxe HydraFacial", evidence_text="Different service - $12")
    invalid_values = invalid.__dict__.copy()
    observed_invalid = validate_candidate(
        invalid, "competitor", "Chicago, IL", keyword_catalog_names=keyword
    )
    assert (observed_invalid.review_reason, observed_invalid.service_catalog_id) == (
        "name_not_in_evidence",
        "hydrafacial-id",
    )
    assert observed_invalid.candidate.__dict__ == invalid_values

    priceless = candidate(
        display_name="Deluxe HydraFacial",
        price_type="none",
        amount_min=None,
        currency=None,
        price_unit=None,
        price_display=None,
        evidence_text="Deluxe HydraFacial available",
    )
    observed_priceless = validate_candidate(
        priceless, "competitor", "Chicago, IL", keyword_catalog_names=keyword
    )
    assert (
        observed_priceless.publication_status,
        observed_priceless.review_reason,
        observed_priceless.service_catalog_id,
    ) == ("published", None, "hydrafacial-id")


def test_non_service_candidate_never_receives_keyword_service_id():
    keyword = {normalize_classification_text("HydraFacial"): "hydrafacial-id"}
    membership = candidate(
        offering_type="membership",
        display_name="Deluxe HydraFacial",
        evidence_text="Deluxe HydraFacial - $12",
    )
    assert validate_candidate(
        membership, "competitor", "Chicago, IL", keyword_catalog_names=keyword
    ).service_catalog_id is None


def test_pricing_reader_fetches_every_deterministic_page():
    source = [{"id": index} for index in range(1205)]
    ranges = []

    def fetch_page(start, end):
        ranges.append((start, end))
        return SimpleNamespace(data=source[start:end + 1], error=None)

    assert read_all_pricing_rows(fetch_page) == source
    assert ranges == [(0, 499), (500, 999), (1000, 1499)]


def test_pricing_reader_propagates_page_errors():
    error = RuntimeError("page failed")
    with pytest.raises(RuntimeError, match="page failed"):
        read_all_pricing_rows(lambda _start, _end: SimpleNamespace(data=None, error=error))


class FakePreflightQuery:
    def __init__(self, owner, table_name):
        self.owner = owner
        self.table_name = table_name

    def select(self, _columns):
        return self

    def order(self, _column):
        return self

    def range(self, _start, _end):
        return self

    def eq(self, _column, _value):
        return self

    def insert(self, _values):
        self.owner.run_inserted = True
        return self

    def execute(self):
        return SimpleNamespace(data=[], error=None)


class FakePreflightSupabase:
    def __init__(self):
        self.run_inserted = False

    def table(self, name):
        return FakePreflightQuery(self, name)


def test_catalog_preflight_failure_creates_no_crawl_run():
    supabase = FakePreflightSupabase()
    competitor = {
        "id": "competitor",
        "name": "Example",
        "website": "https://example.com",
        "place_id": "place",
    }
    with pytest.raises(RuntimeError, match="Market classification target is missing"):
        crawl_competitor(supabase, competitor, force=True, mock_documents={})
    assert supabase.run_inserted is False