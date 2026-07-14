# PageSpeed Batch Test

A Next.js dashboard that sends several PageSpeed Insights v5 requests in parallel, then reports the median, 75th percentile, range, and variation across the successful Lighthouse runs. It also separates the 28-day Chrome UX Report field snapshot from the repeated lab tests.

## Setup

1. Install and run the app:

   ```powershell
   npm install
   npm run dev
   ```

2. Open <http://localhost:3000>, paste or drop a public URL, choose 1–10 runs and a device profile, then start the batch.

No API key is required for light, infrequent use. Google recommends a key for frequent automated queries. If anonymous requests begin hitting quota limits, copy `.env.example` to `.env.local`, add `PAGESPEED_API_KEY`, and restart the server. Google's official setup guide is at <https://developers.google.com/speed/docs/insights/v5/get-started>.

## How it works

- `POST /api/analyze` validates the URL and keeps the Google API key on the server.
- Every independent run starts together through `Promise.all()`.
- A failed individual request does not discard successful runs.
- The UI emphasizes the median and p75 instead of presenting one volatile run as truth.
- Requests are capped at 10 per batch and time out after 120 seconds each.

Parallel PSI runs are useful for measuring run-to-run variance in Google's controlled Lighthouse environment. They do not reproduce every real device or network. The CrUX panel is the better view of real-user experience when Google has enough traffic data for the tested page or origin.

## Commands

```powershell
npm run dev
npm run lint
npm run typecheck
npm run build
```
