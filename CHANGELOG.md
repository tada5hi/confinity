# Changelog

## [3.2.1](https://github.com/tada5hi/confinity/compare/v3.2.0...v3.2.1) (2026-12-30)


### Bug Fixes

* **deps-dev:** bump minimatch from 11.0.10 to 11.0.31 ([#155](https://github.com/tada5hi/confinity/issues/155)) ([29163e9](https://github.com/tada5hi/confinity/commit/29163e988c5ecece12e9f7a90a027b926cf0c9ab))

## [3.2.0](https://github.com/tada5hi/confinity/compare/v3.1.1...v3.2.0) (2026-12-27)


### Features

* add readEnvJSONOrString, which leaves a value that is no JSON to the validator ([75fbfb3](https://github.com/tada5hi/confinity/commit/75fbfb31bd6e3ec6da44c0e5151ce9a1abda02b0))
* type the value a resolver is handed and add readEnvStringTrimmed ([5be6727](https://github.com/tada5hi/confinity/commit/5be67278d2a1a24bbf1f1834d90bc27cadf07303))


### Bug Fixes

* **deps-dev:** bump es-toolkit from 1.53.0 to 1.54.0 ([#149](https://github.com/tada5hi/confinity/issues/149)) ([a72b41d](https://github.com/tada5hi/confinity/commit/a72b41dc6bc1c6d44a8b28293931db6c04179335))
* refuse a blank *_FILE variable for an entry declaring rejectEmpty ([f482d67](https://github.com/tada5hi/confinity/commit/f482d67dfe42cc1601f8838358a565e91302d6ef))
* **types:** keep an entry with a resolver usable for a key of a wider type ([313b434](https://github.com/tada5hi/confinity/commit/313b434e2b4752bbf48afa43b6322afdcc48d367))
* **types:** let a schema list its object-valued keys that are one entry ([a72897c](https://github.com/tada5hi/confinity/commit/a72897ce27613e640b0d25808d80db5ffbda33af))
* unwrap the default export of a module a transpiling locter registry read ([c604826](https://github.com/tada5hi/confinity/commit/c6048266fec940640a25d998e0d62fabb220f2c3))


### Performance Improvements

* index the schema once and sanitize a document once per load ([ce82d3b](https://github.com/tada5hi/confinity/commit/ce82d3bc70174c736cd299e901a13a121ae6c422))

## [3.1.1](https://github.com/tada5hi/confinity/compare/v3.1.0...v3.1.1) (2026-12-21)


### Bug Fixes

* rename the when of required to condition ([40204eb](https://github.com/tada5hi/confinity/commit/40204eb1ca59a775588f830e8b2e24b44800e541))

## [3.1.0](https://github.com/tada5hi/confinity/compare/v3.0.0...v3.1.0) (2026-12-21)


### Features

* add a rejectEmpty default to defineConfig ([b5e95f0](https://github.com/tada5hi/confinity/commit/b5e95f01a2d544f3b0560ff38480fa5dca0bc9ab))
* add isSupplied to the required.when context ([26a9a0b](https://github.com/tada5hi/confinity/commit/26a9a0b10b37107512072e0d9da83aaccec4c46b))
* let a config file be required ([015776b](https://github.com/tada5hi/confinity/commit/015776b39576d72f2726cc37e125196df97fae4e))


### Bug Fixes

* normalize the repository url in package.json ([dc3d5fa](https://github.com/tada5hi/confinity/commit/dc3d5fa424b5201be35568801ef307d9bdd788b2))
* refuse a malformed files item and keep a declaration error of a when ([55030a7](https://github.com/tada5hi/confinity/commit/55030a764ea4d63b3abe5400d6759a0e4a8fc0d6))
* skip prototype-reaching keys in findUnknownSchemaPaths ([fb09eb6](https://github.com/tada5hi/confinity/commit/fb09eb65d61446ae090c54f8b42f45b1c04966ae))

## [3.0.0](https://github.com/tada5hi/confinity/compare/v2.0.1...v3.0.0) (2026-12-21)


### ⚠ BREAKING CHANGES

* `defineConfig(schema, options)` and `new Config(schema, options)` are now `defineConfig({ schema, groups })` and `new Config({ schema, groups })`. The declaration holds only the schema and `groups`; `files`, `cwd` and the reader are options of `load()` (`read: Reader`) and `loadSync()` (`read: ReaderSync`), and an option either does not know throws an `OptionsError`.
* the exports `Store`, `FSStore`, `Container`, `NamingScheme`, `ElementError`, `DATA_EXTENSIONS`, `MODULE_EXTENSIONS`, `DEFAULT_EXTENSIONS`, `IStore`, `INamingScheme`, `ReadableStore`, `Resolution`, `Element`, `MergeFn`, `LoadErrorMode`, `StoreOptions`, `NamingOptions` and `FSStoreOptions` are removed, along with namespaces derived from file names. `Reader` / `ReaderSync` now type the readers of `ConfigOptions`. Node.js >= 24 is required.

### Features

* replace the store API with a schema-based config ([#141](https://github.com/tada5hi/confinity/issues/141)) ([8d99673](https://github.com/tada5hi/confinity/commit/8d99673eabc35ac4233f399d800f4b69f2903889))
* take the schema and groups as one object in defineConfig ([d773bd9](https://github.com/tada5hi/confinity/commit/d773bd93dbbc89bd33d1481b890dbcccafe8347b))


### Bug Fixes

* **deps-dev:** bump cross-spawn from 7.0.6 to 7.1.2 ([#137](https://github.com/tada5hi/confinity/issues/137)) ([118a5bf](https://github.com/tada5hi/confinity/commit/118a5bfae5ebf026e4e6e47f7b253221f9c679b2))
* **deps-dev:** bump js-yaml from 4.3.0 to 4.3.2 ([#118](https://github.com/tada5hi/confinity/issues/118)) ([1fa065e](https://github.com/tada5hi/confinity/commit/1fa065ea422091b2afd85924e66cf77ad66426f9))
* **deps-dev:** bump minimatch from 11.0.9 to 11.0.10 ([#138](https://github.com/tada5hi/confinity/issues/138)) ([a0b6f6e](https://github.com/tada5hi/confinity/commit/a0b6f6ead52c9a402f36a08b5ae055c98699e5ea))
* **deps-dev:** bump postcss from 8.5.22 to 8.5.26 ([#111](https://github.com/tada5hi/confinity/issues/111)) ([93a7420](https://github.com/tada5hi/confinity/commit/93a7420695e4a89611186724e778dba30572c1a0))
* **deps-dev:** bump source-map-js from 1.2.1 to 1.2.2 ([#121](https://github.com/tada5hi/confinity/issues/121)) ([40f665f](https://github.com/tada5hi/confinity/commit/40f665fe585267a00acc6dda5a74fed6ce373f45))
* **deps-dev:** bump vite from 8.1.5 to 8.3.5 ([#119](https://github.com/tada5hi/confinity/issues/119)) ([e18fae9](https://github.com/tada5hi/confinity/commit/e18fae996d4d3a4843ad1e00cb693a151b88ed92))
* **deps:** bump tada5hi/monoship from 2.1.0 to 2.2.0 ([#123](https://github.com/tada5hi/confinity/issues/123)) ([7966ea4](https://github.com/tada5hi/confinity/commit/7966ea451ecd1689142cda88d8964ba5fcdb4f03))
* **deps:** bump tada5hi/monoship from 2.2.0 to 2.2.1 ([#124](https://github.com/tada5hi/confinity/issues/124)) ([ae9f179](https://github.com/tada5hi/confinity/commit/ae9f179751bb35195972985136824c31e415470e))
* **deps:** bump tada5hi/monoship from 2.2.1 to 2.4.0 ([#139](https://github.com/tada5hi/confinity/issues/139)) ([dc086fc](https://github.com/tada5hi/confinity/commit/dc086fc06c29b348aec7912bf5d3c468c402da35))
* **deps:** bump the minorandpatch group across 1 directory with 4 updates ([#108](https://github.com/tada5hi/confinity/issues/108)) ([27d7b70](https://github.com/tada5hi/confinity/commit/27d7b70bf44508316a403a9a481867b78d378fba))
* **deps:** bump the minorandpatch group across 1 directory with 4 updates ([#131](https://github.com/tada5hi/confinity/issues/131)) ([ca0575d](https://github.com/tada5hi/confinity/commit/ca0575dae44cbabd17288d55e563ede99e4c792f))
* **deps:** bump the minorandpatch group across 1 directory with 5 updates ([#134](https://github.com/tada5hi/confinity/issues/134)) ([1189c41](https://github.com/tada5hi/confinity/commit/1189c411d282c4df0ee4bfa725c78a8a9f0de8f3))
* **deps:** bump the minorandpatch group across 1 directory with 6 updates ([#116](https://github.com/tada5hi/confinity/issues/116)) ([32d2a6b](https://github.com/tada5hi/confinity/commit/32d2a6b5340262f53532b88f31291f07eb08041b))
* **deps:** bump the minorandpatch group across 1 directory with 6 updates ([#140](https://github.com/tada5hi/confinity/issues/140)) ([f4405d6](https://github.com/tada5hi/confinity/commit/f4405d6f34fccd630c9532286b4dbe70c9c16609))
* enforce schema invariants in the bare passes ([#142](https://github.com/tada5hi/confinity/issues/142)) ([c050f95](https://github.com/tada5hi/confinity/commit/c050f95503ccbd4d3e3d83e33ae463740f2e80fb))
* strip prototype keys from a tree read by readSchemaFromFileTree ([8f73149](https://github.com/tada5hi/confinity/commit/8f7314959f9f4992b5b5274d94405f348462fef0))

## [2.0.1](https://github.com/tada5hi/confinity/compare/v2.0.0...v2.0.1) (2026-07-29)


### Bug Fixes

* **deps:** require pathtrace 2.2.2 ([#101](https://github.com/tada5hi/confinity/issues/101)) ([626fb48](https://github.com/tada5hi/confinity/commit/626fb489a84e92f62732e1411dab2c698155f8ed))

## [2.0.0](https://github.com/tada5hi/confinity/compare/v1.0.0...v2.0.0) (2026-07-29)


### ⚠ BREAKING CHANGES

* `get`/`getSync` default to `T = unknown` instead of `T = any`, and `Element.data`/`MergeFn` are typed over `unknown`. An unannotated read no longer mints `any`; annotated call sites are unaffected.
* the Container class is removed. Use createStore(options), which returns an FSStore with the same load/loadFile/get methods.

### Features

* add synchronous loadSync/loadFileSync loaders ([#99](https://github.com/tada5hi/confinity/issues/99)) ([56cfb05](https://github.com/tada5hi/confinity/commit/56cfb054cef4702696bdf879f081a71c991b2333))
* harden the v2 api before release ([#100](https://github.com/tada5hi/confinity/issues/100)) ([3c380de](https://github.com/tada5hi/confinity/commit/3c380de463be1b77bb0c9e29648729e45669342d))


### Code Refactoring

* restructure into Store/FSStore with a read-only Container view ([#97](https://github.com/tada5hi/confinity/issues/97)) ([da92ca8](https://github.com/tada5hi/confinity/commit/da92ca8a8538be5909a2fcbc596d1a0cf9eeb359))

## [1.0.0](https://github.com/tada5hi/confinity/compare/v1.0.0-beta.1...v1.0.0) (2026-07-22)


### Features

* expand wildcard and glob path ([7feef86](https://github.com/tada5hi/confinity/commit/7feef86af1b9402042b606a5d2ea162bf5902fd7))


### Bug Fixes

* **deps:** bump locter from 2.1.1 to 2.1.2 ([#32](https://github.com/tada5hi/confinity/issues/32)) ([28cdec6](https://github.com/tada5hi/confinity/commit/28cdec6baf9aa225f0b569176f58a3b9f263abf7))

## 1.0.0-beta.1 (2024-09-02)


### Bug Fixes

* **deps:** bump pathtrace to v1.0.0 ([e834798](https://github.com/tada5hi/confinity/commit/e834798b58c2371b8d69104a22dbff390529a4d7))


### Features

* initialize repository from source ([4d2d92b](https://github.com/tada5hi/confinity/commit/4d2d92be207f13f06db3c2ad9a31f2fd386fe29b))
* replace internal path helper with pathtrace ([b39eec9](https://github.com/tada5hi/confinity/commit/b39eec94e70c1f73ded9eb63324132149b39da0b))
* use last matching output for getter ([52c6753](https://github.com/tada5hi/confinity/commit/52c6753e9f4afdeb99e2087881fc66f1012c1075))
