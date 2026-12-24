import { configure } from "@testing-library/dom";

// The first test to open a dialog waits for its chunk, and here a chunk is
// compiled when it is asked for: seconds on a busy machine, for the largest
// ones. A query that finds what it looks for still returns at once.
configure({ asyncUtilTimeout: 10_000 });
