import { toolPressStories, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  toolPressStories(["Lasso", "Pen", "Eraser"]);
});
