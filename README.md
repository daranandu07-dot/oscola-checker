# OSCOLA Footnote Checker

A free tool that checks the footnotes in a law essay against **OSCOLA 5th edition (2026)** and lists what to fix.

Upload a Word `.docx` file or paste your footnotes. You get a report with each footnote, the problem, a suggested fix and the OSCOLA section it comes from.

**Your file never leaves your computer.** The checker runs entirely in the browser. There is no server, no database and no account.

> This checks citation **format**, not law. It can't tell whether a case says what you claim, and some flags will be wrong. Treat each flag as a prompt to check the OSCOLA guide.

## Why this exists

OSCOLA is the citation standard used by most UK law schools, and footnotes are where students lose easy marks. Citation *generators* already exist, but they only help with new citations. This tool **audits the footnotes you've already written**, which is what you need the night before a deadline.

It's built for the **5th edition**, published by the Oxford Law Faculty in 2026. The biggest change for students is that **‘ibid’ is no longer used**: OSCOLA 5th edn asks for a short form with a cross-reference instead, eg ‘Stevens (n 1) 110’. The checker flags every ‘ibid’ and suggests the replacement, worked out from the footnote it points back to.

## What it checks

| Area | Examples of what's flagged | OSCOLA 5th edn |
| --- | --- | --- |
| Subsequent citations | ‘ibid’, ‘supra’, ‘op cit’, ‘(note 3)’, ‘(n 9)’ in footnote 4, vague ‘see above’ | 1.2.1–1.2.3 |
| Footnote punctuation | Footnotes that don't end with a full stop | 1.1 |
| Order of sources | ‘; see also’ instead of a new ‘See also’ sentence, ‘; and’ before the last citation, cases out of date order | 1.1.4 |
| Short forms | ‘Land Registration Act 2002 (LRA 2002)’ instead of ‘(‘LRA 2002’)’ | 1.2.1 |
| Indicators | ‘e.g.’, ‘Cf.’, ‘eg,’ | 1.1.5 |
| Full stops in abbreviations | ‘A.C.’, ‘J.G. Fleming’, ‘v.’, ‘s. 3’ | 1.3.1 |
| Ranges | ‘[120]–[23]’, ‘1782–3’, ‘201–03’, hyphens instead of en dashes | 1.3.2 |
| Year brackets | ‘(1932) AC 562’, ‘[2009] 72 MLR 554’ | 2.1.1, 3.3 |
| Neutral citations | ‘(2001) EWCA Civ’, ‘[1932] UKHL’ (made-up retrospective citation), ‘[2015] UKHL’, missing comma before the report, EWHC without a division | 2.1.3 |
| Court identifiers | ‘[1932] AC 562’ with no ‘(HL)’; ‘(QB)’ where 5th edn uses ‘(QBD)’ | 2.1.5 |
| Pinpoints | ‘at 2115’, ‘p 110’, ‘para 42’ for a judgment instead of ‘[42]’ | 2.1.6, 3.1.3 |
| Case names | ‘ex parte’, ‘In re’, ‘and another’, ‘Regina v’ | 2.1.2 |
| Legislation | ‘section 3’, ‘Act, 1998’, ‘Act 1998 s 3’, ‘Schedule 1’, ‘s3’, ‘SI 2019 No 855’ | 2.4.1, 2.4.2, 2.5.1 |
| Books | ‘et al’, ‘9th ed’, ‘(OUP, 2009)’, ‘(OUP 2022, 2nd edn)’, ‘Oxford: OUP’, ‘(Ed)’, ‘In:’, ‘chapter 4’, ‘page 110’, ‘Vol 2’, book titles in quotes or not italicised | 3.1–3.2 |
| Journal articles | Titles in double quotes or none, ‘Modern Law Review’ instead of MLR, ‘vol 72’, issue numbers, missing comma before the pinpoint, italic titles | 3.1.2, 3.3 |
| Websites | Website name not italicised (Word files), URL not in angled brackets, missing ‘accessed’ date, ‘accessed 21st July’, ‘accessed July 21, 2024’, ‘Available at:’, ‘(retrieved …)’, PDF links | 3.7.1 |
| EU law | ‘OJ L 192/27’, ‘(2002) OJ’, ‘OJ L192, p 27’, case numbers without ‘Case’ or an ECLI, ‘C-’ on pre-1989 cases, ‘ECLI:’ prefix, ‘para’ for AG opinions, ECR citations | 4.4.1, 4.4.2 |
| European Court of Human Rights | ‘Application no.’, ‘ECHR App No’, EHRR citations where 5th edn uses the application number | 4.4.4 |
| Italics (Word files only) | Case names not italicised, statutes or citations italicised | 2.1.1, 2.4.1 |

Each flag has a level:

- **Error**: clearly against OSCOLA.
- **Warning**: probably wrong, worth checking.
- **Note**: a suggestion, such as adding a pinpoint.

## Try it

- **Live site: <https://oscola-checker.netlify.app>**
- [Sample essay (.docx)](site/samples/sample-essay.docx) with deliberate mistakes. Its pinpoints are illustrative: it's for testing citation format only.

## “Not a problem”

Every flag has a **Not a problem** button. Dismissed flags are hidden from the report and remembered in your browser (localStorage) for that footnote, so they stay hidden next time. Nothing is sent anywhere. A **Too strict?** box lists which rules you've dismissed most, with a **Copy feedback** button that copies the list (rule, flagged text and footnote) so you can send it in, for example as a GitHub issue. That's how over-strict rules get found and fixed.

## Pip the helper

Pip is a small hedgehog in the corner who watches what you do and gives tips in a speech bubble: when you drop the wrong kind of file, leave the paste box empty, type ‘ibid’ or ‘A.C.’, hide the errors filter, or get a report (Pip points you to the first thing to fix). Click Pip for an OSCOLA tip, or × to tuck Pip away. Pip runs entirely in the browser and only remembers whether you hid it.

## Accuracy

`tests/footnotes.json` holds the test set:

- **91 correct footnotes**, most of them citation forms shown in OSCOLA 5th edn itself. The checker must raise no errors or warnings on any of them.
- **88 incorrect footnotes**, each with the rule it must trigger.
- Italics cases, chains of ‘ibid’, and pasted-text parsing.

**Real essays.** The rules are also checked against footnotes from real student essays (kept private, never committed). The first one, a 72-footnote land law essay, found 3 false alarms, which are now fixed: law reports like P & CR that switched to year-based volumes, abbreviations inside quoted article titles, and an Act named inside an italic report title. It also found 4 kinds of missed mistake, which are now caught: short forms without quotes, ‘; see also’, website names not in italics, and journal names written in full.

Run it with:

```sh
npm test            # summary
npm run test:verbose  # every issue and suggested fix
```

The tests run on every push through GitHub Actions.

**Known limits.** The checker works on patterns, not meaning, so it can't:

- tell whether a citation is accurate (right year, right page, right court)
- check every OSCOLA rule, especially for international, foreign and older sources
- always tell a case from a book when the footnote is unusual
- read italics from pasted text (only from `.docx` files)
- read `.doc`, PDF or Google Docs files directly (save as `.docx` first)

If you find a footnote it gets wrong, add it to `tests/footnotes.json` and open an issue.

## How it works

```
site/
  index.html              the page
  css/styles.css
  js/rules.js             the OSCOLA rules (no dependencies, also runs in Node)
  js/extract.js           reads footnotes and italics out of a .docx
  js/app.js               page logic and the report
  js/pet.js               Pip, the helper hedgehog
  vendor/mammoth/         mammoth.js 1.13.1, reads .docx files in the browser
  samples/sample-essay.docx
tests/
  footnotes.json          correct and incorrect test footnotes
  run-tests.js            test runner (npm test)
tools/
  make-sample-docx.py     rebuilds the sample essay
```

1. **Reading the file.** [mammoth.js](https://github.com/mwilliamson/mammoth.js) turns the `.docx` into HTML in the browser. That HTML is parsed with `DOMParser` into an inert document and never added to the page. Only the footnote text and which parts are in italics are kept.
2. **Checking.** `rules.js` runs each footnote through a list of rules. Each rule is a small function tied to a section of OSCOLA, so it's easy to read, test and fix.
3. **Reporting.** Results are drawn with `textContent` only, so nothing in a document can run as code on the page. The report can be downloaded as a CSV.

## Security and privacy

- No uploads, no server, no cookies, no analytics. Files are read in memory and discarded.
- A strict Content Security Policy only allows the site's own scripts and blocks all outside connections (`netlify.toml` and a matching `<meta>` tag).
- Document content is treated as plain text. It's never inserted as HTML or run.
- mammoth.js is bundled in the repo rather than loaded from a CDN, so the site doesn't depend on a third party at runtime.
- The CSV export guards against spreadsheet formula injection.

## Run it locally

No build step. Any static file server works:

```sh
npm start   # serves site/ at http://localhost:8000
```

## Deploying

The site is hosted on Netlify, linked to this repository. `netlify.toml` tells Netlify to publish the `site/` folder with no build command and to send the security headers. Every push to `main` deploys automatically.

## Roadmap

- More rules: international sources, Hansard, command papers, Law Commission reports, older English Reports cases.
- A bigger test set built from real (anonymised) student footnotes.
- Highlight problems in the footnote text itself.

## Credits and licence

- Rules are based on *OSCOLA: The Oxford University Standard for Citation of Legal Authorities* (5th edn, Faculty of Law, University of Oxford 2026), <https://www.law.ox.ac.uk/oscola>. OSCOLA is licensed under CC BY-NC-SA 2.0 UK. This project is independent and not endorsed by the University of Oxford.
- [mammoth.js](https://github.com/mwilliamson/mammoth.js) by Michael Williamson, BSD 2-Clause licence (`site/vendor/mammoth/LICENSE`).
- Code in this repository: MIT licence.
