# #27 pull request blocked

The implementation, tests and specification updates for #27 are complete on
`itree/27` (head `79b3f82` at this writing) and pushed to `origin/itree/27`.

Opening the pull request from this workflow fails at the GitHub API. Both the
GraphQL command and the REST endpoint return the same 403:

```
$ gh pr create --repo dzackgarza/visual-tikz-editor --base main --head itree/27 \
    --title "Dock tools: one press rule and tool options (#27)" \
    --body-file .pr/PR_BODY.md
pull request create failed: GraphQL: GitHub Actions is not permitted to create or approve pull requests (createPullRequest)

$ gh api -X POST repos/dzackgarza/visual-tikz-editor/pulls \
    -f title="Dock tools: one press rule and tool options (#27)" \
    -f head=itree/27 -f base=main -f body="$(cat .pr/PR_BODY.md)"
{"message":"GitHub Actions is not permitted to create or approve pull requests.","status":"403"}
```

The workflow token has `pull-requests: write` and can push the branch, so the
cause is the repository-level *Allow GitHub Actions to create and approve pull
requests* setting. The token has no admin permission, so this session cannot
change it.

## Unblock

Enable **Settings → Actions → General → Workflow permissions → Allow GitHub
Actions to create and approve pull requests**, then either let the next worker
run open the pull request or run:

```bash
gh pr create --repo dzackgarza/visual-tikz-editor --base main --head itree/27 \
  --title "Dock tools: one press rule and tool options (#27)" \
  --body-file .pr/PR_BODY.md
```

To open it by hand, use
<https://github.com/dzackgarza/visual-tikz-editor/compare/main...itree/27?expand=1>
and paste `.pr/PR_BODY.md`.

## Verification on this run

- `gh pr create ...` and `gh api -X POST .../pulls` — both still return the 403 above.
- `bun run typecheck` — passes.
- `bun run build` — passes.
- `npx mocha --no-config --no-package --require tsx --timeout 240000 test/workbench-browser.spec.ts --grep "the first press of (Lasso|Pen|Eraser|Shapes|Text) activates it with no popover"` — 10 passing.
- `... --grep "a long press opens the options of a tool that is not active|with Whole stroke the eraser removes the entire stroke it touches|the Eraser's Active Tool Menu chooses Whole stroke and a size|Simplification in cm and Keep original stroke in the Pen's Active Tool Menu apply|survive a restart and apply to the next stroke"` — 10 passing.

The branch is clean and `origin/itree/27` matches its head. The only unmet goal
condition is the open pull request, which this token cannot create.
