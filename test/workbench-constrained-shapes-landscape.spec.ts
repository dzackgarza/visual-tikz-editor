import { constrainedShapeStories } from "./constrained-shapes-story";
import { BEHAVIOUR_VIEWPORTS } from "./tablet";
import { useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  this.timeout(240_000);
  useWorkbench();

  constrainedShapeStories(BEHAVIOUR_VIEWPORTS.filter((tablet) => tablet.name === "landscape"));
});
