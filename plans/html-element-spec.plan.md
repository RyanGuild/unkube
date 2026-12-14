---
name: HTML element TypeScript spec
overview: Formalize the dream-cluster custom elements as a typed HTML DSL with JSX IntrinsicElements, attribute maps, nesting rules, and a typecheckable package so editors get hints and CI can validate.
todos:
  - id: types
    content: "Author AttributeMaps + HTMLElementTagNameMap + JSX.IntrinsicElements for all unkube-* tags (composer-2.5)"
    status: completed
  - id: nesting
    content: Document and encode allowed parent/child nesting (cluster → ns → namespaced; cluster-scoped at root)
    status: completed
  - id: validate
    content: Add typecheck script and a typed example mirroring dream-cluster.html
    status: completed
  - id: review
    content: Put spec + example in Library docs for user review before scaffolding the runtime
    status: completed
status_note: "Done + short/long tag aliases (same CustomElement class). typecheck passes. Library + ~/unkube mirrored."
---

# HTML element TypeScript spec

Source of truth for markup: `/cursor/stores/self/docs/dream-cluster.html`.
Deliverable: typed element contract under `/cursor/stores/self/spec/` and prose at `/cursor/stores/self/docs/html-elements-spec.md`.
