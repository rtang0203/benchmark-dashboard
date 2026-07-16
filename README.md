This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Competitor Market Intel worker

This repository owns global competitor discovery, website pricing crawling,
evidence archives, and Market Intel persistence. The worker is an
operator-triggered Python command; Next.js development and builds do not run it.

```bash
python3 -m venv venv
venv/bin/pip3 install -r requirements.txt
venv/bin/python3 -m playwright install chromium

# Crawl every tenant primary-location metro.
venv/bin/python3 scripts/competitor-scrape.py --force

# Seed and crawl explicit global markets.
venv/bin/python3 scripts/competitor-scrape.py --metro "Chicago, IL" --force
venv/bin/python3 scripts/competitor-scrape.py --metro "Chicago, IL" --metro "Milwaukee, WI" --force
```

`--mock` is restricted to a local Supabase URL and cannot write fixtures to the
shared remote project. Use `npm run market-intel-check` for remote-safe
integration coverage. See
`docs/COMPETITOR_INTEL_WORKER_RELOCATION_SPEC.md` for the ownership and cutover
contract.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
