from __future__ import annotations

from bs4 import BeautifulSoup

USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"

BOOKING_SIGNATURES = {
    "vagaro": ["vagaro.com"],
    "mindbody": ["mindbodyonline.com", "mindbody.io"],
    "boulevard": ["joinblvd.com", "blvd.com", "boulevard.com"],
    "square": ["square.site", "squareup.com/appointments"],
    "acuity": ["acuityscheduling.com"],
    "calendly": ["calendly.com"],
    "glossgenius": ["glossgenius.com"],
    "zenoti": ["zenoti.com"],
    "booksy": ["booksy.com"],
    "fresha": ["fresha.com"],
    "jane": ["janeapp.com"],
    "mangomint": ["mangomint.com"],
    "aesthetic_record": ["aestheticrecord.com"],
    "pabau": ["pabau.com"],
    "setmore": ["setmore.com"],
}


def detect_booking_platform(html: str, soup: BeautifulSoup) -> tuple[int, str | None]:
    html_lower = html.lower()
    for platform, signatures in BOOKING_SIGNATURES.items():
        if any(signature in html_lower for signature in signatures):
            return 1, platform
    for link in soup.find_all("a", href=True):
        href = link["href"].lower()
        for platform, signatures in BOOKING_SIGNATURES.items():
            if any(signature in href for signature in signatures):
                return 1, platform
        link_text = link.get_text().lower()
        if any(word in href for word in ("book", "schedul", "appointment")) or any(word in link_text for word in ("book", "schedule")):
            return 1, "other"
    for element in soup.find_all(["button", "input"]):
        text = (element.get("value", "") + " " + element.get_text()).lower()
        if any(word in text for word in ("book", "schedule")):
            return 1, "other"
    return 0, None
