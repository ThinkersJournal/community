# S18(c): share of PDQ quality <= 49 on flat-heavy images (C8, second corpus)

**Date:** 2026-12-28. **Part of #114.** Follows `2026-10-08-c8-real-corpus-measurement.md`, whose corpus under-represented mostly-flat
images. Evidence for `../specs/2026-10-08-vps-image-service-design.md` section 7 item 9. Provider named only as HMS-A. No HMS-A call,
no database. The images are not committed.

## Result

**10 of 98 images have quality <= 49: 10.2%, Wilson 95% interval 5.6% to 17.8%.** This bounds THIS selection of public-domain files,
not user uploads.

**Nine of the ten are transparent PNGs.** The pipeline runs `-alpha off` (pass 1: it matches the reference, which ignores alpha).
Dropping alpha shows whatever colour is stored under the transparent pixels; dark ink over dark hidden pixels becomes an all-black or
nearly all-black frame.

| subset | n | quality <= 49 | share | Wilson 95% |
|---|---|---|---|---|
| opaque files | 59 | 1 | 1.7% | 0.3% to 9.0% |
| files with any non-opaque pixel | 39 | 9 | 23.1% | 12.6% to 38.3% |
| diagnostic only: all 98, transparent ones flattened on white first | 98 | 2 | 2.0% | 0.6% to 7.1% |

The flattened row is **not** the pipeline and is not a proposed fix: flattening departs from the reference (pass 1 measured d = 52 to
54 on transparent fixtures), and white ink on transparency would be lost on a white background instead. It only shows how much of the
failure count comes from the alpha rule acting on transparent logos and pictograms rather than from flat content.

### Per category

| category | n | q <= 49 | share | Wilson 95% | min q | median q | median modal-colour share | native <= 512 | formats |
|---|---|---|---|---|---|---|---|---|---|
| blank_editor_dialog | 16 | 0 | 0.0% | 0.0% to 19.4% | 100 | 100 | 0.59 | 11 | jpeg 3, png 13 |
| caption_meme | 6 | 0 | 0.0% | 0.0% to 39.0% | 100 | 100 | 0.70 | 5 | gif 1, jpeg 1, png 4 |
| dark_mode_ui | 14 | 0 | 0.0% | 0.0% to 21.5% | 70 | 100 | 0.49 | 4 | png 11, webp 3 |
| flat_art | 16 | 4 | 25.0% | 10.2% to 49.5% | 0 | 100 | 0.82 | 12 | png 16 |
| mostly_blank_screenshot | 14 | 0 | 0.0% | 0.0% to 21.5% | 95 | 100 | 0.56 | 8 | jpeg 2, png 11, webp 1 |
| one_colour_logo | 16 | 5 | 31.2% | 14.2% to 55.6% | 0 | 100 | 0.76 | 7 | jpeg 1, png 15 |
| tiny_avatar_icon | 16 | 1 | 6.2% | 1.1% to 28.3% | 5 | 100 | 0.55 | 16 | gif 2, jpeg 1, png 13 |
| **all** | 98 | 10 | 10.2% | 5.6% to 17.8% | 0 | 100 | 0.68 | 63 | gif 3, jpeg 8, png 83, webp 4 |

Quality distribution (n = 98): min 0, p10 28, p25 100, median 100; 82 of 98 are exactly 100. ImageMagick errors: 0.

"Modal-colour share" is the share of scan-frame pixels with the single most common RGB value: how flat the measured frame is. It
describes the corpus and selected nothing. By band: below 0.25, 1 of 5 fail; 0.25 to 0.50, 0 of 20; 0.50 to 0.75, 1 of 34; 0.75 and
above, 8 of 39 (20.5%, Wilson 10.8% to 35.5%). The median file's frame is 68% one colour, so a large flat area alone does not fail an
image that also has text or hard edges.

### Images at quality <= 49

| file | title | q | size | transparent | q on white | modal share |
|---|---|---|---|---|---|---|
| flat_art_01.png | Pictogram infobox palace.png | 28 | 120x45 | yes | 55 | 0.504 |
| flat_art_04.png | Olympic pictogram Athletics.png | 0 | 300x300 | yes | 100 | 1.000 |
| flat_art_11.png | Ringette pictogram.png | 3 | 300x300 | yes | 100 | 0.892 |
| flat_art_13.png | Olympic pictogram Biathlon.png | 0 | 300x300 | yes | 100 | 1.000 |
| one_colour_logo_06.png | Auxy logo (simple geometric shape).png | 0 | 960x934 | yes | 100 | 0.989 |
| one_colour_logo_07.png | Simple English Wiktionary simple text logo.png | 0 | 121x132 | yes | 100 | 1.000 |
| one_colour_logo_09.png | Home - Logo (simple, black).png | 0 | 1280x469 | yes | 100 | 1.000 |
| one_colour_logo_11.png | A refresh brand logo for Adam Chajjadi Productions for 2027 brand package.png | 0 | 1920x656 | yes | 100 | 1.000 |
| one_colour_logo_12.png | Flance4u Official Logo.png | 0 | 960x174 | yes | 100 | 1.000 |
| tiny_avatar_icon_00.png | Scratch default icon background.png | 5 | 60x60 | no | - | 0.083 |

The one opaque failure is a plain blue vertical gradient (a default icon background): featureless content.

## The nine transparent failures: flattened, and what hash matching would see

Measured with `scripts/pass4/alpha.py` (full hashes in `scripts/pass4/alpha.tsv`). **cur** is the pipeline frame (`-alpha off`);
**white** and **black** are the same frame flattened on that colour instead; **ref** is the reference PDQ file path (`pdqtool file`)
on the same file the frames came from (for thumbnails, the thumbnail). Quality columns: "(zero)" marks an all-zero hash. d is the
Hamming distance in bits of 256.

| file | q cur | q white | q black | q ref | d cur-white | d cur-black | d white-black | d cur-ref | d white-ref | d black-ref |
|---|---|---|---|---|---|---|---|---|---|---|
| flat_art_01.png | 28 | 55 | 100 | 28 | 106 | 150 | 254 | 0 | 106 | 150 |
| flat_art_04.png | 0 (zero) | 100 | 0 (zero) | 0 (zero) | 128 | 0 | 128 | 0 | 128 | 0 |
| flat_art_11.png | 3 | 100 | 3 | 3 | 226 | 2 | 224 | 0 | 226 | 2 |
| flat_art_13.png | 0 (zero) | 100 | 0 (zero) | 0 (zero) | 128 | 0 | 128 | 0 | 128 | 0 |
| one_colour_logo_06.png | 0 | 100 | 0 (zero) | 0 | 158 | 128 | 128 | 14 | 158 | 128 |
| one_colour_logo_07.png | 0 (zero) | 100 | 0 (zero) | 0 (zero) | 128 | 0 | 128 | 0 | 128 | 0 |
| one_colour_logo_09.png | 0 (zero) | 100 | 0 (zero) | 0 (zero) | 128 | 0 | 128 | 0 | 128 | 0 |
| one_colour_logo_11.png | 0 (zero) | 100 | 0 (zero) | 0 (zero) | 128 | 0 | 128 | 0 | 128 | 0 |
| one_colour_logo_12.png | 0 (zero) | 100 | 0 (zero) | 0 (zero) | 128 | 0 | 128 | 0 | 128 | 0 |

- **The reference file path ignores alpha.** It runs `convert "<file>" pnm:-` (PNM carries no alpha) and resizes the result. For
  all nine, its hash of the file equals its hash of the same file with the alpha channel removed (distance 0), and differs from its
  hash of the white-flattened file. All nine are 8-bit sources, so pass 1's non-8-bit reading defect is not in play.
- **So the refusal is not an artefact of our frame.** cur equals ref in hash for 8 of 9. The other (`one_colour_logo_06.png`, resized
  from 960x934) differs by 14 bits, with quality 0 on both paths.
- **Degenerate hashes.** The pipeline hash is all-zero for 6 of 9 and the black-flattened hash for 7 of 9. An all-zero hash carries
  no picture: any two of them are 0 bits apart, and its distance to an ordinary hash is just that hash's count of set bits (128),
  so those cells say nothing about similarity. `flat_art_11.png` (quality 3) and `one_colour_logo_06.png` (quality 0) have non-zero
  hashes that are still far below the quality floor.
- **Flattening changes what is hashed.** On white, all nine pass the quality floor (55 to 100). Where the pipeline hash is not
  all-zero the white-flattened hash is far from it (106, 226 and 158 bits); the 128s on the six all-zero rows measure
  nothing. On black, seven are all-zero, `flat_art_01.png` passes (quality 100, 150 bits from the pipeline hash) and
  `flat_art_11.png` stays at quality 3 (2 bits from it).
- **Threshold.** The repo documents Meta's default match distance as <= 31 (`../specs/2026-10-07-upload-scan-design.md` sections 3.1
  and 4.4). HMS-A applies its own threshold, which we cannot see. No HMS-A call was made, and what HMS-A's lists were built from is
  not known.

**The recommendation is unchanged: keep refusing these files (fail closed).** This section measures only and proposes no design.

## Method

- **Build.** The pass-1 image no longer existed; `scripts/pass4/Dockerfile` rebuilds it as `tj18c-pdq:1` (id
  `sha256:0b40e1b662a2cf90d834894fea4f165cf159c2af828caf7f189015bde70180bd`, local only). Same base digest
  (`debian@sha256:a29215f6...`), same ImageMagick `7.1.1-43 Q16` (Debian `8:7.1.1.43+dfsg1-1+deb13u12`) and the same libjpeg,
  libwebp, libpng, lcms2, libtiff and libheif versions as the pass-1 table, taken from `snapshot.debian.org` (2026-10-08) because the
  current mirror has moved on. Same `facebook/ThreatExchange` commit `85978d7cabdf631c0e4be9cb2be2816b2b9a6911`, CImg 220 from that
  tree, `scripts/pass1/pdqtool.cpp` unchanged. g++ is Debian `4:14.2.0-1` (compiler 14.2.0-19). **Not known:** the original build
  command was not recorded, so compiler flags beyond `-O3` may differ.
- **Build sanity control.** `pdqtool file` on `pdq/data/reg-test-input/dih/bridge-1-original.jpg` gives the hash and quality in the
  repository's own `pdq/cpp/reg_test/expected/out`.
- **Pipeline.** As the first C8 run (`scripts/pass4/measure.py`, from pass 3): `magick <fmt>:fd:0[0 for gif/webp] -alpha off
  -colorspace sRGB [-define sample:offset=0 -sample 512x512!] -depth 8 rgb:fd:1`, no auto-orient, no resize when both sides are
  <= 512, default ImageMagick policy, reference PDQ core. Containers ran with `--rm --network none`, the corpus read-only.
- **Corpus.** Wikimedia Commons, `LicenseShortName` CC0 (26) or public domain (72), bitmap formats, original size <= 3 MB, searched
  per category, round-robin over several queries, at most 16 per category and 4 per named author per category
  (`scripts/pass4/fetch.py`).
- **Thumbnails.** Commons refused bulk original downloads from a generic client (HTTP 429, "use thumbnail images"). So files wider
  than 500 px were measured as the largest standard Commons thumbnail narrower than the file (500, 960, 1280 or 1920 px: 59 files);
  the other 39 are originals. See limits.

### Positive control (the measurement can fail)

Same container image and pipeline, generated in this run:

| control | quality | rejected at <= 49 | first C8 run |
|---|---|---|---|
| 800x600 flat white PNG | 0 | yes | 0 |
| 800x600 red-blue gradient | 0 | yes | 0 |
| flat white with one 50x20 black rectangle | 13 | yes | 13 |

## Exclusions

All were decided before any quality score existed. No file was added, dropped or replaced because of its quality. Excluded files were
not replaced.

| excluded title | why | how found |
|---|---|---|
| High impact sexual violence template.png | sexual | title pattern |
| Orange brown minimalist school logo, копия.png | children | title pattern |
| Screen of YouPorn login page.png | sexual | title pattern |
| Live Reaction meme template.png | people: meme template, title implies a reacting person | title review |
| Expand Dong meme logo.png | people or sexual: meme of unclear subject | title review |
| Meme that perpetuates Irish slaves myth.png | people/children: historical-photo meme | title review |
| Trump Meme logo.webp | identifiable person named in title | title review |
| CPSC George Washington meme Twitter screenshot.png | identifiable person named in title | title review |
| Farmer meme (Commons copyvio, it ain't honest).jpg | identifiable person (photo meme) | title review |
| Moi moi-meme et irene multi.PNG | people: named person in title | title review |
| Screen of Xvideos login page.PNG | sexual: adult site page | title review |
| Screenshot of RedTube login page.png | sexual: adult site page | title review |
| The Internet is Serious Business.jpg | identifiable people in the picture | visual check |
| Trabajoespañol!.png | identifiable people in the picture | visual check |
| Donated money yet motivational poster.jpg | identifiable people in the picture | visual check |

The visual check was one contact sheet per category (`scripts/pass4/sheet.py`), looked at once, for content only. It did not judge
flatness or category fit. 15 exclusions in all; 98 files measured (101 downloaded, 3 removed at the visual check).

## Limits

- **Not an upload sample.** Public-domain Commons sources have **no phone chat screenshots and no real uploads**. The result bounds
  this selection, not uploads.
- **Categories are search results, not verified labels.** "Mostly blank screenshot" includes a satellite picture, a music-notation
  image and a busy browser window; several "one-colour" logos use more than one colour; some "blank editors" are full of text.
- **Caption memes are thin** (6 files after the content exclusions), and solid-colour bands over a picture are barely represented.
- **The interval assumes independent samples, and these are not.** Several files come in series (similar terminal windows, settings
  dialogs, pictogram sets), so the true uncertainty is wider than shown. Per-category n is 6 to 16.
- **Thumbnails.** 59 of 98 are Commons-resampled. 24 files whose original exceeds 512 px were measured at thumbnail size with no
  resize, where an upload of the original would be sampled down to 512x512. Resampling softens edges; its effect on these scores was
  not measured. It is not what makes a frame all black.
- **The share depends heavily on the share of transparent files** (39 of 98 here, mostly logos, icons and pictograms). How often real
  uploads are transparent is not known from this work.
- One decoder (ImageMagick 7.1.1-43); frame 0 only for GIF and WebP; the TypeScript PDQ port was not tested.

## Manifest

Columns: file, Commons title, licence, author, page URL, category, original size, measured size, how fetched, format, PDQ quality,
native (no resize) or sampled, modal-colour share, any non-opaque pixel, quality if flattened on white (diagnostic). The same files are
listed in `scripts/pass4/manifest.tsv`. Gaps in the file numbering are the visual-check removals.

```tsv
file	title	licence	author	url	category	original_wxh	measured_wxh	fetched	format	pdq_quality	native_or_sampled	modal_colour_share	transparent	quality_on_white
blank_editor_dialog_00.png	Screenshot of Photopea interface.png	CC0	TechnoKittyCat	https://commons.wikimedia.org/wiki/File:Screenshot_of_Photopea_interface.png	blank_editor_dialog	1919x941	1280x628	thumbnail 1280px	png	100	sampled	0.508	no	-
blank_editor_dialog_01.png	Zoc Main-Window Screenshot.png	CC0	Shimodax	https://commons.wikimedia.org/wiki/File:Zoc_Main-Window_Screenshot.png	blank_editor_dialog	1085x771	960x682	thumbnail 960px	png	100	sampled	0.522	no	-
blank_editor_dialog_02.png	86Box with WFW 3.11 installed and running the Exceed Hummingbird TN3270 Emulator.png	CC0	RobertKixmiller	https://commons.wikimedia.org/wiki/File:86Box_with_WFW_3.11_installed_and_running_the_Exceed_Hummingbird_TN3270_Emulator.png	blank_editor_dialog	1104x957	960x832	thumbnail 960px	png	100	sampled	0.255	no	-
blank_editor_dialog_03.png	Windows Notepad screenshot on Windows 10 ru.png	Public domain	Dimon4ezzz; Microsoft	https://commons.wikimedia.org/wiki/File:Windows_Notepad_screenshot_on_Windows_10_ru.png	blank_editor_dialog	485x495	485x495	original	png	100	native	0.872	no	-
blank_editor_dialog_04.png	20231112 14 28 05-Datenträgerbereinigung.png	Public domain	OS: Microsoft Corporation Screenshot: PantheraLeo1359531 😺 (talk)	https://commons.wikimedia.org/wiki/File:20231112_14_28_05-Datentr%C3%A4gerbereinigung.png	blank_editor_dialog	1784x767	1280x550	thumbnail 1280px	png	100	sampled	0.497	yes	100
blank_editor_dialog_05.png	Microsoft Windows NT Calculator Version 3.1 261x269.png	Public domain	Ghettoblaster	https://commons.wikimedia.org/wiki/File:Microsoft_Windows_NT_Calculator_Version_3.1_261x269.png	blank_editor_dialog	261x269	261x269	original	png	100	native	0.839	no	-
blank_editor_dialog_06.png	VirtualBox Windows 8.0 13 01 2025 10 07 37crop.png	Public domain	OS: Microsoft Corporation Screenshot: PantheraLeo1359531 😺 (talk)	https://commons.wikimedia.org/wiki/File:VirtualBox_Windows_8.0_13_01_2025_10_07_37crop.png	blank_editor_dialog	462x273	462x273	original	png	100	native	0.444	no	-
blank_editor_dialog_07.jpg	Anim2.JPG	Public domain	Eml4500.f08.ateam.didomenico	https://commons.wikimedia.org/wiki/File:Anim2.JPG	blank_editor_dialog	668x339	500x254	thumbnail 500px	jpeg	100	native	0.717	no	-
blank_editor_dialog_08.jpg	Anim3.JPG	Public domain	Eml4500.f08.ateam.didomenico	https://commons.wikimedia.org/wiki/File:Anim3.JPG	blank_editor_dialog	666x336	500x252	thumbnail 500px	jpeg	100	native	0.583	no	-
blank_editor_dialog_09.jpg	Anim1.JPG	Public domain	Eml4500.f08.ateam.didomenico	https://commons.wikimedia.org/wiki/File:Anim1.JPG	blank_editor_dialog	672x339	500x252	thumbnail 500px	jpeg	100	native	0.753	no	-
blank_editor_dialog_10.png	LiveRC InserisciTemplate extension (dialog box) - fr.png	CC0	Dr Brains	https://commons.wikimedia.org/wiki/File:LiveRC_InserisciTemplate_extension_(dialog_box)_-_fr.png	blank_editor_dialog	508x513	500x505	thumbnail 500px	png	100	native	0.799	no	-
blank_editor_dialog_11.png	Screenshot-swt-helloworld.png	Public domain	Lex Viatkine	https://commons.wikimedia.org/wiki/File:Screenshot-swt-helloworld.png	blank_editor_dialog	233x172	233x172	original	png	100	native	0.553	no	-
blank_editor_dialog_12.png	Windows 1.0 Beta Release CALC.png	Public domain	OS: Microsoft Windows Screenshots: PantheraLeo1359531 😺 (talk)	https://commons.wikimedia.org/wiki/File:Windows_1.0_Beta_Release_CALC.png	blank_editor_dialog	280x240	280x240	original	png	100	native	0.607	yes	100
blank_editor_dialog_13.png	Qodem menu.png	Public domain	Kevin l at English Wikipedia	https://commons.wikimedia.org/wiki/File:Qodem_menu.png	blank_editor_dialog	804x504	500x313	thumbnail 500px	png	100	native	0.607	no	-
blank_editor_dialog_14.png	VirtualBox Windows 1.0 202412 02 12 2024 20 46 39crop.png	Public domain	OS: Microsoft Corporation Screenshot: PantheraLeo1359531 😺 (talk)	https://commons.wikimedia.org/wiki/File:VirtualBox_Windows_1.0_202412_02_12_2024_20_46_39crop.png	blank_editor_dialog	342x82	342x82	original	png	100	native	0.858	no	-
blank_editor_dialog_15.png	ABNOUT VirtualBox Windows Server 2025 26100.1.240331-1435.GE DE 17 09 2024 10 18 13.png	Public domain	OS: Microsoft Corporation VirtualBox: Oracle	https://commons.wikimedia.org/wiki/File:ABNOUT_VirtualBox_Windows_Server_2025_26100.1.240331-1435.GE_DE_17_09_2024_10_18_13.png	blank_editor_dialog	1528x644	1280x539	thumbnail 1280px	png	100	sampled	0.498	no	-
caption_meme_00.gif	The Internet meme about repeater.gif	Public domain	Unknown authorUnknown author	https://commons.wikimedia.org/wiki/File:The_Internet_meme_about_repeater.gif	caption_meme	254x320	254x320	original	gif	100	native	0.873	no	-
caption_meme_02.jpg	Your argument is invalid.jpg	Public domain	Oxford_shark.jpg: The original uploader was SGBailey at English Wikipedia. Text 	https://commons.wikimedia.org/wiki/File:Your_argument_is_invalid.jpg	caption_meme	460x617	460x617	original	jpeg	100	sampled	0.267	no	-
caption_meme_03.png	Know Your Meme logo.png	Public domain	Know Your Meme	https://commons.wikimedia.org/wiki/File:Know_Your_Meme_logo.png	caption_meme	300x29	300x29	original	png	100	native	0.631	no	-
caption_meme_05.png	Anxietyonwiki v2.png	Public domain	Aseleste	https://commons.wikimedia.org/wiki/File:Anxietyonwiki_v2.png	caption_meme	594x484	500x407	thumbnail 500px	png	100	native	0.519	no	-
caption_meme_06.png	KnowYourMeme.png	Public domain	Know Your Meme	https://commons.wikimedia.org/wiki/File:KnowYourMeme.png	caption_meme	800x800	500x500	thumbnail 500px	png	100	native	0.778	no	-
caption_meme_07.png	.meme gTLD logo.png	Public domain	Charleston Road Registry Inc.	https://commons.wikimedia.org/wiki/File:.meme_gTLD_logo.png	caption_meme	200x57	200x57	original	png	100	native	0.797	yes	100
dark_mode_ui_00.webp	Gemini 2.5 Pro output example screenshot (dark theme).webp	Public domain	Software: Google LLCScreenshot: VulcanSphere	https://commons.wikimedia.org/wiki/File:Gemini_2.5_Pro_output_example_screenshot_(dark_theme).webp	dark_mode_ui	1207x593	960x472	thumbnail 960px	webp	100	sampled	0.309	no	-
dark_mode_ui_01.png	Exampledotcom screenshot, 3 October 2026 (dark theme).png	Public domain	IANA	https://commons.wikimedia.org/wiki/File:Exampledotcom_screenshot,_3_October_2026_(dark_theme).png	dark_mode_ui	1024x1024	960x960	thumbnail 960px	png	70	sampled	0.929	no	-
dark_mode_ui_02.webp	DPS8M emulator running TECO screenshot.webp	Public domain	Software: Massachusetts Institute of Technology, Bull HN Information Systems Inc	https://commons.wikimedia.org/wiki/File:DPS8M_emulator_running_TECO_screenshot.webp	dark_mode_ui	854x709	500x415	thumbnail 500px	webp	100	native	0.547	no	-
dark_mode_ui_03.webp	DPS8M emulator running qedx screenshot.webp	Public domain	Software: Massachusetts Institute of Technology, Bull HN Information Systems Inc	https://commons.wikimedia.org/wiki/File:DPS8M_emulator_running_qedx_screenshot.webp	dark_mode_ui	854x709	500x415	thumbnail 500px	webp	100	native	0.735	yes	100
dark_mode_ui_04.png	Gedit with Solarized dark Theme.png	CC0	Giovanni Alfredo Garciliano Diaz	https://commons.wikimedia.org/wiki/File:Gedit_with_Solarized_dark_Theme.png	dark_mode_ui	1024x600	960x562	thumbnail 960px	png	100	sampled	0.380	no	-
dark_mode_ui_05.png	GEdit with dark colour scheme.png	CC0	Thennicke	https://commons.wikimedia.org/wiki/File:GEdit_with_dark_colour_scheme.png	dark_mode_ui	535x370	500x346	thumbnail 500px	png	84	native	0.678	no	-
dark_mode_ui_06.png	MusicBrainz Picard on Linux (KDE Plasma, dark theme).png	CC0	Outsidecontext	https://commons.wikimedia.org/wiki/File:MusicBrainz_Picard_on_Linux_(KDE_Plasma,_dark_theme).png	dark_mode_ui	1496x929	1280x795	thumbnail 1280px	png	100	sampled	0.420	yes	100
dark_mode_ui_07.png	Vim 9.0 splash screen.png	Public domain	Software: Bram Moolenaar et al. Screenshot: VulcanSphere	https://commons.wikimedia.org/wiki/File:Vim_9.0_splash_screen.png	dark_mode_ui	931x609	500x327	thumbnail 500px	png	83	native	0.947	no	-
dark_mode_ui_08.png	20231129 15 47 01-Microsoft PowerToys-Einstellungen crop.png	Public domain	Software: Microsoft Corporation * Screenshot: PantheraLeo1359531 😺 (talk) * Thir	https://commons.wikimedia.org/wiki/File:20231129_15_47_01-Microsoft_PowerToys-Einstellungen_crop.png	dark_mode_ui	7680x4080	1920x1020	thumbnail 1920px	png	82	sampled	0.382	no	-
dark_mode_ui_09.png	20231129 15 45 43-Microsoft PowerToys-Einstellungen crop.png	Public domain	Software: Microsoft Corporation * Screenshot: PantheraLeo1359531 😺 (talk) * Thir	https://commons.wikimedia.org/wiki/File:20231129_15_45_43-Microsoft_PowerToys-Einstellungen_crop.png	dark_mode_ui	7680x4080	1920x1020	thumbnail 1920px	png	100	sampled	0.743	no	-
dark_mode_ui_10.png	20231129 15 46 44-Microsoft PowerToys-Einstellungen crop.png	Public domain	Software: Microsoft Corporation * Screenshot: PantheraLeo1359531 😺 (talk) * Thir	https://commons.wikimedia.org/wiki/File:20231129_15_46_44-Microsoft_PowerToys-Einstellungen_crop.png	dark_mode_ui	7680x4080	1920x1020	thumbnail 1920px	png	100	sampled	0.441	no	-
dark_mode_ui_11.png	20231129 15 46 35-Microsoft PowerToys-Einstellungen crop.png	Public domain	Software: Microsoft Corporation * Screenshot: PantheraLeo1359531 😺 (talk) * Thir	https://commons.wikimedia.org/wiki/File:20231129_15_46_35-Microsoft_PowerToys-Einstellungen_crop.png	dark_mode_ui	7680x4080	1920x1020	thumbnail 1920px	png	100	sampled	0.435	no	-
dark_mode_ui_12.png	Easyeffects-8.0.6-dark-screenshot-equalizer.png	CC0	Jelly1joe	https://commons.wikimedia.org/wiki/File:Easyeffects-8.0.6-dark-screenshot-equalizer.png	dark_mode_ui	1487x1061	1280x913	thumbnail 1280px	png	100	sampled	0.240	yes	100
dark_mode_ui_13.png	Wikipedia Dark mode - Mode sombre.png	CC0	IpMultiChiffré	https://commons.wikimedia.org/wiki/File:Wikipedia_Dark_mode_-_Mode_sombre.png	dark_mode_ui	3481x2197	1920x1212	thumbnail 1920px	png	100	sampled	0.697	yes	100
flat_art_00.png	Belgian traffic sign M23.png	Public domain	Belgische Kamer van volksvertegenwoordigers	https://commons.wikimedia.org/wiki/File:Belgian_traffic_sign_M23.png	flat_art	513x259	500x252	thumbnail 500px	png	100	native	0.754	no	-
flat_art_01.png	Pictogram infobox palace.png	CC0	Polyethylen	https://commons.wikimedia.org/wiki/File:Pictogram_infobox_palace.png	flat_art	120x45	120x45	original	png	28	native	0.504	yes	55
flat_art_02.png	Belgian traffic sign M24.png	Public domain	Belgische Kamer van volksvertegenwoordigers	https://commons.wikimedia.org/wiki/File:Belgian_traffic_sign_M24.png	flat_art	516x523	500x507	thumbnail 500px	png	100	native	0.791	no	-
flat_art_03.png	Belgian traffic sign M22.png	Public domain	Belgische Kamer van volksvertegenwoordigers	https://commons.wikimedia.org/wiki/File:Belgian_traffic_sign_M22.png	flat_art	515x260	500x252	thumbnail 500px	png	100	native	0.802	no	-
flat_art_04.png	Olympic pictogram Athletics.png	Public domain	Parutakupiu	https://commons.wikimedia.org/wiki/File:Olympic_pictogram_Athletics.png	flat_art	300x300	300x300	original	png	0	native	1.000	yes	100
flat_art_05.png	Belgian traffic sign M21.png	Public domain	Belgische Kamer van volksvertegenwoordigers	https://commons.wikimedia.org/wiki/File:Belgian_traffic_sign_M21.png	flat_art	511x258	500x252	thumbnail 500px	png	100	native	0.836	no	-
flat_art_06.png	Cycling (MTB) pictogram EC.png	Public domain	European Championships	https://commons.wikimedia.org/wiki/File:Cycling_(MTB)_pictogram_EC.png	flat_art	207x207	207x207	original	png	100	native	0.818	yes	100
flat_art_07.png	Cycling (BMX) pictogram EC.png	Public domain	European Championships	https://commons.wikimedia.org/wiki/File:Cycling_(BMX)_pictogram_EC.png	flat_art	167x167	167x167	original	png	100	native	0.744	yes	100
flat_art_08.png	EE traffic sign-123-125.png	Public domain	Maanteeamet, Mark-Julius Pikat	https://commons.wikimedia.org/wiki/File:EE_traffic_sign-123-125.png	flat_art	169x113	169x113	original	png	100	native	0.647	yes	100
flat_art_09.png	SMC Tollways Traffic Instruction Sign - No Sufficient Load, No Entry.png	CC0	PengualaHeadphones	https://commons.wikimedia.org/wiki/File:SMC_Tollways_Traffic_Instruction_Sign_-_No_Sufficient_Load,_No_Entry.png	flat_art	3640x2048	1920x1080	thumbnail 1920px	png	100	sampled	0.860	no	-
flat_art_10.png	Open water swimming pictogram EC.png	Public domain	European Championships	https://commons.wikimedia.org/wiki/File:Open_water_swimming_pictogram_EC.png	flat_art	222x222	222x222	original	png	100	native	0.826	yes	100
flat_art_11.png	Ringette pictogram.png	Public domain	Bogic	https://commons.wikimedia.org/wiki/File:Ringette_pictogram.png	flat_art	300x300	300x300	original	png	3	native	0.892	yes	100
flat_art_12.png	SMC Tollways Traffic Instruction Sign - No Valid ETC Device, No Entry.png	CC0	PengualaHeadphones	https://commons.wikimedia.org/wiki/File:SMC_Tollways_Traffic_Instruction_Sign_-_No_Valid_ETC_Device,_No_Entry.png	flat_art	3072x2048	1920x1280	thumbnail 1920px	png	100	sampled	0.823	no	-
flat_art_13.png	Olympic pictogram Biathlon.png	Public domain	Parutakupiu	https://commons.wikimedia.org/wiki/File:Olympic_pictogram_Biathlon.png	flat_art	300x300	300x300	original	png	0	native	1.000	yes	100
flat_art_14.png	Metro Pacific Tollways Traffic Instruction Sign - No Sufficient Load, No Entry.png	CC0	PengualaHeadphones	https://commons.wikimedia.org/wiki/File:Metro_Pacific_Tollways_Traffic_Instruction_Sign_-_No_Sufficient_Load,_No_Entry.png	flat_art	3072x2048	1920x1280	thumbnail 1920px	png	100	sampled	0.830	no	-
flat_art_15.png	Pictogram-5512110.png	CC0	ConmonGt	https://commons.wikimedia.org/wiki/File:Pictogram-5512110.png	flat_art	6092x6393	1920x2015	thumbnail 1920px	png	100	sampled	0.677	no	-
mostly_blank_screenshot_00.png	IOS Tabs - Main page (new tab).png	CC0	RSchoenbaechler (WMF)	https://commons.wikimedia.org/wiki/File:IOS_Tabs_-_Main_page_(new_tab).png	mostly_blank_screenshot	786x1704	500x1084	thumbnail 500px	png	100	sampled	0.259	no	-
mostly_blank_screenshot_01.webp	1Password login screenshot.webp	Public domain	Software: 1PasswordScreenshot: VulcanSphere	https://commons.wikimedia.org/wiki/File:1Password_login_screenshot.webp	mostly_blank_screenshot	601x451	500x375	thumbnail 500px	webp	100	native	0.624	no	-
mostly_blank_screenshot_02.png	Screenshot of X (Twitter) login.png	Public domain	Twitter	https://commons.wikimedia.org/wiki/File:Screenshot_of_X_(Twitter)_login.png	mostly_blank_screenshot	1920x1080	1280x720	thumbnail 1280px	png	100	sampled	0.926	no	-
mostly_blank_screenshot_03.png	Vector page tabs.png	CC0	MediaWiki developers	https://commons.wikimedia.org/wiki/File:Vector_page_tabs.png	mostly_blank_screenshot	1692x194	1280x147	thumbnail 1280px	png	96	sampled	0.709	no	-
mostly_blank_screenshot_04.png	What.CD Login screenshot crop.png	Public domain	Unknown authorUnknown author	https://commons.wikimedia.org/wiki/File:What.CD_Login_screenshot_crop.png	mostly_blank_screenshot	545x304	500x279	thumbnail 500px	png	100	native	0.604	no	-
mostly_blank_screenshot_05.jpg	Screenshot demonstrating proper relative font sizes in Classic skin.jpg	Public domain	page generated automatically. Original Wikipedia page generated automatically wi	https://commons.wikimedia.org/wiki/File:Screenshot_demonstrating_proper_relative_font_sizes_in_Classic_skin.jpg	mostly_blank_screenshot	762x281	500x184	thumbnail 500px	jpeg	100	native	0.499	no	-
mostly_blank_screenshot_06.png	Huggle Login Form.png	Public domain	Addshore at English Wikipedia	https://commons.wikimedia.org/wiki/File:Huggle_Login_Form.png	mostly_blank_screenshot	322x317	322x317	original	png	100	native	0.516	no	-
mostly_blank_screenshot_07.png	TelTab.png	Public domain	The original uploader was Aliasd at English Wikipedia.	https://commons.wikimedia.org/wiki/File:TelTab.png	mostly_blank_screenshot	784x594	500x379	thumbnail 500px	png	100	native	0.020	no	-
mostly_blank_screenshot_08.png	Deadnote.png	CC0	lilypond	https://commons.wikimedia.org/wiki/File:Deadnote.png	mostly_blank_screenshot	148x187	148x187	original	png	100	native	0.786	no	-
mostly_blank_screenshot_09.png	Ubuntu studio login screen.png	Public domain	SF007	https://commons.wikimedia.org/wiki/File:Ubuntu_studio_login_screen.png	mostly_blank_screenshot	800x600	500x375	thumbnail 500px	png	100	native	0.033	no	-
mostly_blank_screenshot_10.png	Agpedia - Follow comments mockup.png	CC0	Open Knowledge Association	https://commons.wikimedia.org/wiki/File:Agpedia_-_Follow_comments_mockup.png	mostly_blank_screenshot	1500x1695	1280x1446	thumbnail 1280px	png	100	sampled	0.429	no	-
mostly_blank_screenshot_11.jpg	MinID login page.jpg	Public domain	Themanlk	https://commons.wikimedia.org/wiki/File:MinID_login_page.jpg	mostly_blank_screenshot	1179x1811	960x1475	thumbnail 960px	jpeg	100	sampled	0.810	no	-
mostly_blank_screenshot_12.png	Fx17.0.1.linux.xfce.therapy.xfce-basic.wpmpfpdam.fxbtn.png	Public domain	Screenshot: AVRS	https://commons.wikimedia.org/wiki/File:Fx17.0.1.linux.xfce.therapy.xfce-basic.wpmpfpdam.fxbtn.png	mostly_blank_screenshot	852x603	500x354	thumbnail 500px	png	100	native	0.152	yes	100
mostly_blank_screenshot_13.png	Deepseek login error.png	Public domain	Unknown authorUnknown author	https://commons.wikimedia.org/wiki/File:Deepseek_login_error.png	mostly_blank_screenshot	2560x1600	1920x1200	thumbnail 1920px	png	95	sampled	0.877	no	-
one_colour_logo_00.png	Simple Plan logo.png	Public domain	Simple Plan	https://commons.wikimedia.org/wiki/File:Simple_Plan_logo.png	one_colour_logo	800x310	500x194	thumbnail 500px	png	100	native	0.605	yes	100
one_colour_logo_01.png	Siyah Minimalist Yuvarlak Metin Logo.png	CC0	Unknown authorUnknown author	https://commons.wikimedia.org/wiki/File:Siyah_Minimalist_Yuvarlak_Metin_Logo.png	one_colour_logo	1563x1563	1280x1280	thumbnail 1280px	png	100	sampled	0.727	yes	100
one_colour_logo_02.png	Epic Mickey Rebrushed logo (simple).png	Public domain	Disney	https://commons.wikimedia.org/wiki/File:Epic_Mickey_Rebrushed_logo_(simple).png	one_colour_logo	640x360	500x281	thumbnail 500px	png	100	native	0.847	yes	100
one_colour_logo_03.png	Minimalist Orange Shopping Bag Market Logo (500 x 40 px).png	CC0	Prashant968	https://commons.wikimedia.org/wiki/File:Minimalist_Orange_Shopping_Bag_Market_Logo_(500_x_40_px).png	one_colour_logo	200x40	200x40	original	png	100	native	0.692	no	-
one_colour_logo_04.png	Grenergy logo simple color.png	Public domain	Grenergy Renovables	https://commons.wikimedia.org/wiki/File:Grenergy_logo_simple_color.png	one_colour_logo	1458x417	1280x366	thumbnail 1280px	png	100	sampled	0.750	yes	100
one_colour_logo_05.png	Aclipt Logo (2020).png	Public domain	Aclipt	https://commons.wikimedia.org/wiki/File:Aclipt_Logo_(2020).png	one_colour_logo	960x139	500x72	thumbnail 500px	png	100	native	0.776	yes	100
one_colour_logo_06.png	Auxy logo (simple geometric shape).png	CC0	Auxy Media	https://commons.wikimedia.org/wiki/File:Auxy_logo_(simple_geometric_shape).png	one_colour_logo	1272x1237	960x934	thumbnail 960px	png	0	sampled	0.989	yes	100
one_colour_logo_07.png	Simple English Wiktionary simple text logo.png	Public domain	H2g2bob	https://commons.wikimedia.org/wiki/File:Simple_English_Wiktionary_simple_text_logo.png	one_colour_logo	121x132	121x132	original	png	0	native	1.000	yes	100
one_colour_logo_08.png	Home - Logo (simple, white).png	Public domain	BancyCo	https://commons.wikimedia.org/wiki/File:Home_-_Logo_(simple,_white).png	one_colour_logo	1500x550	1280x469	thumbnail 1280px	png	100	sampled	0.589	yes	0
one_colour_logo_09.png	Home - Logo (simple, black).png	Public domain	BancyCo	https://commons.wikimedia.org/wiki/File:Home_-_Logo_(simple,_black).png	one_colour_logo	1500x550	1280x469	thumbnail 1280px	png	0	sampled	1.000	yes	100
one_colour_logo_10.jpg	Logo Gigas Hosting 2026.jpg	Public domain	Gigas Hosting, S.A.	https://commons.wikimedia.org/wiki/File:Logo_Gigas_Hosting_2026.jpg	one_colour_logo	6931x4136	1920x1146	thumbnail 1920px	jpeg	100	sampled	0.885	no	-
one_colour_logo_11.png	A refresh brand logo for Adam Chajjadi Productions for 2027 brand package.png	CC0	AdamChajjadi2008	https://commons.wikimedia.org/wiki/File:A_refresh_brand_logo_for_Adam_Chajjadi_Productions_for_2027_brand_package.png	one_colour_logo	2865x979	1920x656	thumbnail 1920px	png	0	sampled	1.000	yes	100
one_colour_logo_12.png	Flance4u Official Logo.png	CC0	MD Mostafa Niloy	https://commons.wikimedia.org/wiki/File:Flance4u_Official_Logo.png	one_colour_logo	1280x232	960x174	thumbnail 960px	png	0	sampled	1.000	yes	100
one_colour_logo_13.png	New Living Translation logo (2021 refresh simple).png	Public domain	Tyndale House Publishers	https://commons.wikimedia.org/wiki/File:New_Living_Translation_logo_(2021_refresh_simple).png	one_colour_logo	88x124	88x124	original	png	100	native	0.633	yes	100
one_colour_logo_14.png	ProPublica-logo-2026.png	Public domain	ProPublica	https://commons.wikimedia.org/wiki/File:ProPublica-logo-2026.png	one_colour_logo	1070x228	960x205	thumbnail 960px	png	100	sampled	0.686	yes	100
one_colour_logo_15.png	CUCKOO's logo according to the company's identity.png	Public domain	CUCKOO International	https://commons.wikimedia.org/wiki/File:CUCKOO%27s_logo_according_to_the_company%27s_identity.png	one_colour_logo	322x54	322x54	original	png	100	native	0.470	yes	100
tiny_avatar_icon_00.png	Scratch default icon background.png	Public domain	Scratch Team	https://commons.wikimedia.org/wiki/File:Scratch_default_icon_background.png	tiny_avatar_icon	60x60	60x60	original	png	5	native	0.083	no	-
tiny_avatar_icon_01.png	GDocs Favicon Recreation.png	CC0	CrustyCaverns	https://commons.wikimedia.org/wiki/File:GDocs_Favicon_Recreation.png	tiny_avatar_icon	192x192	192x192	original	png	100	native	0.728	yes	100
tiny_avatar_icon_02.png	Favicon-32x32 Baugenossenschaft Hof eG.png	Public domain	Baugenossenschaft Hof eG	https://commons.wikimedia.org/wiki/File:Favicon-32x32_Baugenossenschaft_Hof_eG.png	tiny_avatar_icon	32x32	32x32	original	png	100	native	0.299	no	-
tiny_avatar_icon_03.gif	Favicon 2.gif	Public domain	The original uploader was Vitaly at English Wikipedia.	https://commons.wikimedia.org/wiki/File:Favicon_2.gif	tiny_avatar_icon	16x16	16x16	original	gif	100	native	0.844	yes	100
tiny_avatar_icon_04.png	BeepBox Favicon.png	Public domain	John Nesky	https://commons.wikimedia.org/wiki/File:BeepBox_Favicon.png	tiny_avatar_icon	180x180	180x180	original	png	100	native	0.573	no	-
tiny_avatar_icon_05.gif	LOL emoticon with blue nose.gif	Public domain	Masky at English Wikipedia	https://commons.wikimedia.org/wiki/File:LOL_emoticon_with_blue_nose.gif	tiny_avatar_icon	37x35	37x35	original	gif	100	native	0.544	no	-
tiny_avatar_icon_06.png	Pacman emoticon.png	Public domain	EdwardTBlack	https://commons.wikimedia.org/wiki/File:Pacman_emoticon.png	tiny_avatar_icon	300x300	300x300	original	png	100	native	0.552	yes	100
tiny_avatar_icon_07.png	The General Reference Favicon.png	Public domain	GR Media	https://commons.wikimedia.org/wiki/File:The_General_Reference_Favicon.png	tiny_avatar_icon	400x400	400x400	original	png	100	native	0.470	no	-
tiny_avatar_icon_08.jpg	4th-place-medal-emoticon.jpg	Public domain	Unknown authorUnknown author	https://commons.wikimedia.org/wiki/File:4th-place-medal-emoticon.jpg	tiny_avatar_icon	626x626	500x500	thumbnail 500px	jpeg	100	native	0.787	no	-
tiny_avatar_icon_09.png	Edit toolbar vvn2.png	Public domain	Silver Spoon	https://commons.wikimedia.org/wiki/File:Edit_toolbar_vvn2.png	tiny_avatar_icon	100x100	100x100	original	png	100	native	0.881	yes	100
tiny_avatar_icon_10.png	Kenpom.com favicon 2018.png	Public domain	Ken Pomeroy	https://commons.wikimedia.org/wiki/File:Kenpom.com_favicon_2018.png	tiny_avatar_icon	64x64	64x64	original	png	100	native	0.521	no	-
tiny_avatar_icon_11.png	Crying emoticon.PNG	Public domain	?	https://commons.wikimedia.org/wiki/File:Crying_emoticon.PNG	tiny_avatar_icon	217x217	217x217	original	png	100	native	0.642	yes	100
tiny_avatar_icon_12.png	Edit toolbar accent small (ru).png	Public domain	Serhio Magpie	https://commons.wikimedia.org/wiki/File:Edit_toolbar_accent_small_(ru).png	tiny_avatar_icon	23x22	23x22	original	png	100	native	0.484	yes	100
tiny_avatar_icon_13.png	Edit toolbar hola ls2.png	Public domain	Silver Spoon	https://commons.wikimedia.org/wiki/File:Edit_toolbar_hola_ls2.png	tiny_avatar_icon	100x100	100x100	original	png	100	native	0.750	yes	100
tiny_avatar_icon_14.png	Favicon.ico.png	CC0	Khayri R.R. Woulfe	https://commons.wikimedia.org/wiki/File:Favicon.ico.png	tiny_avatar_icon	150x150	150x150	original	png	100	native	0.275	yes	100
tiny_avatar_icon_15.png	Smiley étonné.png	CC0	Orikrin1998	https://commons.wikimedia.org/wiki/File:Smiley_%C3%A9tonn%C3%A9.png	tiny_avatar_icon	201x271	201x271	original	png	100	native	0.459	yes	100
```
