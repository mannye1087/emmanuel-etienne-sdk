/**
 * Demonstration of the SDK against the live API.
 *
 * Run with:
 *   LOTR_API_KEY=your-key npm run demo
 *
 * Get a free key at https://the-one-api.dev/sign-up
 */

import {
  gt,
  gte,
  LotrClient,
  matches,
  NotFoundError,
  RateLimitError,
} from "../src/index.js";

const apiKey = process.env.LOTR_API_KEY;
if (!apiKey) {
  console.error("Set LOTR_API_KEY first — get a free key at https://the-one-api.dev/sign-up");
  process.exit(1);
}

const client = new LotrClient({ apiKey });

function heading(title: string) {
  console.log(`\n=== ${title} ===`);
}

try {
  heading("All movies, shortest first");
  // Sorted client-side: the API currently answers HTTP 500 to any `sort`
  // on /movie and /quote (see "Known upstream API issues" in the README).
  const movies = await client.movies.list();
  const byRuntime = [...movies.items].sort(
    (a, b) => a.runtimeInMinutes - b.runtimeInMinutes,
  );
  for (const movie of byRuntime) {
    console.log(`  ${movie.runtimeInMinutes} min — ${movie.name}`);
  }

  heading("Filtering: Oscar-winning epics (wins > 0, runtime >= 160 min)");
  const epics = await client.movies.list({
    filter: { academyAwardWins: gt(0), runtimeInMinutes: gte(160) },
  });
  for (const movie of epics.items) {
    console.log(`  ${movie.name} — ${movie.academyAwardWins} Academy Awards`);
  }

  heading('Regex filtering: movies matching /king/i');
  const kings = await client.movies.list({ filter: { name: matches(/king/i) } });
  console.log(`  ${kings.items.map((m) => m.name).join(", ")}`);

  heading("A single movie by id, then its quotes");
  const returnOfTheKing = kings.items[0]!;
  const movie = await client.movies.get(returnOfTheKing._id);
  const quotes = await client.movies.quotes(movie._id, { limit: 3 });
  console.log(`  ${movie.name} has ${quotes.total} recorded quotes. First ${quotes.items.length}:`);
  for (const quote of quotes.items) {
    console.log(`    "${quote.dialog}"`);
  }

  heading("Paginated quotes (page 2, 5 per page)");
  const page2 = await client.quotes.list({ limit: 5, page: 2 });
  console.log(`  page ${page2.page}/${page2.pages}, ${page2.total} quotes total`);
  for (const quote of page2.items) {
    console.log(`    "${quote.dialog}"`);
  }

  heading("Auto-pagination: stream quotes lazily, stop after 8 'precious' lines");
  let found = 0;
  for await (const quote of client.quotes.all({ filter: { dialog: /precious/i }, limit: 100 })) {
    console.log(`    "${quote.dialog}"`);
    if (++found >= 8) break; // stops fetching further pages
  }

  heading("Error handling: a well-formed id that matches nothing");
  try {
    await client.movies.get("5cd95395de30eff6ebccde00");
  } catch (error) {
    if (error instanceof NotFoundError) {
      console.log(`  Caught NotFoundError as expected: ${error.message}`);
    } else {
      throw error;
    }
  }

  console.log("\nDone — the one SDK to rule them all.");
} catch (error) {
  if (error instanceof RateLimitError) {
    console.error(
      `Rate limited by the API (100 requests / 10 min). Try again in ${error.retryAfterSeconds ?? "a few"} seconds.`,
    );
    process.exit(1);
  }
  throw error;
}
