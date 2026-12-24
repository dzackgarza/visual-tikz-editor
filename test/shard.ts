import type { Suite } from "mocha";

/**
 * With QC_TEST_SHARD=INDEX/COUNT, keep every COUNT-th test of the loaded files, so that COUNT CI jobs
 * run each test once. Mocha divides neither files nor tests. It skips the hooks of a suite that is
 * left without tests.
 */
export const mochaHooks = {
  beforeAll(this: Mocha.Context) {
    const [index = 1, count = 1] = (process.env.QC_TEST_SHARD ?? "1/1").split("/").map(Number);
    let position = 0;
    const keep = (suite: Suite): void => {
      suite.tests = suite.tests.filter(() => position++ % count === index - 1);
      suite.suites.forEach(keep);
    };
    keep(this.test!.parent!);
  },
};
