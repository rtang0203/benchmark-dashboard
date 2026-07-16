from __future__ import annotations

from bs4 import BeautifulSoup


def find_social_links(html: str, soup: BeautifulSoup) -> tuple[str | None, str | None]:
    """Return the first non-sharing Instagram and Facebook links on a page."""
    instagram_url = None
    facebook_url = None
    for link in soup.find_all("a", href=True):
        href = link["href"]
        lowered = href.lower()
        if "instagram.com" in lowered and not instagram_url:
            instagram_url = href
        elif ("facebook.com" in lowered or "facebook.co" in lowered) and not facebook_url and "sharer" not in lowered:
            facebook_url = href
    return instagram_url, facebook_url
