# 16 · Same-day receipts from two phones

Audit item #16: two phones importing receipts for the same day made two trips.

## What happened

On one phone, a receipt folds into the day's first trip, so a Publix receipt
and a Walmart receipt from one outing are one trip with two stores. On two
phones, each phone made its own trip for the day before hearing about the
other's (each trip has its own id), and live sync kept both. Trends then saw
two small trips instead of one.

The same receipt imported on both phones at once could also count twice.

## What changes

- When live sync brings in trips, any trip a receipt import made is folded
  into the first trip of its day, the same rule a single phone uses: prices
  fill in on items checked off the list, other lines are added, an identical
  line is not added twice, and the totals and savings are kept per store.
- Every phone works this out the same way from the same trips, so they agree,
  and the folded trip goes back out as an ordinary change.
- Trips finished from the list and past trips entered by hand are never
  folded, so two outings in one day stay two trips.

## Check

- Import a Publix receipt on one phone and a Walmart receipt for the same day
  on the other: Trends shows one trip with both stores and both totals.
