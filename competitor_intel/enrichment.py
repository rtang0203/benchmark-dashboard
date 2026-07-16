from __future__ import annotations

from bs4 import BeautifulSoup


def detect_platform(html: str, headers: dict[str, str], url: str) -> str:
    """Return a compact website-builder classification for operator diagnostics."""
    html_lower = html.lower()
    url_lower = url.lower()
    if "linktr.ee" in url_lower:
        return "linktree"
    if "facebook.com" in url_lower:
        return "facebook"
    if any(marker in html_lower for marker in ("wix.com", "wixpress", "wix-code", "_wix")):
        return "wix"
    if any(marker in html_lower for marker in ("squarespace.com", "static1.squarespace.com", "squarespace-headers")):
        return "squarespace"
    if any(marker in html_lower for marker in ("wp-content", "wp-includes", "wp-json")):
        return "wordpress"
    if any(marker in html_lower for marker in ("shopify.com", "cdn.shopify.com")):
        return "shopify"
    return "custom"


def is_mobile_friendly_proxy(soup: BeautifulSoup) -> int:
    viewport = soup.find("meta", attrs={"name": "viewport"})
    if viewport:
        content = viewport.get("content", "").lower()
        if "width=device-width" in content or "initial-scale" in content:
            return 1
    return 0
