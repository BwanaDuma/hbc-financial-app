# Ngoliba Finance

A web app for a volunteer treasurer: upload the month's documents, check the numbers, and print a board report each quarter.

The app is public. The data is not: it will live in the nonprofit's own Google Drive. There is also a demo with made-up numbers. The Google client ID is in `src/config.ts`; it is not a secret, and works only from the site's own address. Signing in asks only for the `drive.file` scope, so the app can see only files it created.

## Never commit real data

Real files go in `private/`, which Git ignores. `npm run privacy` checks every commit and the built site. Put names that must never appear in `private/denylist.txt`, one per line, and it will search for those too.

## Working on it

```
npm install
npm run dev      # run locally
npm run check    # tests, build and privacy check
```

Pushing to `main` runs the same checks, then deploys to GitHub Pages. In the repo's Settings, under Pages, the source must be set to GitHub Actions.

Real field reports for testing go in `private/samples/` as text (`AUGUST.txt` and so on), with `TEST-DATA.md` in `private/`. Those tests skip when the files aren't there.

Money is stored as whole US cents and whole Kenya shillings, never decimals.
