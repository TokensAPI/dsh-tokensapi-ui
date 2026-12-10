# Changelog

This file starts at 0.2.32-rc.1; earlier versions are listed in GitHub Releases.

## [0.2.32-rc.1] - 2026-12-10

### Added
- The sidebar "Tokens Cowork" wordmark shows the product version (e.g. 0.8.0), with the full version in its tooltip; hosts without product version information, such as 0.7.x, show the name only.

### Changed
- Legacy automation migration picks the API the host supports: DSH 0.2.3 uses the new schedule API (targeting the existing session); DSH 0.2.1 is unchanged.

### Fixed
- On DSH 0.2.3 the theme, skills and other plugin channels failed to register early in startup (the skills channel returned 405); they now register once the connection and web server are ready. DSH 0.2.1 is unaffected.
- A long prerelease version squeezed the sidebar wordmark into "Tokens Cowork…"; only the major.minor.patch version is shown beside it.

[0.2.32-rc.1]: https://github.com/TokensAPI/dsh-tokensapi-ui/releases/tag/v0.2.32-rc.1
