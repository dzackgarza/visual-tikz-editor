import { toolPressStories, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  toolPressStories(["Shapes", "Text", "Fill"]);
});
