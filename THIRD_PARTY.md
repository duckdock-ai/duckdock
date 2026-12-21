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
- **Search measurement corpus.** `server/test/fixtures/search-eval/corpus/docs/specs/oauth-security-bcp.pdf`
  is RFC 9700, "Best Current Practice for OAuth 2.0 Security" (January 2025), reproduced unchanged as
  published by the RFC Editor. Copyright (c) 2025 IETF Trust and the persons identified as the document
  authors; used under the IETF Trust Legal Provisions relating to IETF Documents.
- **The local model engine.** DuckDock downloads [llama.cpp](https://github.com/ggml-org/llama.cpp) release
  builds pinned in `server/src/local/engineLock.json` by `scripts/local-engine-pin.ts` and runs them unchanged;
  the engine's own `LICENSE` stays in its folder. llama.cpp is under the MIT licence, Copyright (c) 2023-2026
  The ggml authors. On Linux the engine gets `libgomp.so.1` from the Ubuntu `libgomp1` package (GPL-3.0 with
  the GCC Runtime Library Exception), on Windows the Microsoft Visual C++ runtime libraries (redistributable
  under the Visual Studio licence terms).
- **Local model catalog.** `server/src/local/catalog.json` names models published on Hugging Face under the
  licences it lists for each; DuckDock downloads them for the person and does not ship them.
- **Project map code.** Parts of `server/src/map/` are adapted from
  [Understand Anything](https://github.com/KnowifyLab/Understand-Anything) (commit 812dfb0): the change
  fingerprints (`fingerprint.ts`), the update classifier (`changeClassifier.ts`), the freshness check
  (`staleness.ts`), the default ignore list (`ignoreFilter.ts`), the graph types (`mapTypes.shared.ts`)
  and the tree-sitter reader with its TypeScript and JavaScript extractor (`syntax/`). They were rewritten
  to DuckDock's rules (functions instead of classes, no comments, named limits, storage in DuckDock's
  database); the algorithms and their numbers are theirs. Used under the MIT licence:

  ```
  MIT License

  Copyright (c) 2026 Yuxiang Lin
  Copyright (c) 2026 Infinite Universe, Inc.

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
