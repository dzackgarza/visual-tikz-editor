# #27 pull request blocked

The implementation, tests and specification updates for #27 are complete on
`itree/27` at `bf59619`.

Opening the pull request from this workflow fails at the GitHub API:

```
403 GitHub Actions is not permitted to create or approve pull requests.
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
