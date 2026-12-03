# CompShop mobile screenshot set

The Playwright screenshots use a 844px viewport height and widths of 360px, 390px and 430px, in both light and dark themes. Each PNG is an individual viewport capture. The `*-matrix.jpg` files arrange those six captures for a quick comparison, and `index.html` links to every screen matrix.

Captured screens include home, Categories index and category detail, listing, brand directory and brand detail, product, cart, checkout, wishlist, compare, account, orders, login, registration, search, admin mobile notice, filter sheet, sort sheet and reviews sheet. The expanded brand card also has its own matrix.

The screenshot pass found no document-level horizontal overflow at the requested widths. Playwright also checked that filter edits remain draft until “Show results” is pressed, and that browser back closes the filter, sort and reviews sheets. Account captures use the local demo account; cart and compare captures contain demo products.

`report.json` contains the per-route viewport and overflow measurements. `index.html` is the visual gallery.

A spacing follow-up adds viewport captures for Home at all three widths and both themes: spacing-home-<width>-<theme>.png. These show the revised top and section rhythm and product cards without the tall empty rail stretch.
