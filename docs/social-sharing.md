# Social sharing previews

Every portfolio record and theme has a canonical `/index/<id>` URL. These routes
render the selected content and page metadata in the initial HTML response.
Navigation writes the canonical path; old root hash links still open their content,
but fragments cannot identify a project to a social crawler.

`lib/portfolio-sharing.ts` owns the metadata and image inventory. Records and themes
inherit their authored titles and descriptions. Supporting routes are listed explicitly.
When adding a public HTML route, add its entry and export `shareMetadata(id)` from
its page, then extend the supporting-route rendered test.

`npm run build:sharing` generates 1200 × 630 PNG cards into `public/sharing/`.
The root URL uses the black stacked `assets/sharing/wordmarque.svg` on white.
Its image URL uses `v=biv-2494`. The page title and description stay in metadata.
The same command renders the PNG favicons and white-backed Apple touch icon
from `public/bradley-b.svg`, which adapts to the browser color scheme.

Products, solutions and interactive demos use `v=biv-2495`. Each image pairs the
stacked wordmarque, a project title and a short description with an existing
public visual. When adding one, set its line breaks and crop in
`scripts/build-sharing-images.ts` and add its URL to `features/features.json`.
The build rejects missing artwork and text that runs into the visual.

Both `npm run dev` and `npm run build` generate them automatically. The bundled
Neue Haas fonts render the text.
The generator runs only in Node during development/build; Workers serve static PNGs.
Generated images are ignored by Git and copied into `dist/client/sharing` by the build.
The sharp type-only import addresses the 0.35 package's missing type export; runtime
resolution uses its normal CommonJS export.

`tests/rendered-routes.test.mjs` checks all authored records and themes plus supporting
pages for canonical URLs, Open Graph, Twitter cards, and generated PNG dimensions.
`PortfolioExperience.test.tsx` covers direct selection and navigation/history.

Deploying remains a separate action. After deployment, inspect the actual public
project URLs in LinkedIn's Post Inspector to refresh cached previews, then retry
adding the touring, reporting, and Dubs links to Featured. Local metadata checks do
not prove LinkedIn has fetched the deployed page or refreshed its cache.

For other pages, the BIV-433 composition uses `scripts/vendor/social-preview.mjs`, vendored unchanged from
music-promo's `tools/social-preview/render.mjs`. Identity, category, headline, and domain
share the BiV layout. Descriptions stay in metadata. Titles cannot shrink below 48px.
The `v=biv-433` image URL distinguishes the new cards from the previous cached images.
