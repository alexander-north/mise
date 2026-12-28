# x-auth client

Based on `packages/client/src` from [x-auth](https://github.com/alexander-north/x-auth) at commit `c3afb99fad297d8c18de6434e64ee28f48cede55`, licensed under [Apache-2.0](LICENSE).

`index.ts` includes the upstream website identity checks from Git blob `2694c48d65d71663ca7ecd3da0ea11e3aabc169b`. Sign-in and existing sessions require the configured issuer and a valid website subject. The entire `reviewer_` prefix is reserved for delegated access.

When updating from upstream, verify these checks with `tests/xauth.test.ts` before replacing the vendored files and updating the commit above.
