from __future__ import annotations

import argparse

from competitor_intel.worker import run_dashboard_scrape


def main() -> None:
    parser = argparse.ArgumentParser(description="Discover and crawl global competitor Market Intel data.")
    parser.add_argument("--mock", action="store_true", help="Use local-only deterministic fixtures")
    parser.add_argument("--force", action="store_true", help="Bypass discovery and crawl freshness")
    parser.add_argument("--metro", action="append", dest="metros", metavar="CITY_STATE", help="Discover and crawl a specific metro; repeat for multiple metros")
    args = parser.parse_args()
    try:
        run_dashboard_scrape(mock=args.mock, force=args.force, metros=args.metros)
    except ValueError as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
