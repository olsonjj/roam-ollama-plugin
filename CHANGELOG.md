## [Unreleased]

### Fixed

- A failed or partial catalog check no longer hides the last good models, and errors never quote response bodies.
- Transient vault failures are retryable, a missing key asks for a sign-in again, and tagged model variants inherit their family's pricing and output limits.

### Changed

- Live `thinking.values` from `/api/show` are authoritative; the verified reasoning table is the fallback where the field is absent.
- Ollama Cloud provider things on one Pi share one live catalog and one network refresh per freshness window.

## [0.1.0]

### Added

- First version.
