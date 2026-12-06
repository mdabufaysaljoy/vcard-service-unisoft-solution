# Bundled CTA fonts

Unmodified Noto fonts from the official notofonts/noto-fonts repository, downloaded 2026-12-01. They are licensed under SIL Open Font License 1.1; see [OFL.txt](OFL.txt). The engine shapes these into SVG paths, so exported files never depend on a remote or installed font.

| File                        | Official source                                                                                                    | SHA-256                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| NotoSans-Regular.ttf        | [Source](https://github.com/notofonts/noto-fonts/blob/main/hinted/ttf/NotoSans/NotoSans-Regular.ttf)               | b85c38ecea8a7cfb39c24e395a4007474fa5a4fc864f6ee33309eb4948d232d5 |
| NotoSansBengali-Regular.ttf | [Source](https://github.com/notofonts/noto-fonts/blob/main/hinted/ttf/NotoSansBengali/NotoSansBengali-Regular.ttf) | 6300c5370cd688b0641343de4c786de6d412bb6c578d129dae75e93a0322dcab |

Fonts support Latin and Bengali CTA text. Unsupported glyphs produce an explicit renderer error; arbitrary uploaded/remote fonts are not accepted. Glyph shaping uses Fontkit. Generated document/image output is covered by the OFL document exception; font distribution keeps the supplied copyright/license.
