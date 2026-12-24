import { refinementClearanceStories } from "./refinement-clearance-story";
import { TABLET_VIEWPORTS } from "./tablet";
import { useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  this.timeout(240_000);
  useWorkbench({ domSnapshots: false });

  refinementClearanceStories(TABLET_VIEWPORTS.filter((tablet) => tablet.name === "landscape"));
});
