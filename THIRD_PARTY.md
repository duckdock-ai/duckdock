# Work of other authors

DuckDock's own licence does not change the licence of anything listed here.

- **Dependencies** are installed from the package registry and are not part of this repository. Each
  keeps the licence its authors gave it; the manifests (`package.json` in `server`, `web` and `cli`)
  name them.
- **Icons of other services** in `web/public/service-icons/` belong to their owners. Their sources and
  terms are in `web/public/service-icons/ATTRIBUTION.md`.
- **Copied code.** Code copied from another project is added here with its source and its licence
  notice before it is merged (`CONTRIBUTING.md`).
- **Model data.** `server/src/agents/modelCatalog.json` is a trimmed copy of the model catalog of
  [models.dev](https://models.dev) (windows, output limits and reasoning controls), made by
  `scripts/model-catalog.ts`. models.dev is under the MIT licence, Copyright (c) 2025 models.dev.

## Release pipeline adapted from Hermes Agent

`.github/workflows/release.yml`, `.github/workflows/canary.yml`, `scripts/release.ts` and
`scripts/release-rules.ts` adapt the release pipeline of [Hermes Agent](https://github.com/NousResearch/hermes-agent)
(`.github/workflows/stable-release.yml`, `.github/workflows/canary-release.yml`, `scripts/release.py`,
`scripts/releases/lanes.py` and `scripts/releases/stable.py`): annotated claim tags admitted on the default
branch, lanes that switch jobs, the acceptance and publication gates, the canary that is cut at most once a day,
resumes an unpublished one and is pruned. It is used under this licence:

```text
MIT License

Copyright (c) 2025 Nous Research

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
