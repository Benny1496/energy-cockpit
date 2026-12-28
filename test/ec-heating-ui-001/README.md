# EC-HEATING-UI-001 – isolated browser prototype
Issue #253. Base: the successful EC-HEATING-CONTRACT-002 commit
9b9810df69e9bccaf8b76f20e068126f38b195fc (98 tests).
Reference: msucimaker3112/energy-cockpit c15295f661acd5fc0870664196f161a72fdedef7,
actual src/common.js, unchanged; SHA-256 verified in CI.

The prototype only lives in test/. It uses WD.themeCss / applyTheme / setLocale /
nf / donut / doAction and the two validated contracts. All data are synthetic fixtures;
no live HA session, actual HA dialog rendering, Recorder calls, service calls, editor
integration, climate control, product card registration or release changes. Sample charts
show only declared same-unit fixture values, not real histories. The single period selector
uses the existing civil-calendar contract. The 3D boiler graphic is the earlier original
heating sketch; other systems are represented by tinted cards for now. Associations are
explicit static schematic labels (not dynamic flow lines), and do not claim measured flow.

One GitHub Actions job, 15 minutes max: verify the exact parent and common.js bytes,
98 unchanged Node contract tests, 10 Chromium scenarios (desktop/mobile, source types,
units and trends, missing/zero, optional groups, native event/keyboard, themes, multiple
cards), six screenshots and identity manifest. No local browser execution. No upstream
PR or production changes. After Jan 3, reassess against the released common UI, discuss
actual 3D layout/lines, editor and integration with Flo.
