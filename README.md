# route-focus

Check what happens to keyboard focus when a single-page app swaps views.

Focus Audit checks the tab order inside one page. route-focus checks the moment between pages: when a router replaces the view, does focus follow the user to the new content, or is it silently dropped?

```bash
npx route-focus https://your-app.example --routes /pricing,/docs,/blog
```

```
route-focus 0.1.0: https://your-app.example
  ok /pricing -> focus on h1 "Pricing"
  FAIL /docs -> focus on body
       error focus-unmounted: Focus was on an element the view change removed from the page, so the browser dropped it without moving focus anywhere useful.
       warn no-announcement: Nothing told assistive tech the view changed: focus did not move to the new content and the page has no live region.
  routes: 2 · errors: 1 · warnings: 1
```

## What it reports

| Finding | Level | Meaning |
| --- | --- | --- |
| `focus-unmounted` | error | The focused element was removed by the view change, so the browser dropped focus. |
| `focus-dropped` | error | Focus fell back to `<body>`; the next Tab starts from the top of the document. |
| `focus-missing` | error | Nothing had focus after the view changed. |
| `focus-unclear` | warn | Focus stayed on an element from the previous view instead of the new content. |
| `no-announcement` | warn | Focus did not move and the page has no live region, so assistive tech never learns the view changed. |
| `announce-via-focus` | info | Focus moved to the new content; make sure the target has a readable name. |
| `full-page-navigation` | info | The link loaded a new document instead of swapping the view, so focus behaviour is the browser default and nothing is reported. |

Exit code is 1 when any error is found, so it can gate CI.

## Options

- `--routes /a,/b` - routes to walk. Without it, route-focus follows the app's own internal links, up to `--max-routes` (default 8).
- `--json` - print the full result as JSON.
- `--headed` - watch the run in a real browser window.
- `--timeout 15000` - navigation timeout in ms.
- A link that loads a new document is reported as `full-page-navigation` and not judged, so real page loads are not counted as focus bugs.

## GitHub Action

```yaml
- uses: cxi09l/route-focus@v0.1.1
  with:
    url: https://your-app.example
    routes: /pricing,/docs
```

## Requirements

route-focus drives a real browser, so it needs Playwright and a Chromium build:

```bash
npm i -D playwright
npx playwright install chromium
```

Set `CHROME_PATH` to use an existing Chrome instead.

## Limits, stated plainly

- It walks the routes you give it, or the app's own links. Routes behind a login are not reached unless you add them and the app is already signed in.
- It reads the focus target after the view settles; a deliberate delay longer than 400ms may need `--timeout`.
- It judges focus landing, not visual design. A heading with `tabindex="-1"` counts as a good landing even if its text is poor.

## License

MIT
