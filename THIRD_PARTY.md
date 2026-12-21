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
