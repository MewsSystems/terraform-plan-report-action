# Changelog

## [2.0.0](https://github.com/MewsSystems/terraform-plan-report-action/compare/v1.3.0...v2.0.0) (2026-12-10)


### ⚠ BREAKING CHANGES

* the action no longer reads plan.json (terraform show -json). Each stack directory in plans-dir must now contain meta.json, plan.jsonl (the output of terraform plan -json) and plan.txt (the output of terraform show on the saved plan, absent when the plan failed). A stack that still ships only plan.json is reported as failed, so update the plan job before moving to v2.

### Features

* build the report from the terraform plan -json stream, not terraform show -json ([#30](https://github.com/MewsSystems/terraform-plan-report-action/issues/30)) ([9ef9eb9](https://github.com/MewsSystems/terraform-plan-report-action/commit/9ef9eb923cd5d69c039d6e3f92ae2b7debf144c6))

## [1.3.0](https://github.com/MewsSystems/terraform-plan-report-action/compare/v1.2.2...v1.3.0) (2026-12-08)


### Features

* list in-place change addresses in the data block (CLOUD-3969) ([#31](https://github.com/MewsSystems/terraform-plan-report-action/issues/31)) ([30b1fbf](https://github.com/MewsSystems/terraform-plan-report-action/commit/30b1fbfc946e7a89aa8eda77e021f03b17e733c7))

## [1.2.2](https://github.com/MewsSystems/terraform-plan-report-action/compare/v1.2.1...v1.2.2) (2026-12-01)


### Bug Fixes

* show replaces that delete nothing in a NOTE, not the CAUTION banner (CLOUD-3629) ([#28](https://github.com/MewsSystems/terraform-plan-report-action/issues/28)) ([bf5a21c](https://github.com/MewsSystems/terraform-plan-report-action/commit/bf5a21ce863b29402b5e7dcb757a5680472da72e))

## [1.2.1](https://github.com/MewsSystems/terraform-plan-report-action/compare/v1.2.0...v1.2.1) (2026-11-23)


### Bug Fixes

* count replaces on imported and moved resources (PESD-4846) ([#26](https://github.com/MewsSystems/terraform-plan-report-action/issues/26)) ([7befd63](https://github.com/MewsSystems/terraform-plan-report-action/commit/7befd634ae538fe76442a84f1f36ed206fdaa6f1))

## [1.2.0](https://github.com/MewsSystems/terraform-plan-report-action/compare/v1.1.1...v1.2.0) (2026-11-16)


### Features

* show each plan warning's text in the sticky comment (CLOUD-3231) ([#24](https://github.com/MewsSystems/terraform-plan-report-action/issues/24)) ([26c98ab](https://github.com/MewsSystems/terraform-plan-report-action/commit/26c98abe3155f3650586207b13c3b322a0b81029))

## [1.1.1](https://github.com/MewsSystems/terraform-plan-report-action/compare/v1.1.0...v1.1.1) (2026-10-28)


### Bug Fixes

* **deps:** bump bundled undici to 6.29.1 (CLOUD-2197) ([#22](https://github.com/MewsSystems/terraform-plan-report-action/issues/22)) ([28f80b0](https://github.com/MewsSystems/terraform-plan-report-action/commit/28f80b0468027f9ae55618001b1aa156b3f9b17c))

## [1.1.0](https://github.com/MewsSystems/terraform-plan-report-action/compare/v1.0.1...v1.1.0) (2026-10-07)


### Features

* embed a machine-readable plan payload in the sticky comment (CLOUD-2152) ([#19](https://github.com/MewsSystems/terraform-plan-report-action/issues/19)) ([cb2dc62](https://github.com/MewsSystems/terraform-plan-report-action/commit/cb2dc62681d548c117f42757ccc3c6671c37ddbb))

## [1.0.1](https://github.com/MewsSystems/terraform-plan-report-action/compare/v1.0.0...v1.0.1) (2026-09-16)


### Bug Fixes

* **deps:** bump bundled undici to 6.28.1 and onboard Renovate ([#16](https://github.com/MewsSystems/terraform-plan-report-action/issues/16)) ([c8714cc](https://github.com/MewsSystems/terraform-plan-report-action/commit/c8714cccebadf5ae70366a148512ba70c2632bf1))

## 1.0.0 (2026-07-29)


### Features

* initial release of terraform-plan-report-action ([0af2225](https://github.com/MewsSystems/terraform-plan-report-action/commit/0af22259d85b4fda60ca95b997bd2b58997f21e1))
