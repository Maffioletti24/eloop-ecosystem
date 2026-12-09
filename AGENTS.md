# Architecture rules

- Equipment metal estimates use a versioned, reproducible FutuRaM snapshot; the AI classifies equipment, while server-side arithmetic derives quantities from cited data, to prevent invented composition or citations.
- Equipment estimates are authenticated operator tools, separate from disposal, ELP and certificates; inferred composition is not evidence of recovered metals or regulatory certification.
- AI classification uses the Gateway SDK Responses stream, consumed fully inside an authenticated server function; never retry inference automatically or expose workspace credentials to the browser.
- Leaf content routes own unique metadata using the shared pageMeta helper or equivalent explicit metadata, so sharing describes the actual page rather than inheriting a generic root title.
- Saved metal estimates are immutable audit rows; the server rebuilds quantities and sources from the snapshot, trusting only the classification and input from the browser.
