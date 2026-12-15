# ABC LAB — Automated Publications & Media Feeds

Automated publication and press/media feed generator for **ABC LAB (Advanced Battery Chemistry Laboratory, Kyung Hee University)**.

- **Daily Sync:** GitHub Actions runs `.github/workflows/update-publications.yml` daily at 03:00 KST, querying:
  - OpenAlex API for new papers by Tae Hwa Hong (`data/publications.json` -> `docs/index.html`)
  - Google News RSS for new press coverage (`data/media.json` -> `docs/media.html`)
- **Journal Metrics:** Impact Factors and JCR rankings are maintained in `data/journal_metrics.json`.
- **Output:** `docs/index.html` and `docs/media.html` are served via GitHub Pages and embedded in the ABC LAB Google Sites **Publications** and **Media** pages.
